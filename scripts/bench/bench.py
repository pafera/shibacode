#!/usr/bin/env python3
"""Benchmark a shibacode binary.

  scripts/bench.sh <binary> [--out FILE] [--only a,b] [--check] [--samples N]
                     [--section-timeout SECONDS]

Sections: startup roundtrip throughput resume list tui. Python 3 stdlib only.
Isolation, sandbox and fake LLM come from tests/e2e/ (run.py, fakellm/).
"""
import argparse
import json
import os
import platform
import re
import select
import shutil
import signal
import socket
import statistics as st
import struct
import subprocess
import sys
import time
import http.client

# POSIX-only stdlib: fcntl (flock, the PTY window-size ioctl), termios and pty (the tui section).
# Windows has none of the three, so every use below sits behind a platform check; the Windows lock
# is msvcrt.locking on the same file.
try:
    import fcntl
    import pty
    import termios
except ImportError:  # Windows: no fcntl, termios or pty module
    fcntl = pty = termios = None
    import msvcrt

# Why the tui section cannot run here, or "" when the PTY modules are all present.
PTY_WHY = "" if (fcntl and pty and termios) else (
    "no fcntl/termios/pty on this platform (Windows): the tui section drives the binary through a Unix PTY")

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
CONF = os.path.join(REPO, "tests", "e2e")
sys.path[:0] = [CONF, os.path.join(CONF, "fakellm"), HERE]
import run as crun  # noqa: E402
import server as fakesrv  # noqa: E402
import fixtures  # noqa: E402

BASE = os.path.join(crun.TMPROOT, "shibabench")
ALL = ["startup", "roundtrip", "throughput", "resume", "list", "tui"]
FRAME_RE = re.compile(r"\d+ IN\s*·\s*\d+ OUT")
ANSI_RE = re.compile(r"\x1b(\[[0-9;?<>=]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)|[()][A-Z0-9])")


class NA(Exception):
    pass


class SectionTimeout(BaseException):
    pass


def loadavg():
    """The 1/5/15-minute load average, or None where the host has none (Windows)."""
    return os.getloadavg() if hasattr(os, "getloadavg") else None


def lock_base(path):
    """An exclusive lock on `path`, held until the returned file is closed (one bench at a time).

    POSIX: flock on a truncated lock file. Windows has no flock, so msvcrt.locking on one byte of
    the same file (LK_NBLCK retried: LK_LOCK's own retry can sit out past a 10 s hold)."""
    if os.name != "nt":
        lock = open(path, "w")
        fcntl.flock(lock, fcntl.LOCK_EX)
        return lock
    lock = open(path, "a+b")
    lock.seek(0, os.SEEK_END)
    if lock.tell() == 0:
        lock.write(b".")  # msvcrt.locking locks a byte range, which the file must have
        lock.flush()
    while True:
        try:
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            return lock
        except OSError:
            time.sleep(0.1)


def log(msg):
    print(msg, file=sys.stderr, flush=True)


def kill_descendants():
    if os.name == "nt":
        return  # no `ps -A -o pid=,ppid=` and no SIGKILL on Windows; the timeout is still reported
    try:
        rows = subprocess.run(["ps", "-A", "-o", "pid=,ppid="], capture_output=True, text=True).stdout.split("\n")
    except OSError:
        return
    kids = {}
    for ln in rows:
        f = ln.split()
        if len(f) == 2:
            kids.setdefault(int(f[1]), []).append(int(f[0]))
    todo, seen = [os.getpid()], []
    while todo:
        for c in kids.get(todo.pop(), []):
            seen.append(c)
            todo.append(c)
    for pid in reversed(seen):
        try:
            os.kill(pid, signal.SIGKILL)
        except OSError:
            pass
    for pid in seen:
        try:
            os.waitpid(pid, 0)
        except OSError:
            pass


def _alarm(sig, frm):
    raise SectionTimeout()


class section_alarm:
    """--section-timeout: signal.alarm(SIGALRM) on POSIX; a timer thread on Windows, which has no
    SIGALRM and no signal delivery into a plain script.

    The thread fires SectionTimeout in the main thread with PyThreadState_SetAsyncExc, which lands at
    the next bytecode boundary, so a spinning section still ends (a blocking call returns first).
    The done flag and the injection share a lock, so a timeout that fires as the section ends is
    dropped instead of escaping into the next section or past `main`'s `except Exception`.
    """

    def __init__(self, seconds):
        self.seconds = max(1, seconds)
        self._timer = None
        self._done = False

    def __enter__(self):
        if os.name != "nt":
            signal.signal(signal.SIGALRM, _alarm)
            signal.alarm(self.seconds)
            return self
        import _thread
        import ctypes
        import threading
        main = _thread.get_ident()
        lock = threading.Lock()
        self._lock = lock

        def fire():
            with lock:
                if self._done:
                    return
                pending = ctypes.pythonapi.PyThreadState_SetAsyncExc(
                    ctypes.c_ulong(main), ctypes.py_object(SectionTimeout))
                if pending > 1:
                    # More than one thread was tagged: undo it (CPython's documented abort).
                    ctypes.pythonapi.PyThreadState_SetAsyncExc(ctypes.c_ulong(main), None)

        self._timer = threading.Timer(self.seconds, fire)
        self._timer.daemon = True
        self._timer.start()
        return self

    def __exit__(self, *exc):
        if os.name != "nt":
            signal.alarm(0)
            return False
        with self._lock:
            self._done = True
        if self._timer:
            self._timer.cancel()
            self._timer.join(0.2)
        return False


def ms(x):
    return round(x * 1000, 3)


def med(xs):
    return st.median(xs)


# ---- fake server with handler-time accounting (patched here, shared file untouched)
_orig = fakesrv.Handler._completion


def _timed(self, dialect, body):
    t = time.perf_counter()
    try:
        return _orig(self, dialect, body)
    finally:
        f = self.server.fake
        f.busy = getattr(f, "busy", 0.0) + time.perf_counter() - t


fakesrv.Handler._completion = _timed


def start_fake(prompt, rounds):
    sc = {"id": "bench", "turns": [{"prompt": prompt, "rounds": rounds}]}
    f = fakesrv.FakeServer(sc, None)
    f.busy = 0.0
    return f.start()


def text_round(t="ok", **kw):
    return {"text": t, **kw}


def tool_rounds(k, prefix="g"):
    r = [{"tool_calls": [{"id": f"c{i}", "name": "glob", "arguments": json.dumps({"pattern": f"{prefix}{i}.txt"})}],
          "usage": [100, 5, 0]} for i in range(k)]
    return r + [text_round("done", usage=[100, 5, 0])]


def sandbox(files=None):
    return crun.make_sandbox({"files": files or {}}, BASE)


# --no-warmup clears this: the old behaviour, where the first run in a fresh
# sandbox was the timed one.
WARMUP = True


def warmup(binary, d, extra=()):
    """One discarded turn in `d`; its wall, or None when --no-warmup.

    A fresh sandbox's first run costs ~230 ms more than later ones in it (page
    cache, dyld, the antivirus scanner's first read of the binary). That is
    larger than every startup change this bench exists to see.
    """
    if not WARMUP:
        return None
    return run_turn(binary, d, "warm", [text_round("ok")], extra)["wall"]


def record_first_runs(R, key, walls):
    """Keep the cold-sandbox cost visible as its own metric."""
    walls = [w for w in walls if w is not None]
    if walls:
        R[f"{key}_first_run_ms"] = {
            "unit": "ms", "median": ms(med(walls)), "min": ms(min(walls)), "max": ms(max(walls)),
            "n": len(walls), "check": None,
            "note": "discarded first run in each fresh sandbox; the cost a cold sandbox adds"}


def sb_env(d, tty=False):
    env = crun.child_env(d, {}, {})
    if tty:
        env["TERM"] = "xterm-256color"
        env.pop("NO_COLOR", None)
    return env


def argv_of(binary, d, url, extra=()):
    return [binary, "--headless", "--json-events", "--no-probe", "--agent", "--server-url", url,
            "--model", "test-model", "--session-dir", d["sessions"], "--cwd", d["work"], *extra]


def rss_bytes(ru):
    return ru.ru_maxrss if sys.platform == "darwin" else ru.ru_maxrss * 1024


_psapi = None


def peak_rss(p):
    """Peak RSS in bytes of the finished child `p` on Windows, else None.

    GetProcessMemoryInfo's PeakWorkingSetSize. Windows counts the system DLLs mapped into the
    process, so the number is larger than ru_maxrss for the same binary (budgets.toml carries the
    Windows ceiling). The Popen handle is still open until `p` is collected, so read it right after
    wait()/communicate().
    """
    global _psapi
    if os.name != "nt":
        return None
    if _psapi is None:
        import ctypes
        from ctypes import wintypes

        class _PMC(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                        ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                        ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]
        psapi = ctypes.WinDLL("psapi", use_last_error=True)
        psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(_PMC), wintypes.DWORD]
        psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
        _psapi = (ctypes, wintypes, _PMC, psapi)
    ctypes, wintypes, _PMC, psapi = _psapi
    pmc = _PMC()
    pmc.cb = ctypes.sizeof(pmc)
    h = getattr(p, "_handle", None)
    if not h or not psapi.GetProcessMemoryInfo(wintypes.HANDLE(int(h)), ctypes.byref(pmc), pmc.cb):
        return None
    return int(pmc.PeakWorkingSetSize)


def kill_tree(p):
    """Kill `p` and its children (POSIX: the session's process group)."""
    if os.name == "nt":
        try:
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True, timeout=60)
        except (OSError, subprocess.SubprocessError):
            pass
        try:
            p.kill()
        except OSError:
            pass
        return
    os.killpg(p.pid, signal.SIGKILL)


def run_turn(binary, d, prompt, rounds, extra=(), timeout=120):
    """One headless process against a fresh fake -> dict(wall, rss, busy, out, rc)."""
    f = start_fake(prompt, rounds)
    try:
        argv = argv_of(binary, d, f"http://127.0.0.1:{f.port}", extra)
        if os.name == "nt":
            wall, rc, rss, out = _run_turn_nt(argv, d, prompt, timeout)
        else:
            wall, rc, rss, out = _run_turn_posix(argv, d, prompt, timeout)
        served = f.script.served
        text = out.decode("utf-8", "replace")
        if rc != 0 or '"kind":"done"' not in text:
            raise NA(f"turn failed rc={rc}: {text[-200:]!r}")
        return {"wall": wall, "rss": rss, "busy": f.busy, "out": text, "served": served}
    finally:
        f.stop()


def _run_turn_posix(argv, d, prompt, timeout):
    """-> (wall, rc, rss_bytes, stdout): pipes read with select, ru_maxrss from wait4."""
    t0 = time.perf_counter()
    p = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                         env=sb_env(d), cwd=d["work"], start_new_session=True)
    try:
        p.stdin.write((prompt + "\n").encode())
        p.stdin.close()
    except OSError:
        pass  # exited early; reported via rc below
    out = b""
    dead = t0 + timeout
    fd = p.stdout.fileno()
    while True:
        r, _, _ = select.select([fd], [], [], 1.0)
        if r:
            b = os.read(fd, 1 << 20)
            if not b:
                break
            out += b
        elif time.perf_counter() > dead:
            os.killpg(p.pid, signal.SIGKILL)
            raise NA(f"timeout after {timeout}s")
    _, status, ru = os.wait4(p.pid, 0)
    wall = time.perf_counter() - t0
    p.returncode = 0
    return wall, os.waitstatus_to_exitcode(status), rss_bytes(ru), out


def _run_turn_nt(argv, d, prompt, timeout):
    """-> (wall, rc, rss_bytes, stdout) on Windows: select() has no pipes there and wait4 has no
    ru_maxrss, so communicate() reads the turn and GetProcessMemoryInfo gives the peak RSS."""
    t0 = time.perf_counter()
    p = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                         env=sb_env(d), cwd=d["work"])
    try:
        out, _ = p.communicate((prompt + "\n").encode(), timeout=timeout)
    except subprocess.TimeoutExpired:
        kill_tree(p)
        try:
            p.communicate(timeout=30)
        except (subprocess.TimeoutExpired, OSError):
            pass
        raise NA(f"timeout after {timeout}s")
    wall = time.perf_counter() - t0
    rss = peak_rss(p)
    if rss is None:
        raise NA("peak RSS unavailable: GetProcessMemoryInfo failed on the turn process")
    return wall, p.returncode, rss, out


# ---------------------------------------------------------------- startup
def spawn_loop(binary, flag, n):
    """n+3 spawns of `binary` with `flag` (a string, or a list of args on Windows): (walls, rss, rcs).

    POSIX: os.posix_spawn with /dev/null opened in the child, then os.wait4 for the wall and
    ru_maxrss. Windows has neither, so: subprocess.Popen (CreateProcess) + wait, with the peak RSS
    from GetProcessMemoryInfo.
    """
    fa = [(os.POSIX_SPAWN_OPEN, 0, "/dev/null", os.O_RDONLY, 0), (os.POSIX_SPAWN_OPEN, 1, "/dev/null", os.O_WRONLY, 0),
          (os.POSIX_SPAWN_OPEN, 2, "/dev/null", os.O_WRONLY, 0)] if os.name != "nt" else None
    d = sandbox()
    env = sb_env(d)
    walls, rss, rcs = [], [], set()
    for i in range(n + 3):  # 3 warm-up runs discarded
        if fa is not None:
            t0 = time.perf_counter()
            pid = os.posix_spawn(binary, [binary, flag], env, file_actions=fa)
            _, status, ru = os.wait4(pid, 0)
            w = time.perf_counter() - t0
            rc, peak = os.waitstatus_to_exitcode(status), rss_bytes(ru)
        else:
            argv = [binary, *flag] if isinstance(flag, (list, tuple)) else [binary, flag]
            t0 = time.perf_counter()
            p = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL, env=env, cwd=d["work"])
            p.wait()
            w = time.perf_counter() - t0
            rc, peak = p.returncode, peak_rss(p)
        if i >= 3:
            walls.append(w)
            if peak is not None:
                rss.append(peak)
            rcs.add(rc)
    return walls, rss, rcs


def time_l(binary):
    """Peak RSS via /usr/bin/time (-l macOS, -v Linux) as a cross-check."""
    if os.name == "nt":
        raise OSError("no /usr/bin/time on Windows (the cross-check is POSIX-only)")
    flag = "-l" if sys.platform == "darwin" else "-v"
    r = subprocess.run(["/usr/bin/time", flag, binary, "--version"], capture_output=True, text=True, env=sb_env(sandbox()))
    m = re.search(r"(\d+)\s+maximum resident set size", r.stderr) or re.search(r"Maximum resident set size \(kbytes\): (\d+)", r.stderr)
    if not m:
        return None
    return int(m.group(1)) * (1 if sys.platform == "darwin" else 1024)


def spawn_noise(n):
    """How much slower a no-op spawn is now than on a quiet machine (>= 1, capped at 4).

    A load spike slows every spawn; dividing by this keeps the startup check about the binary,
    while a real regression (10x+) still fails at the cap. The no-op is /usr/bin/true on POSIX and
    `cmd.exe /c exit` on Windows, each against its own quiet baseline in budgets.toml."""
    quiet = load_budgets().get("spawn_quiet_ms_windows" if os.name == "nt" else "spawn_true_quiet_ms")
    if not quiet:
        return 1.0
    if os.name == "nt":
        walls, _, _ = spawn_loop(os.environ.get("COMSPEC", "cmd.exe"), ["/c", "exit"], n)
    else:
        walls, _, _ = spawn_loop("/usr/bin/true", "x", n)
    return min(4.0, max(1.0, min(walls) * 1000 / quiet))


def m_startup(binary, a, R):
    for flag, key in (("--version", "version"), ("--help", "help")):
        before = spawn_noise(a.samples)
        walls, rss, rcs = spawn_loop(binary, flag, a.samples)
        noise = min(before, spawn_noise(a.samples))  # the smaller factor: loosen only for load seen on both sides
        if rcs != {0}:
            R[f"{key}_wall_ms"] = {"status": "n/a", "reason": f"{flag} exits {sorted(rcs)}"}
            continue
        R[f"{key}_wall_ms"] = {"unit": "ms", "best": ms(min(walls)), "median": ms(med(walls)), "n": len(walls),
                               "check": ms(min(walls) / noise), "noise": round(noise, 2),
                               "samples": [ms(w) for w in walls]}
        R[f"{key}_rss_bytes"] = {"unit": "bytes", "median": int(med(rss)), "max": max(rss), "n": len(rss),
                                 "check": max(rss)}
    try:
        R["version_rss_time_cmd_bytes"] = {"unit": "bytes", "median": time_l(binary), "check": None,
                                           "note": "cross-check via /usr/bin/time"}
    except OSError as e:
        R["version_rss_time_cmd_bytes"] = {"status": "n/a", "reason": str(e)}


# ---------------------------------------------------------------- headless
def m_roundtrip(binary, a, R):
    fx = fixtures.ensure()
    k_lo, k_hi, n = 1, 41, a.rt_samples
    firsts = []
    for h in (50, 2000):
        files = {f"g{i}.txt": "x\n" for i in range(k_hi)}
        res = {}
        for k in (k_lo, k_hi):
            res[k] = []
        for _ in range(n):  # interleave lo/hi to cancel drift
            for k in (k_lo, k_hi):
                d = sandbox(files)
                path = fixtures.install(fx[f"hist{h}"], d)
                firsts.append(warmup(binary, d, ["--resume", path]))
                res[k].append(run_turn(binary, d, "bench turn", tool_rounds(k), ["--resume", path]))
        lo, hi = res[k_lo], res[k_hi]
        if any(r["served"] != k + 1 for k, rs in res.items() for r in rs):
            raise NA(f"hist{h}: rounds served {[r['served'] for rs in res.values() for r in rs]}")
        dr = k_hi - k_lo
        per = (med([r["wall"] for r in hi]) - med([r["wall"] for r in lo])) / dr
        best = (min(r["wall"] for r in hi) - min(r["wall"] for r in lo)) / dr
        fake = (med([r["busy"] for r in hi]) - med([r["busy"] for r in lo])) / dr
        R[f"roundtrip_{h}_ms"] = {
            "unit": "ms", "median": ms(per - fake), "best": ms(best - fake), "wall_median": ms(per),
            "fake_ms": ms(fake), "n": n, "check": ms(per - fake), "history_messages": fx[f"hist{h}"]["messages"],
            "note": "binary-side ms per round trip = wall delta (42 vs 2 rounds, each with one glob call) minus fake handler time"}
        R[f"turn_rss_hist{h}_bytes"] = {"unit": "bytes", "median": int(med([r["rss"] for r in hi])),
                                        "max": max(r["rss"] for r in hi), "n": n,
                                        "check": int(med([r["rss"] for r in hi])) if h == 50 else None}
    R["turn_rss_bytes"] = {k: v for k, v in R["turn_rss_hist50_bytes"].items()}
    R["turn_rss_bytes"]["note"] = "peak RSS of a 42-round headless turn on a 50-message history"
    record_first_runs(R, "roundtrip", firsts)


def throughput_one(binary, n_tok, samples, R, key, base_w, firsts):
    text = "tok " * n_tok
    rounds = [text_round(text, chunk_size=4, usage=[10, n_tok, 0])]
    walls, rss = [], []
    for _ in range(samples):
        d = sandbox()
        firsts.append(warmup(binary, d))
        r = run_turn(binary, d, "tp", rounds)
        evs = [json.loads(l).get("text", "") for l in r["out"].splitlines() if l.startswith('{"kind":"text"')]
        if sum(map(len, evs)) != len(text):
            raise NA(f"text events carried {sum(map(len, evs))} of {len(text)} chars")
        walls.append(r["wall"])
        rss.append(r["rss"])
    dt, dbest = med(walls) - med(base_w), min(walls) - min(base_w)
    R[key] = {"unit": "tok/s", "median": int(n_tok / dt), "best": int(n_tok / dbest), "n": len(walls),
              "check": int(n_tok / dt) if n_tok == 100_000 else None, "wall_ms": ms(med(walls)),
              "text_events": len(evs), "note": f"{n_tok} 4-char SSE deltas; wall minus 1-round turn wall"}
    return rounds, rss


def m_throughput(binary, a, R):
    firsts = []
    base_w = []
    for _ in range(5):
        d = sandbox()
        firsts.append(warmup(binary, d))
        base_w.append(run_turn(binary, d, "tp", [text_round("ok")])["wall"])
    throughput_one(binary, 10_000, 3, R, "ndjson_tokens_per_s_10k", base_w, firsts)
    rounds, rss = throughput_one(binary, 100_000, a.tp_samples, R, "ndjson_tokens_per_s", base_w, firsts)
    R["throughput_rss_bytes"] = {"unit": "bytes", "median": int(med(rss)), "max": max(rss), "n": len(rss), "check": None,
                                 "note": "peak RSS of the 100k-token turn"}
    f = start_fake("tp", rounds)  # fake-server floor: raw client draining the same stream
    try:
        c = http.client.HTTPConnection("127.0.0.1", f.port)
        body = json.dumps({"messages": [{"role": "user", "content": "tp"}], "stream": True})
        t0 = time.perf_counter()
        c.request("POST", "/v1/chat/completions", body, {"Content-Type": "application/json"})
        c.getresponse().read()
        fl = time.perf_counter() - t0
    finally:
        f.stop()
    R["fake_floor_tokens_per_s"] = {"unit": "tok/s", "median": int(100_000 / fl), "check": None,
                                    "note": "fake server alone to a raw client; throughput above cannot exceed this"}
    record_first_runs(R, "throughput", firsts)


def m_resume(binary, a, R):
    fx = fixtures.ensure()
    big = fx["big20mb"]
    ws, rs, bw, firsts = [], [], [], []
    for _ in range(a.samples_slow):
        d = sandbox()
        firsts.append(warmup(binary, d))
        bw.append(run_turn(binary, d, "hi", [text_round("ok")])["wall"])
        d = sandbox()
        path = fixtures.install(big, d)
        firsts.append(warmup(binary, d, ["--resume", path]))
        r = run_turn(binary, d, "hi", [text_round("ok")], ["--resume", path])
        ws.append(r["wall"])
        rs.append(r["rss"])
    R["resume_20mb_ms"] = {"unit": "ms", "median": ms(med(ws)), "best": ms(min(ws)), "n": len(ws), "check": ms(med(ws)),
                           "fresh_turn_ms": ms(med(bw)), "delta_ms": ms(med(ws) - med(bw)),
                           "size_bytes": big["bytes"], "messages": big["messages"],
                           "note": "wall of --resume <file> plus one text round, incl. ~2 ms Python spawn"}
    R["resume_20mb_rss_bytes"] = {"unit": "bytes", "median": int(med(rs)), "max": max(rs), "n": len(rs), "check": None}
    record_first_runs(R, "resume", firsts)


def m_list(binary, a, R):
    fx = fixtures.ensure()
    e, f, firsts = [], [], []
    for _ in range(a.samples_slow):
        d = sandbox()
        firsts.append(warmup(binary, d))
        e.append(run_turn(binary, d, "hi", [text_round("ok")])["wall"])
        d = sandbox()
        fixtures.materialize_many(fx["seed"], d, 650)
        firsts.append(warmup(binary, d))
        f.append(run_turn(binary, d, "hi", [text_round("ok")])["wall"])
    R["list_650_ms"] = {"unit": "ms", "median": ms(med(f) - med(e)), "best": ms(min(f) - min(e)), "n": len(f),
                        "check": ms(med(f) - med(e)), "wall_650_ms": ms(med(f)), "wall_empty_ms": ms(med(e)),
                        "note": "PROXY: delta of headless startup with 650 foreign-cwd sessions vs empty dir "
                                "(sidecar scan + startup sweeps); no non-interactive list command exists"}
    record_first_runs(R, "list", firsts)


# ---------------------------------------------------------------- tui
def strip(b):
    return ANSI_RE.sub("", b.decode("utf-8", "replace"))


def tui_sample(binary, nsess, fx, d=None):
    d = d or sandbox()
    if nsess and not os.path.isdir(d["sessions"]):
        fixtures.materialize_many(fx["seed"], d, nsess)
    f = start_fake("x", [text_round("ok")])
    m, s = pty.openpty()
    fcntl.ioctl(s, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))
    argv = [binary, "--no-probe", "--server-url", f"http://127.0.0.1:{f.port}", "--model", "test-model",
            "--session-dir", d["sessions"], "--cwd", d["work"]]
    t0 = time.perf_counter()
    p = subprocess.Popen(argv, stdin=s, stdout=s, stderr=s, env=sb_env(d, True), cwd=d["work"],
                         start_new_session=True, close_fds=True)
    os.close(s)
    buf, first, frame, last = b"", None, None, t0
    res = {}

    def pump(until, stop=None):
        nonlocal buf, first, frame, last
        while time.perf_counter() < until:
            r, _, _ = select.select([m], [], [], 0.002)
            if r:
                try:
                    b = os.read(m, 1 << 16)
                except OSError:
                    return True
                if not b:
                    return True
                now = time.perf_counter()
                buf += b
                last = now
                if first is None:
                    first = now - t0
                if frame is None and FRAME_RE.search(strip(buf)):
                    frame = now - t0
            if stop and stop():
                return False
        return False

    try:
        pump(t0 + 8, lambda: frame is not None and time.perf_counter() - last > 0.15)
        if frame is None:
            raise NA("no status bar (regex %r) within 8 s" % FRAME_RE.pattern)
        settled = last - t0
        os.write(m, b"\x03")  # first Ctrl-C only cancels; the second quits
        pump(time.perf_counter() + 0.1)
        te = time.perf_counter()
        os.write(m, b"\x03")
        exited = None
        rss = None
        while time.perf_counter() < te + 3:
            pump(time.perf_counter() + 0.01)
            w, status, ru = os.wait4(p.pid, os.WNOHANG)
            if w:
                exited = time.perf_counter() - te
                rss = rss_bytes(ru)
                p.returncode = 0
                break
        if exited is None:
            res["exit_note"] = "no exit within 3 s of double Ctrl-C"
        res.update(first_byte=first, frame=frame, settled=settled, exit=exited, rss=rss)
        return res
    finally:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
        try:
            os.wait4(p.pid, 0)
        except OSError:
            pass
        os.close(m)
        f.stop()


def m_tui(binary, a, R):
    if PTY_WHY:
        # No PTY here (Windows): say why and let main() record the section as n/a with the reason.
        log(f"skip: tui: {PTY_WHY}")
        raise NA(PTY_WHY)
    fx = fixtures.ensure()
    firsts = []
    for nsess, tag in ((0, "empty"), (650, "650")):
        rs = []
        for _ in range(a.samples_slow * 2):
            # A pty sample cannot be warmed up by a plain turn: the first one
            # pays the same dyld/antivirus read. The discarded first sample is
            # the warm-up, and its frame time is kept as the cold number.
            if WARMUP and not rs:
                cold = tui_sample(binary, nsess, fx)
                if cold["frame"] is not None:
                    firsts.append(cold["frame"])
            rs.append(tui_sample(binary, nsess, fx))
        fr = [r["frame"] for r in rs]
        R[f"tui_first_frame_{tag}_ms"] = {
            "unit": "ms", "median": ms(med(fr)), "best": ms(min(fr)), "n": len(fr),
            "check": ms(med(fr)) if tag == "650" else None,
            "first_byte_median_ms": ms(med([r["first_byte"] for r in rs])),
            "settled_median_ms": ms(med([r["settled"] for r in rs])),
            "note": "spawn to first output matching '<n> IN · <n> OUT' (status bar), pty 120x40"}
        ex = [r["exit"] for r in rs if r["exit"] is not None]
        R[f"tui_exit_{tag}_ms"] = ({"unit": "ms", "median": ms(med(ex)), "n": len(ex), "check": None,
                                    "note": "second Ctrl-C to process exit"} if ex else
                                   {"status": "n/a", "reason": "no exit within 3 s of double Ctrl-C"})
        rb = [r["rss"] for r in rs if r["rss"]]
        if rb:
            R[f"tui_rss_{tag}_bytes"] = {"unit": "bytes", "median": int(med(rb)), "max": max(rb), "n": len(rb), "check": None}
    record_first_runs(R, "tui_first_frame", firsts)


# ---------------------------------------------------------------- budgets
CHECKS = {  # metric -> (budgets.toml key, "max"|"min")
    "version_wall_ms": ("version_wall_ms", "max"), "help_wall_ms": ("help_wall_ms", "max"),
    "version_rss_bytes": ("version_rss_bytes", "max"),
    "roundtrip_50_ms": ("roundtrip_50_ms", "max"), "roundtrip_2000_ms": ("roundtrip_2000_ms", "max"),
    "ndjson_tokens_per_s": ("ndjson_tokens_per_s_min", "min"), "resume_20mb_ms": ("resume_20mb_ms", "max"),
    "list_650_ms": ("list_650_ms", "max"), "tui_first_frame_650_ms": ("tui_first_frame_ms", "max"),
    "turn_rss_bytes": ("turn_rss_bytes", "max"),
}


def load_budgets():
    out = {}
    for line in open(os.path.join(REPO, "budgets.toml"), encoding="utf-8"):
        m = re.match(r"^(\w+)\s*=\s*([0-9.]+)", line)
        if m:
            out[m.group(1)] = float(m.group(2))
    return out


def check(R):
    b, bad = load_budgets(), []
    for name, (key, kind) in CHECKS.items():
        # budgets.toml carries `<key>_windows` where the POSIX number cannot hold on Windows
        # (CreateProcess start-up, PeakWorkingSetSize); the metric keeps its name. A Windows turn
        # metric with no `_windows` ceiling is skipped with a reason rather than compared with the
        # POSIX number: `--full` on Windows is not calibrated yet.
        r = R.get(name)
        if not r or r.get("status") in ("n/a", "timeout") or r.get("check") is None:
            continue
        if os.name == "nt":
            if key + "_windows" in b:
                key += "_windows"
            elif kind == "max":
                print(f"skip: {name}: no {key}_windows ceiling in budgets.toml on Windows "
                      f"(the POSIX {key} cannot hold: CreateProcess start-up, PeakWorkingSetSize)")
                continue
        if key not in b:
            continue
        v = r["check"]
        ok = v <= b[key] if kind == "max" else v >= b[key]
        print(f"budget {'ok  ' if ok else 'FAIL'} {name} {v} {'<=' if kind == 'max' else '>='} {b[key]:.10g}")
        if not ok:
            bad.append(name)
    return bad


# ---------------------------------------------------------------- main
def machine():
    cpu = "unknown"
    try:
        if sys.platform == "darwin":
            cpu = subprocess.check_output(["sysctl", "-n", "machdep.cpu.brand_string"], text=True).strip()
        elif os.name == "nt":
            cpu = platform.processor() or os.environ.get("PROCESSOR_IDENTIFIER", cpu)  # there is no /proc/cpuinfo
        else:
            cpu = re.search(r"model name\s*:\s*(.*)", open("/proc/cpuinfo").read()).group(1)
    except Exception:  # noqa: BLE001
        pass
    return {"cpu": cpu, "cores": os.cpu_count(), "os": platform.platform(), "python": platform.python_version()}


def table(R):
    print(f"{'metric':32} {'best':>12} {'median':>12} {'unit':8} note")
    for k, v in R.items():
        if v.get("status") in ("n/a", "timeout"):
            print(f"{k:32} {v['status']:>12} {'':>12} {'':8} {v['reason']}")
        else:
            print(f"{k:32} {str(v.get('best', '')):>12} {str(v.get('median', v.get('max', ''))):>12} {v.get('unit', ''):8}"
                  f" {v.get('note', '')[:70]}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("binary")
    ap.add_argument("--out")
    ap.add_argument("--only", default=",".join(ALL))
    ap.add_argument("--quiet", action="store_true", help="no table/JSON on stdout (use with --out/--check)")
    ap.add_argument("--check", action="store_true", help="compare against budgets.toml, exit 1 on a miss")
    ap.add_argument("--samples", type=int, default=20, help="startup samples (default 20)")
    ap.add_argument("--section-timeout", type=int, default=900, help="per-section limit in seconds (default 900)")
    ap.add_argument("--rt-samples", type=int, default=5)
    ap.add_argument("--tp-samples", type=int, default=3)
    ap.add_argument("--samples-slow", type=int, default=5, help="resume/list/tui samples")
    ap.add_argument("--no-warmup", action="store_true",
                    help="time the first run in each fresh sandbox")
    ap.add_argument("--fixture-bin", help="binary that generates session fixtures (default: the benchmarked one)")
    a = ap.parse_args()
    sys.stdout.reconfigure(line_buffering=True)
    global WARMUP
    WARMUP = not a.no_warmup
    binary = os.path.abspath(a.binary)
    if not (os.path.isfile(binary) and os.access(binary, os.X_OK)):
        sys.exit(f"not an executable: {binary}")
    fixtures.REF = os.path.abspath(a.fixture_bin) if a.fixture_bin else binary
    lock = lock_base(BASE + ".lock")
    R, timed_out = {}, []
    t0 = time.time()
    load0 = loadavg()
    for sec in a.only.split(","):
        fn = globals().get("m_" + sec)
        if not fn:
            sys.exit(f"unknown section {sec}")
        log(f"[bench] {sec}: start")
        ts = time.time()
        try:
            with section_alarm(a.section_timeout):
                fn(binary, a, R)
        except SectionTimeout:
            kill_descendants()
            timed_out.append(sec)
            R[sec] = {"status": "timeout", "reason": f"exceeded --section-timeout {a.section_timeout}s"}
        except NA as e:
            R[sec] = {"status": "n/a", "reason": str(e)}
        except Exception as e:  # noqa: BLE001
            R[sec] = {"status": "n/a", "reason": f"{type(e).__name__}: {e}"}
        log(f"[bench] {sec}: {'TIMEOUT' if sec in timed_out else 'end'} {time.time() - ts:.1f}s")
    ver = subprocess.run([binary, "--version"], capture_output=True, text=True, env={"PATH": "/usr/bin:/bin"}).stdout.strip()
    method = ("wall: subprocess.Popen (CreateProcess) + Popen.wait, time.perf_counter; "
              "RSS: GetProcessMemoryInfo PeakWorkingSetSize (counts the system DLLs mapped in, so it "
              "reads larger than ru_maxrss); no load average on Windows; fake LLM: tests/e2e/fakellm in-process"
              if os.name == "nt" else
              "wall: os.posix_spawn+os.wait4, CLOCK_MONOTONIC, no Python fork on the startup path; "
              "RSS: wait4 ru_maxrss (cross-check /usr/bin/time); fake LLM: tests/e2e/fakellm in-process")
    out = {"binary": binary, "version": ver, "size_bytes": os.path.getsize(binary), "machine": machine(),
           "load_start": load0, "load_end": loadavg(), "elapsed_s": round(time.time() - t0, 1), "timed_out": timed_out,
           "date": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
           "method": method,
           "metrics": R}
    R["binary_size_bytes"] = {"unit": "bytes", "median": out["size_bytes"], "check": out["size_bytes"]}
    shutil.rmtree(BASE, ignore_errors=True)
    if not a.quiet:
        table(R)
        pub = json.loads(json.dumps(out))
        for v in pub["metrics"].values():
            v.pop("samples", None)
        print(json.dumps(pub, indent=1))
    if a.out:
        with open(a.out, "w") as f:
            json.dump(out, f, indent=1)
            f.write("\n")
    bad = check(R) if a.check else False
    if timed_out:
        log(f"[bench] timed out: {','.join(timed_out)}")
    sys.exit(1 if bad or timed_out else 0)


if __name__ == "__main__":
    main()
