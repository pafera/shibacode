#!/usr/bin/env python3
"""TUI golden runner: drive a real pty, model the screen, compare snapshots.

  run.py                     run --bin against goldens
  run.py --record            run --bin, write goldens
  run.py --determinism       run --bin twice, compare
  run.py -k PATTERN          only scenarios whose id matches
  run.py -v                  per-scenario results and unknown-sequence counts
  run.py -j N                parallel scenarios (default 4: a pty plus timing)
  run.py --keep              keep the sandbox of every scenario
  run.py --repeat N          run the mode N times; stop at the first run with a difference
  run.py --failed            only the scenarios that differed or errored last invocation

Headless scenarios live in `tests/e2e/scenarios/` and are driven by `tests/e2e/run.py`.
This runner reuses that runner's sandbox, environment, fake model server and normalisation
(imported, not copied) and adds the one thing headless cannot do: a terminal.

`--bin` runs against the recorded goldens are the gate; `--determinism` proves the harness
reproduces a screen.
"""
import argparse
import concurrent.futures as cf
import fcntl
import fnmatch
import hashlib
import importlib.util
import json
import os
import pty
import re
import select
import shutil
import signal
import struct
import subprocess
import sys
import termios
import time

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
CONF = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(CONF))
sys.path.insert(0, CONF)
sys.path.insert(0, os.path.join(CONF, "fakellm"))
sys.path.insert(0, HERE)


def _load(name, path):
    """Load a sibling script by path.

    `tests/e2e/run.py` cannot be `import run`: this file is `tests/e2e/tui/run.py` and the
    `HERE` entry on `sys.path` would make the name resolve to itself.
    """
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


headless = _load("cf_headless", os.path.join(CONF, "run.py"))  # sandbox, env, binaries
from compare.normalize import Norm  # noqa: E402
import keys  # noqa: E402
import vt  # noqa: E402

fakeserver = _load("cf_fakeserver", os.path.join(CONF, "fakellm", "server.py"))

SCEN = os.path.join(HERE, "scenarios")
GOLDENS = os.path.join(HERE, "goldens")
FAILED_FILE = os.path.join(CONF, ".work", "tui-failed.json")  # gitignored scratch
TMPROOT = os.path.realpath("/tmp")
DEFAULT_SIZE = [24, 80]
# `term::ENABLE_BRACKETED_PASTE`: written right after the tty enters raw mode.
FIRST_PAINT = b"\x1b[?2004h"
# Generous: a cold start on a loaded machine paints in under a second, and a scenario that never
# paints is a failure worth waiting for rather than a flake to paper over.
FIRST_PAINT_TIMEOUT = 60.0
# The TUI pins the cursor and never asks where it is, so a DSR reply
# is only here for completeness.
#
# Default masks, applied after the scenario's own. Each is a field the TUI derives from the wall
# clock or from a random id, so two runs of the same binary differ there and nowhere else.
DEFAULT_MASKS = [
    # Session ids: `session-<project>-<epoch>-<20 hex>.log`. `normalize.py` rewrites the epoch to
    # `<EPOCH>` before this runs, so the pattern accepts either spelling; the hex tail is `rand`,
    # so mask the whole id rather than its parts. `[\s\S]` because the terminal wraps it.
    (re.compile(r"session-[A-Za-z0-9_.-]+-(?:\d{9,11}|<EPOCH>)-[0-9a-f]{5}[\s\S]{0,4}?[0-9a-f]{15,}"),
     "session-<ID>"),
    # A turn's elapsed clock (`⋮ turn  0:10`) ticks in real time.
    (re.compile(r"\bturn\s+\d+:\d\d\b"), "turn  <T>"),
    # Durations and token rates anywhere on the status line.
    (re.compile(r"\b\d+(?:\.\d+)?\s?(?:ms|s|m|h|tok/s|t/s)\b"), "<T>"),
    # The 10 Hz spinner frames.
    (re.compile(f"[{vt.SPINNERS}]"), "*"),
]


# ---------------------------------------------------------------- scenario loading
def load_scenarios(pattern):
    out = []
    if not os.path.isdir(SCEN):
        return out
    for dp, _, fns in os.walk(SCEN):
        for fn in sorted(fns):
            if not fn.endswith(".json"):
                continue
            path = os.path.join(dp, fn)
            sc = json.load(open(path, encoding="utf-8"))
            if not isinstance(sc, dict) or "id" not in sc:
                sys.exit(f"{path}: not a TUI scenario (needs an `id`)")
            if "turns" not in sc:
                sys.exit(f"{path}: needs `turns` (the fake model's script)")
            try:
                fakeserver.sc.validate(sc)
            except ValueError as e:
                sys.exit(f"{path}: {e}")
            sc["_sha"] = hashlib.sha256(
                json.dumps(sc, sort_keys=True).encode()).hexdigest()[:16]
            sc["_file"] = path
            if pattern and not any(p in sc["id"] for p in pattern):
                continue
            out.append(sc)
    ids = [s["id"] for s in out]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        sys.exit(f"duplicate scenario ids: {sorted(dup)}")
    return out


# ---------------------------------------------------------------- per-project settings
def fnv1a64(text: str) -> int:
    h = 0xcbf29ce484222325
    for b in text.encode("utf-8"):
        h ^= b
        h = (h * 0x100000001b3) & 0xFFFFFFFFFFFFFFFF
    return h


def write_project_settings(d, sc):
    """Write the per-project settings file the TUI reads on boot.

    Two reasons this exists. First, the mascot animates on every tick,
    so a snapshot taken mid-animation differs between two runs of the
    same binary; `shiba_design = "off"` turns it off, and a scenario that wants it sets
    `"mascot": true`. Second, pinning the file keeps a scenario from inheriting whatever the
    developer's own `~/.local/share` project file says.

    `server_url` and `model` are required, so the file must state both or the whole file fails
    to parse and every key in it is ignored. The file name is `<basename>-<fnv1a64:016x>`.
    """
    work = d["work"]
    base = os.path.basename(work.rstrip("/")) or "root"
    name = f"{base}-{fnv1a64(work):016x}.toml"
    path = os.path.join(d["data"], "projects", name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    lines = [
        'server_url = "http://127.0.0.1:1"',
        'model = "test-model"',
        f'shiba_design = "{"a" if sc.get("mascot") else "off"}"',
    ]
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


# ---------------------------------------------------------------- pty drive
class Pty:
    """One child on a pty: write bytes, read with a deadline, resize, signal, reap."""

    def __init__(self, argv, env, cwd, size):
        self.rows, self.cols = size
        # The child chdirs into the sandbox before execve, so a relative
        # argv[0] would not resolve there (exit 127, empty screen).
        argv = [os.path.abspath(argv[0])] + list(argv[1:])
        # macOS drops a session leader's unread output about 0.5 s after it exits, so a reader that
        # stalls loses the last line. A small parent leads the session and leaves once all is read.
        rd, wr = os.pipe()
        pid, fd = pty.fork()
        if pid == 0:
            try:
                app = os.fork()
                if app:
                    self._lead(app, wr)
                os.chdir(cwd)
                fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH", self.rows, self.cols, 0, 0))
                os.execve(argv[0], argv, env)
            except BaseException:  # noqa: BLE001
                os._exit(127)
        os.close(wr)
        self.leader, self.fd = pid, fd
        self.report = os.fdopen(rd, "rb", 0)  # unbuffered, so `select` sees what is unread
        self.pid = int(self.report.readline())  # the app itself: for signals and `ps`
        self.buf = b""
        self.eof = False
        # Bytes `wait` read while polling: the next `read` returns them, so the screen sees them.
        self.pending = b""
        # Set once `wait` has reaped the child: a second `wait` (the runner always asks for the
        # exit code after the steps ran) must answer from here, not from `waitpid` again.
        self.status = None

    @staticmethod
    def _lead(app, wr):
        """In the session leader: report the app's pid and exit code, and exit once all is read."""
        try:
            signal.signal(signal.SIGINT, signal.SIG_IGN)
            # Copies of the other scenarios' ptys and pipes would keep those open.
            os.closerange(3, wr)
            os.closerange(wr + 1, 4096)
            os.write(wr, b"%d\n" % app)
            _, status = os.waitpid(app, 0)
            os.write(wr, b"%d\n" % os.waitstatus_to_exitcode(status))
            termios.tcdrain(1)
        finally:
            os._exit(0)

    def read(self, timeout):
        """Whatever arrived within `timeout` seconds (b"" on a quiet pty)."""
        if self.pending:
            chunk, self.pending = self.pending, b""
            return chunk
        return self._read_pty(timeout)

    def _read_pty(self, timeout):
        if self.eof:
            return b""
        r, _, _ = select.select([self.fd], [], [], timeout)
        if not r:
            return b""
        try:
            chunk = os.read(self.fd, 65536)
        except OSError:
            self.eof = True
            return b""
        if not chunk:
            self.eof = True
        return chunk

    def write(self, data):
        if not data or self.eof:
            return
        try:
            os.write(self.fd, data)
        except OSError:
            pass  # the child is gone, but its last output may still be unread: `read` finds the end

    def resize(self, rows, cols):
        self.rows, self.cols = rows, cols
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def signal(self, name):
        if select.select([self.report], [], [], 0)[0]:
            return  # it exited, and its pid may be another process by now
        try:
            os.kill(self.pid, getattr(signal, "SIG" + name))
        except ProcessLookupError:
            pass

    def wait(self, timeout=10.0):
        """Exit status, or "timeout" if the child outlived `timeout`. Idempotent."""
        if self.status is not None:
            return self.status
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                pid, _ = os.waitpid(self.leader, os.WNOHANG)
            except ChildProcessError:
                # Someone else reaped it (the harness never does, but be safe).
                self.status = "reaped"
                return self.status
            if pid:
                line = self.report.readline()
                self.status = int(line) if line else "lost"
                return self.status
            # All of it, not one chunk: the leader exits only once everything is read.
            self.pending += self._read_pty(0.05)
            if self.eof:
                time.sleep(0.05)
        self.status = "timeout"
        return self.status

    def close(self):
        try:
            os.close(self.fd)
        except OSError:
            pass
        self.report.close()
        if self.status in (None, "timeout"):
            deadline = time.time() + 2
            try:
                while os.waitpid(self.leader, os.WNOHANG)[0] == 0 and time.time() < deadline:
                    time.sleep(0.01)
            except ChildProcessError:
                pass


_LOAD = [1.0, 0.0]


def load_factor():
    """>= 1: how much slower than an idle machine this process is scheduled right now.

    Waits that are really "the TUI has had time to respond" (settle windows, wait limits) are
    stretched by this, so a loaded machine gets longer windows instead of flaking. The larger of
    a 3 ms spin's wall/CPU ratio (the CPU share this thread gets) and the run-queue length per
    core (loadavg), capped at 4 and refreshed at most every 0.5 s.
    """
    now = time.time()
    if now - _LOAD[1] < 0.5:
        return _LOAD[0]
    w0, c0 = time.perf_counter(), time.process_time()
    while time.perf_counter() - w0 < 0.003:
        pass
    share = (time.perf_counter() - w0) / max(time.process_time() - c0, 1e-6)
    try:
        queue = os.getloadavg()[0] / (os.cpu_count() or 1)
    except OSError:
        queue = 1.0
    _LOAD[0] = max(1.0, min(4.0, share, queue))
    _LOAD[1] = now
    return _LOAD[0]


def child_runnable(pid):
    """True while `pid` is on the run queue (state R): it has work it has not yet been given CPU for."""
    try:
        out = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True,
                             timeout=2).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return False
    return out.startswith("R")


def drain(p, screen, settle_ms, limit_s, scale=True):
    """Read until the screen *text* stops changing for `settle_ms`, or `limit_s` elapses.

    The settle timer tracks the screen text, never the arrival of bytes. The TUI redraws on a
    10 Hz ticker and blinks the cursor at 500 ms, so the pty is never
    quiet: resetting the timer on every read would never settle. Text that stops changing is the
    only honest "done" signal a terminal gives.
    """
    f = load_factor() if scale else 1.0
    deadline = time.time() + limit_s * f
    settle = settle_ms * f / 1000.0
    last = None
    last_change = time.time()
    while time.time() < deadline:
        chunk = p.read(0.02)
        if chunk:
            p.write(screen.feed(chunk))
        snap = screen.snapshot()
        cur = (tuple(snap["history"]), tuple(snap["alt"] or ()))
        if cur != last:
            last = cur
            last_change = time.time()
        # A child that exited has written everything: read on to the end of it, unless a process it
        # left behind keeps the pty open.
        exited = p.status not in (None, "timeout")
        if time.time() - last_change >= (max(settle, 2.0) if exited else settle):
            # A starved child that has not been scheduled yet is not "done": give it more time.
            if p.eof or not child_runnable(p.pid) or time.time() > deadline:
                return
            last_change = time.time() - settle + 0.05
        if p.eof:
            return


def wait_first_paint(p, screen, limit_s):
    """Read until the TUI enables bracketed paste, feeding every byte to `screen`.

    A fixed settle before the first key is a guess, and on a loaded machine the guess loses: the
    first paint takes 0.05-0.65 s, so keys sent after 700 ms can still arrive while the tty is in
    cooked mode, where they are echoed (`^[[O^[[I`) or read as a signal. The enable is the first
    thing the TUI writes once raw mode is on (`terminal.shiba:242`), so it is the honest "ready
    for keys" signal. The bytes read here go through `screen.feed` exactly as `drain` feeds them,
    or the first snapshot would lose whatever was painted before the marker.

    Returns False when the marker never arrives within `limit_s`. A pty that closes first ends the
    wait as a success instead: the process is gone, so no paint is coming and there are no keys
    left to send — `errors/dead_server_first_run` exits on a usage error before it sets up a
    terminal, and its golden records that error screen.
    """
    deadline = time.time() + limit_s
    tail = b""
    while time.time() < deadline:
        chunk = p.read(0.02)
        if chunk:
            p.write(screen.feed(chunk))
            # A marker split across two reads is the only reason to carry a tail; a chunk can be
            # 64 KB, so the tail is the marker's length minus one and nothing more.
            if FIRST_PAINT in tail + chunk:
                return True
            tail = (tail + chunk)[-(len(FIRST_PAINT) - 1):]
        if p.eof:
            return True
    return False


def wait_served(fake, n, limit_s):
    """Block until the fake model served `n` requests (or the deadline passes)."""
    deadline = time.time() + limit_s * load_factor()
    while time.time() < deadline:
        if os.path.exists(fake.log_path):
            served = sum(1 for line in open(fake.log_path, encoding="utf-8") if line.strip())
            if served >= n:
                return True
        time.sleep(0.05)
    return False


def wait_text(screen, rx, limit_s):
    deadline = time.time() + limit_s * load_factor()
    while time.time() < deadline:
        snap = screen.snapshot()
        blob = "\n".join(snap["history"] + (snap["alt"] or []))
        if rx.search(blob):
            return True
        time.sleep(0.05)
    return False


# ---------------------------------------------------------------- masking
def mask(snap, norm, sc, paths):
    """Apply the path placeholders, `normalize`'s regexes, the scenario's masks, then the
    default volatile-field masks. Returns the snapshot the goldens hold.

    Masks run on the *joined* text, not row by row, because a masked field can wrap: a session
    path ends `...-3877e` / `d09e4914...log` on an 80-column terminal, and no per-row pattern
    can see the whole id. Masking first and splitting after means the golden's rows are the
    post-mask ones — a masked field may pull a wrapped line back up. Both runs get exactly the
    same treatment, so a diff still means a real difference.
    """
    extra = [(re.compile(rx), repl) for rx, repl in (sc.get("masks") or [])]
    extra += DEFAULT_MASKS
    n = Norm(paths, port=snap.get("port"), extra_text=extra)

    def block(rows):
        if rows is None:
            return None
        text = n.text("\n".join(rows))
        return [r.rstrip() for r in text.split("\n")]

    return {
        "history": block(snap["history"]),
        "alt": block(snap["alt"]),
        "modes": modes_of(snap["modes"], sc),
        "osc": osc_of(snap["osc"], sc, n),
    }


def osc_of(osc, sc, n):
    """The OSC strings to compare.

    The TUI emits OSC 9 desktop notifications at moments that race the snapshot (a turn-finished
    notify may or may not have landed), so comparing the whole list is a coin flip. A scenario
    that asserts on one kind says which: `"osc_prefixes": ["52;"]` keeps only the clipboard
    writes, which is the deterministic thing `/copy` actually promises.
    """
    prefixes = sc.get("osc_prefixes")
    out = [x for x in osc if not prefixes or x.startswith(tuple(prefixes))]
    return [n.text(x) for x in out]


def modes_of(modes, sc):
    """The compared mode flags.

    `cursor_visible` is the one flag the TUI flips on a timer: the cursor blinks at 500 ms,
    so a snapshot taken at a random instant records whichever half
    of the blink was live. It is recorded as `<BLINK>` unless the scenario pins it with
    `"cursor_visible": "on"|"off"`, which is what a scenario that parks in a modal — where the
    cursor is meant to be hidden — should do.
    """
    out = dict(modes)
    pinned = sc.get("cursor_visible")
    out["cursor_visible"] = pinned if pinned else "<BLINK>"
    return out


def compare_areas(sc):
    """Which areas a scenario diffs. `history` unless the scenario says otherwise."""
    return sc.get("compare") or ["history"]


def without_gap(rows):
    """`rows` with each run of blank ones below the last output, so the free rows too, as one.

    How many there are depends on whether a frame showed the taller viewport of a reply on its way:
    that scrolls the screen, and no terminal can take a scroll back.
    """
    live = max((i + 1 for i, r in enumerate(rows) if r.startswith(("▌", "shibacode: log"))), default=0)
    return rows[:live] + [r for i, r in enumerate(rows[live:], live)
                          if r.strip() or i == live or rows[i - 1].strip()]


def diff_area(want, got, area):
    """Unified-diff text for one area, or None when it matches."""
    import difflib
    a = want.get(area)
    b = got.get(area)
    if area == "modes":
        if a == b:
            return None
        return "\n".join(difflib.unified_diff(
            json.dumps(a, indent=1, sort_keys=True).splitlines(),
            json.dumps(b, indent=1, sort_keys=True).splitlines(),
            "golden/modes", "run/modes", lineterm="", n=2))
    a = a or []
    b = b or []
    if area == "history":
        a, b = without_gap(a), without_gap(b)
    if a == b:
        return None
    return "\n".join(difflib.unified_diff(a, b, f"golden/{area}", f"run/{area}", lineterm="", n=2))


# ---------------------------------------------------------------- one scenario
def run_scenario(sc, binary, keep=False):
    """Drive `sc` against `binary`; returns {"snapshots": {name: masked}, "exit": code}."""
    size = sc.get("size") or DEFAULT_SIZE
    h = hashlib.sha1(("tui:" + sc["id"]).encode()).hexdigest()[:8]
    base = os.path.join(TMPROOT, f"tv-{h}")
    lock = open(base + ".lock", "w")
    fcntl.flock(lock, fcntl.LOCK_EX)
    fake = None
    p = None
    try:
        d = headless.make_sandbox(sc, base)
        write_project_settings(d, sc)
        log = os.path.join(base, "requests.jsonl")
        fake = fakeserver.FakeServer(sc, log).start()
        url = f"http://127.0.0.1:{fake.port}"
        cfg = ""
        kind = {"anthropic": "anthropic", "responses": "openai-responses"}.get(
            sc.get("dialect", "openai"))
        if kind:
            cfg += f'[provider_kinds]\n"{url}" = "{kind}"\n'
        mcp_mock = os.path.join(headless.REPO, "tests", "data", "mcp", "mock_server.py")
        cfg += (sc.get("config_toml", "").replace("{FAKE}", url)
                .replace("{MCPMOCK}", mcp_mock)
                .replace("{LSPMOCK}", os.path.join(headless.REPO, "tests", "data", "lsp", "mock_server.py")))
        if cfg:
            with open(os.path.join(d["data"], "config.toml"), "w") as f:
                f.write(cfg)

        env = headless.child_env(d, sc, {})
        env["TERM"] = "xterm-256color"  # `child_env` sets `dumb`; a TUI needs a real TERM
        env.pop("NO_COLOR", None)
        argv = [binary, "--no-probe", "--server-url", url, "--model", "test-model",
                "--session-dir", d["sessions"], "--cwd", d["work"]]
        argv += [a.replace("{FAKE}", url) for a in (sc.get("argv") or [])]

        p = Pty(argv, env, d["work"], size)
        screen = vt.Screen(size[0], size[1])
        paths = {"<W>": d["work"], "<DATA>": d["data"], "<SESS>": d["sessions"],
                 "<TMP>": d["tmp"], "<HOME>": d["home"],
                 "<LSPMOCK>": os.path.join(headless.REPO, "tests", "data", "lsp", "mock_server.py")}
        # A scenario with a short per-step `settle_ms` (Ctrl-C twice within 2 s) is a timing
        # window: stretching its waits under load would close the window, so it runs unscaled.
        windowed = any(0 < st.get("settle_ms", 1 << 30) < 200 for st in sc.get("steps") or [])

        def dr(ms, lim, scale=True):
            drain(p, screen, ms, lim, scale and not windowed)

        settle = sc.get("settle_ms", 700)
        limit = sc.get("timeout_s", 30)
        snaps = {}

        if not wait_first_paint(p, screen, FIRST_PAINT_TIMEOUT):
            raise RuntimeError("no first paint")
        dr(settle, limit)
        for step in sc.get("steps") or []:
            kind = step.get("type")
            if kind == "text" or "text" in step:
                p.write(step["text"].encode())
            elif kind == "key" or "key" in step:
                p.write(keys.key_bytes(step["key"]))
                if keys.is_esc_alone(step["key"]):
                    dr(120, limit)  # a gap so the decoder cannot merge the bytes
            elif kind == "paste" or "paste" in step:
                p.write(b"\x1b[200~" + step["paste"].encode() + b"\x1b[201~")
            elif kind == "mouse" or "mouse" in step:
                p.write(keys.MOUSE[step["mouse"]])
            elif kind == "focus" or "focus" in step:
                p.write(keys.FOCUS[step["focus"]])
            elif kind == "resize" or "resize" in step:
                r, c = step["resize"]
                p.resize(r, c)
                screen.resize(r, c, sc.get("anchor", "bottom"))
            elif kind == "wait" or "wait" in step:
                w = step["wait"]
                if "served" in w:
                    wait_served(fake, w["served"], limit)
                if "text" in w:
                    wait_text(screen, re.compile(w["text"]), limit)
            elif kind == "settle_ms" or "settle_ms" in step:
                dr(step["settle_ms"], limit)
            elif kind == "snapshot" or "snapshot" in step:
                dr(settle, limit)
                snap = screen.snapshot()
                snap["port"] = fake.port
                snaps[step["snapshot"]] = mask(snap, None, sc, paths)
            elif kind == "signal" or "signal" in step:
                # The handlers install just after the first draw; a loaded box can lag past `settle`.
                dr(max(settle, 3000), limit)
                p.signal(step["signal"])
            elif kind == "expect_exit" or "expect_exit" in step:
                code = p.wait(step.get("wait_s", exit_wait(sc)))
                snaps["exit"] = {"code": code}
            else:
                sys.exit(f"{sc['id']}: unknown step {step!r}")
            # A step may shorten its own drain: two keystrokes that must land inside one window
            # (Ctrl-C twice within 2 s) cannot afford the default settle between them, and on a
            # loaded machine a parallel run stretches it past the window.
            dr(step.get("settle_ms", settle), limit, "settle_ms" not in step)

        # Every scenario ends with an implicit settle plus a final snapshot.
        dr(settle, limit)
        snap = screen.snapshot()
        snap["port"] = fake.port
        snaps["final"] = mask(snap, None, sc, paths)
        code = p.wait(2.0)
        if code != "timeout":
            snaps["exit"] = {"code": code}
            if "modes" not in snaps["final"]:
                pass
        if os.environ.get("TUI_DEBUG"):
            print(f"{sc['id']}: {screen.unknown} unknown sequence(s)", file=sys.stderr)
        return {"snapshots": snaps, "unknown": screen.unknown}
    finally:
        if p:
            if not p.eof and p.wait(0.2) == "timeout":
                p.signal("KILL")
            p.close()
        if fake:
            fake.stop()
        if not keep:
            shutil.rmtree(base, ignore_errors=True)
        fcntl.flock(lock, fcntl.LOCK_UN)
        lock.close()


# ---------------------------------------------------------------- goldens
def golden_dir(sid):
    return os.path.join(GOLDENS, *sid.split("/"))


def write_golden(sc, got, ver):
    d = golden_dir(sc["id"])
    shutil.rmtree(d, ignore_errors=True)
    os.makedirs(d)
    with open(os.path.join(d, "screen.json"), "w", encoding="utf-8") as f:
        json.dump(got["snapshots"], f, indent=1, ensure_ascii=False, sort_keys=True)
        f.write("\n")
    with open(os.path.join(d, "meta.json"), "w") as f:
        json.dump({"scenario_sha": sc["_sha"], "reference": ver}, f, indent=1)
        f.write("\n")


def read_golden(sc):
    d = golden_dir(sc["id"])
    if not os.path.isdir(d):
        return None, "no golden (run with --record)"
    meta = json.load(open(os.path.join(d, "meta.json")))
    if meta.get("scenario_sha") != sc["_sha"]:
        return None, "golden stale: scenario changed since recording (re-record)"
    return json.load(open(os.path.join(d, "screen.json"), encoding="utf-8")), None


def exit_wait(sc):
    """`expect_exit`'s wait: 60 s when the golden records a real exit (returns the moment it
    happens, so a loaded box cannot flake it), 2 s when it records `timeout` (still running)."""
    g, _ = read_golden(sc)
    code = ((g or {}).get("exit") or {}).get("code")
    return 60.0 if code not in (None, "timeout") else 2.0


def differences(want, got, sc):
    """Every differing area of `got` against `want`, as (name, diff text).

    Only the areas the scenario lists in `compare` are diffed. That is not a convenience: `osc`
    and `modes` both carry fields the TUI emits on a timer (desktop notifications, the cursor
    blink), so a scenario that does not name them must not be held to them.
    """
    areas = compare_areas(sc)
    out = []
    for name in want:
        if name not in got:
            out.append((name, f"missing snapshot {name!r} in this run"))
            continue
        w, g = want[name], got[name]
        if name == "exit":
            if w != g:
                out.append((name, f"exit: golden {w} run {g}"))
            continue
        for area in areas:
            if area not in w and area not in g:
                continue
            t = diff_area(w, g, area)
            if t:
                out.append((f"{name}/{area}", t))
    for name in got:
        if name not in want:
            out.append((name, f"snapshot {name!r} is new (re-record)"))
    return out


# ---------------------------------------------------------------- failed list
def save_failed(ids, path=None):
    path = path or FAILED_FILE
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(sorted(ids), f)


def load_failed(path=None):
    """The ids the previous invocation left failing, or None when there is no record."""
    try:
        with open(path or FAILED_FILE, encoding="utf-8") as f:
            return list(json.load(f))
    except (OSError, ValueError):
        return None


# ---------------------------------------------------------------- CLI
def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--record", action="store_true", help="record --bin into goldens")
    ap.add_argument("--determinism", action="store_true", help="run --bin twice, compare")
    ap.add_argument("--bin", default=None, help="the binary under test")
    ap.add_argument("-k", action="append", default=[], help="only ids containing this")
    ap.add_argument("-v", action="store_true", help="verbose")
    ap.add_argument("-j", type=int, default=4, help="parallel scenarios (default 4)")
    ap.add_argument("--keep", action="store_true", help="keep every sandbox")
    ap.add_argument("--repeat", type=int, default=1, metavar="N",
                    help="run N times; stop at the first run with a differing scenario")
    ap.add_argument("--failed", action="store_true",
                    help="only scenarios that differed or errored in the previous invocation")
    a = ap.parse_args()
    if a.repeat < 1:
        ap.error("--repeat needs N >= 1")

    scs = load_scenarios(a.k)
    if a.failed:
        prev = load_failed()
        if prev is None:
            print("no previous run recorded; run once without --failed", file=sys.stderr)
            return 2
        scs = [sc for sc in scs if sc["id"] in set(prev)]
        if not scs:
            print("no failed scenarios to re-run")
            return 0
    if not scs:
        print("no scenarios" + (f" matching {a.k}" if a.k else ""), file=sys.stderr)
        return 2

    binary = a.bin or headless.find_new()
    if not binary:
        print("no binary under test: pass --bin or set SHIBACODE_BIN", file=sys.stderr)
        return 2
    ver = headless.version_of(binary)
    bins = {"a": binary}
    want_bin = "a" if a.determinism else None

    def one(sc):
        try:
            got = run_scenario(sc, bins["a"], keep=a.keep)
            if want_bin:
                got2 = run_scenario(sc, bins[want_bin], keep=a.keep)
            else:
                got2 = None
            return sc, got, got2, None
        except Exception as e:  # noqa: BLE001
            return sc, None, None, e

    failed = []
    for n in range(1, a.repeat + 1):
        if a.repeat > 1:
            print(f"-- run {n}/{a.repeat}")
        failed = run_all(a, scs, one, ver)
        if failed:
            if a.repeat > 1:
                print(f"run {n}/{a.repeat} differed")
            break
    save_failed(failed)
    return 1 if failed else 0


def read_baseline():
    """Ids/globs in expected-pass.txt: scenarios that must pass (`#` comments)."""
    with open(os.path.join(HERE, "expected-pass.txt"), encoding="utf-8") as f:
        return [l.strip() for l in f if l.strip() and not l.lstrip().startswith("#")]


def tag(sid, pats):
    if any(fnmatch.fnmatchcase(sid, p) for p in pats):
        return "REGRESSION: in expected-pass.txt"
    return "known failure: not in expected-pass.txt"


def est_seconds(sc):
    """Rough run time: one settle per step, plus streamed delays and stalls."""
    rounds = [r for t in sc.get("turns") or [] for r in t.get("rounds") or []]
    ms = sc.get("settle_ms", 700) * (len(sc.get("steps") or []) + 2)
    ms += sum(r.get("chunk_delay_ms", 0) * len(r.get("text") or "") for r in rounds)
    ms += sum(f.get("stall_ms", 0) + f.get("delay_ms", 0) for f in sc.get("faults") or [])
    return ms / 1000


def run_all(a, scs, one, ver):
    """One pass over `scs`; returns the ids that differed or errored."""
    with cf.ThreadPoolExecutor(max_workers=max(1, a.j)) as pool:
        # Longest first, so no long scenario runs alone at the end.
        futs = {sc["id"]: pool.submit(one, sc) for sc in sorted(scs, key=est_seconds, reverse=True)}
        results = [futs[sc["id"]].result() for sc in scs]

    failed = []
    pats = read_baseline()
    for sc, got, got2, err in results:
        if err is not None:
            print(f"ERROR {sc['id']}: {err} [{tag(sc['id'], pats)}]", file=sys.stderr)
            failed.append(sc["id"])
            continue
        if a.record:
            write_golden(sc, got, ver)
            if a.v:
                print(f"recorded {sc['id']} ({got['unknown']} unknown)")
            continue
        if a.determinism:
            want = got["snapshots"]
            have = got2["snapshots"]
        else:
            want, why = read_golden(sc)
            if want is None:
                print(f"MISSING {sc['id']}: {why} [{tag(sc['id'], pats)}]", file=sys.stderr)
                failed.append(sc["id"])
                continue
            have = got["snapshots"]
        diffs = differences(want, have, sc)
        if diffs:
            failed.append(sc["id"])
            print(f"DIFF {sc['id']} [{tag(sc['id'], pats)}]")
            for name, text in diffs:
                print(f"  --- {name}")
                for line in text.splitlines():
                    print(f"  {line}")
        elif a.v:
            print(f"ok   {sc['id']} ({got['unknown']} unknown)")

    reg = [i for i in failed if tag(i, pats).startswith("REG")]
    print(f"{len(scs)} scenarios, {len(failed)} differing "
          f"({len(reg)} regressions, {len(failed) - len(reg)} known)")
    return failed


if __name__ == "__main__":
    sys.exit(main())
