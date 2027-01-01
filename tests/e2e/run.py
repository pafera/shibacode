#!/usr/bin/env python3
"""End-to-end golden runner. See tests/e2e/README.md.

  run.py                     run --bin against goldens
  run.py --record            run --bin, write goldens
  run.py --determinism       run --bin twice, compare (checks the normaliser)
  run.py --expected FILE     gate: run only the scenarios FILE lists (ids/globs, `#` comments);
                             a listed id matching no scenario is an error
  run.py --report            run all scenarios, print the passing ones not in expected-pass.txt
"""
import argparse
import concurrent.futures as cf
try:
    import fcntl
except ImportError:  # Windows
    fcntl = None
    import msvcrt


def _lock(f):
    if fcntl:
        fcntl.flock(f, fcntl.LOCK_EX)
    else:  # msvcrt.locking gives up after ~10 s; retry until the holder is done
        while True:
            try:
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_LOCK, 1)
                return
            except OSError:
                pass


def _unlock(f):
    if fcntl:
        fcntl.flock(f, fcntl.LOCK_UN)
    else:
        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
import fnmatch
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
LSP_MOCK = os.path.join(REPO, "tests", "data", "lsp", "mock_server.py")
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "fakellm"))
import compare  # noqa: E402
from compare import diffutil, host  # noqa: E402
import server as fakeserver  # noqa: E402

DEFAULT_ARGV = ["--headless", "--json-events", "--no-probe", "--agent"]
TMPROOT = os.path.realpath("/tmp")
GIT_DATE = "2020-01-01T00:00:00Z"
# The committer identity the sandbox git uses (GIT_CONFIG_GLOBAL=/dev/null leaves none, and a
# Windows git merge then fails with "Committer identity unknown").
GIT_IDENTITY = ("Fixture", "fixture@example.invalid")
IS_WINDOWS = os.name == "nt"
# The system prompt's host line: a fact about the machine, folded on both sides of a comparison.
PLATFORM_LINE = re.compile(r"Platform: (macos|linux|windows|freebsd) \([^)]*\)")
# Paths the product reports: it prints them forward-slashed, and a Windows run keeps
# backslashes in some fields, so a separator is folded to one form on both sides.
PATH_KEY = re.compile(r"(_path|_dir|_file|^path$|^cwd$)$")
SEP = re.compile(r"\\")
# The git shim's dir name is a hash of the git path it wraps (`/usr/bin/git` on macOS, `C:/...` on
# Windows), so on Windows only that hash segment folds (see fold_git_shim).
GIT_SHIM_DIR = re.compile(r"(^|/)git-shim/[0-9a-f]{16}(?=/|$)")
GIT_SHIM_FILE = re.compile(r"(^|/)git-shim/[^/]+/git$")
# The shim's `exec '<real git>' -c ...` line: the real git path is a host fact.
GIT_SHIM_EXEC = re.compile(r"exec '(?:[^'\n]|'\\'')*' -c ")


def macos_note():
    """The BSD-userland note the prompt appends after the Platform line on macOS, if present."""
    p = os.path.join(REPO, "data", "prompts", "system", "macos_note.md")
    try:
        return open(p, encoding="utf-8").read().strip("\n")
    except OSError:
        return ""


def toml_path(p):
    """A path pasted into a TOML basic string: a Windows `C:\\Users` backslash is an invalid escape."""
    return p.replace("\\", "/")


def posix_path(p):
    """`p` with backslashes turned into `/`: what the product prints, and what a fixture writes.

    The product reports paths forward-slashed, so a fixture that pastes `{SANDBOX}` into a config
    or a prompt must paste this form; on POSIX it is `p` unchanged.
    """
    return p.replace("\\", "/")


def path_spellings(name, p):
    """(placeholder, path) for every spelling the product can print for `p`. On Windows that is the
    native `C:\\...`, the forward-slash `C:/...` a normalised path prints as, and the `\\\\`-escaped
    form JSON bodies carry. A path followed by a separator is registered too: it has to turn
    `<SESS>\\session-...` into `<SESS>/session-...`, not `<SESS>\\session-...`. The normaliser
    replaces the longest real path first, so all of them can be registered at once."""
    if not p or not IS_WINDOWS:
        return [(name, p)]
    out = [(name, p)]
    fwd = p.replace("\\", "/")
    # The comparers replace a path before turning `\\`-escaped JSON into values, so a body's
    # `C:\\\\Users` spelling has to be registered too, not only the `\\`-escaped value form.
    for alt in (fwd, fwd.replace("/", "\\"), fwd.replace("/", "\\\\"), p.replace("\\", "\\\\")):
        if alt != p and all(alt != q for _, q in out):
            out.append((name, alt))
    if fwd[1:3] == ":/":  # Git Bash: `/c/Tmp/x`; a scenario's own `/tmp/x`
        out.append((name, f"/{fwd[0].lower()}{fwd[2:]}"))
        if fwd[2:].lower().startswith("/tmp/"):
            out.append((name, "/tmp" + fwd[len("C:/Tmp"):]))
    for q in [q for _, q in out]:
        out.append((name + "/", q + "/"))
        # A backslash separator must not eat the backslash of a JSON escape that follows the
        # path (`path\\n` is a path and a newline, not `<W>/n`), so it needs a lookahead.
        out.append((name + "/", re.compile(re.escape(q) + r"\\(?![ntrbfu\"'\\/0-9x])")))
    return out


def setup_shell():
    """The shell a `setup` script runs in: POSIX `sh`.

    On Windows `sh` can resolve to a non-POSIX shell first on PATH (a zsh port with no
    `printf`), so the Git-for-Windows `sh.exe` is named explicitly; elsewhere it is `sh`.
    """
    if IS_WINDOWS:
        # Git for Windows' sh is a real POSIX shell; another `sh.exe` earlier on PATH may
        # not be (this host has an UnxUtils one).
        for cand in (r"C:\Program Files\Git\usr\bin\sh.exe", r"C:\Program Files\Git\bin\sh.exe"):
            if os.path.isfile(cand):
                return cand
    return "sh"


def windows_env():
    """What a child process needs on Windows that a from-scratch env lacks: `SYSTEMROOT` (without it
    a socket connect fails with `Input/output error (os error 5)`) and `COMSPEC`."""
    sysroot = os.environ.get("SYSTEMROOT") or os.environ.get("SystemRoot") or "C:\\Windows"
    return {"SYSTEMROOT": sysroot, "COMSPEC": os.path.join(sysroot, "System32", "cmd.exe")}


def windows_posix_path():
    """The real directories of `sh` and `git` (Git for Windows puts them on PATH).

    The product scrubs its children's env down to an allowlist that keeps PATH as given: with the
    POSIX-only `/usr/bin:/bin:...` a Windows spawn of `sh` fails with os error 2. The sandbox's
    git identity also runs `git`, which a bare `Git\\cmd` is not enough for (git.exe lives in
    `Git\\mingw64\\bin`). Only where the host has them: a POSIX-only golden run is unchanged.
    """
    if not IS_WINDOWS:
        return ""
    host = os.environ.get("PATH") or ""
    found = []
    for prog in ("sh.exe", "git.exe"):
        p = shutil.which(prog, path=host)
        if p and os.path.dirname(p) not in found:
            found.append(os.path.dirname(p))
    return ";".join(found)


# ---------------------------------------------------------------- scenarios
def load_scenarios(paths, pattern):
    files = []
    for p in paths:
        if os.path.isdir(p):
            for dp, _, fns in os.walk(p):
                files += [os.path.join(dp, f) for f in fns if f.endswith(".json")]
        else:
            files.append(p)
    out = []
    for f in sorted(files):
        try:
            sc = json.load(open(f, encoding="utf-8"))
        except ValueError as e:
            sys.exit(f"{f}: invalid JSON: {e}")
        if not isinstance(sc, dict) or "turns" not in sc:
            continue
        try:
            fakeserver.sc.validate(sc)  # one validator for the runner and the standalone server
        except ValueError as e:
            sys.exit(f"{f}: {e}")
        # Hash the scenario alone: the path of the checkout must not make goldens stale.
        sc["_sha"] = hashlib.sha256(json.dumps(sc, sort_keys=True).encode()).hexdigest()[:16]
        sc["_file"] = f
        if pattern and not any(fnmatch.fnmatch(sc["id"], g) or g in sc["id"] for g in pattern):
            continue
        out.append(sc)
    ids = [s["id"] for s in out]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        sys.exit(f"duplicate scenario ids: {sorted(dup)}")
    return out


# ---------------------------------------------------------------- execution
def git(args, cwd, env):
    subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True)


def rmtree(path):
    """shutil.rmtree that survives Windows: a .git object is read-only there, so the plain
    rmtree raises PermissionError ([WinError 5] Access is denied) and the sandbox is never cleaned."""

    def onerror(func, p, _exc):
        try:
            os.chmod(p, stat.S_IWRITE | stat.S_IREAD)
            func(p)
        except OSError:
            pass

    shutil.rmtree(path, onerror=onerror)


def make_sandbox(sc, base):
    if os.path.exists(base):
        rmtree(base)
    d = {k: os.path.join(base, k) for k in ("home", "data", "sessions", "work", "tmp")}
    for p in d.values():
        os.makedirs(p)
    fx = sc.get("fixture")
    if fx:
        src = os.path.join(HERE, "fixtures", fx)
        if not os.path.isdir(src):
            raise RuntimeError(f"fixture {fx!r} not found")
        shutil.copytree(src, d["work"], symlinks=True, dirs_exist_ok=True)
    for rel, content in (sc.get("files") or {}).items():
        p = os.path.join(d["work"], rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        # newline="\n": the fixtures and the goldens are LF, and a CRLF file on Windows changes
        # what a glob, a grep or a read reports.
        with open(p, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
    genv = git_env(d["home"])
    git(["init", "-q", "-b", "main"], d["work"], genv)
    git(["add", "-A"], d["work"], genv)
    git(["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
         "commit", "-q", "--allow-empty", "-m", "init"], d["work"], genv)
    # `setup` (a shell script, or a path under `fixtures/`) runs AFTER the initial commit, so a
    # scenario can need a branch, a worktree or a second commit before turn 1
    # (the goal scenarios). It runs with the sandbox's git identity, so its commits are byte-reproducible.
    setup = sc.get("setup")
    if setup:
        script = setup
        cand = os.path.join(HERE, "fixtures", setup)
        if os.path.isfile(cand):
            script = open(cand, encoding="utf-8").read()
        # Paths pasted into TOML/basic strings by the script: a Windows `C:\Users` is an invalid escape.
        script = script.replace("{LSPMOCK}", toml_path(LSP_MOCK)).replace("{SANDBOX}", posix_path(base))
        p = subprocess.run([setup_shell(), "-c", script], cwd=d["work"], env=setup_env(genv),
                           capture_output=True, encoding="utf-8", errors="replace")
        if p.returncode != 0:
            raise RuntimeError(f"setup failed for {sc['id']!r}: {p.stderr.strip()}")
    d["git_env"] = genv
    return d


def write_trust(d, url):
    """`trusted`: trust_repo_commands = true for the work dir (`<DATA>/projects/<project_key>.toml`)."""
    cwd = d["work"]
    h = 0xcbf29ce484222325
    for b in cwd.encode():
        h = ((h ^ b) * 0x100000001b3) & 0xFFFFFFFFFFFFFFFF
    key = f"{os.path.basename(cwd.rstrip('/')) or 'project'}-{h:016x}"
    os.makedirs(os.path.join(d["data"], "projects"), exist_ok=True)
    with open(os.path.join(d["data"], "projects", key + ".toml"), "w", encoding="utf-8", newline="\n") as f:
        f.write(f'server_url = "{url}"\nmodel = "test-model"\ntrust_repo_commands = true\n')


def windows_cmd(path, *words):
    """A `.cmd` at `path` running `words` with the caller's arguments: Windows starts no `#!` file."""
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write("@" + " ".join(f'"{w}"' for w in words) + " %*\r\n")
    return path


def lsp_mock(base):
    """The mock language server as a program this host can start."""
    if not IS_WINDOWS:
        return LSP_MOCK
    return windows_cmd(os.path.join(base, "mock_server.py.cmd"), sys.executable, LSP_MOCK)


def startable_scripts(base, cfg):
    """`cfg` naming a `.cmd` in place of each `{SANDBOX}/*.sh` a setup script wrote (Windows only)."""
    if not IS_WINDOWS:
        return cfg
    for name in sorted(os.listdir(base)):
        sh = os.path.join(base, name)
        if name.endswith(".sh") and toml_path(sh) in cfg:
            text = open(sh, encoding="utf-8").read()
            with open(sh, "w", encoding="utf-8", newline="\n") as f:
                f.write(text.replace("python3 ", f'"{posix_path(sys.executable)}" '))
            cfg = cfg.replace(toml_path(sh), toml_path(windows_cmd(sh + ".cmd", setup_shell(), posix_path(sh))))
    return cfg


def can_symlink():
    """Windows makes a link only with a privilege; without one Git Bash's `ln -s` copies the file."""
    if not IS_WINDOWS:
        return True
    d = tempfile.mkdtemp()
    try:
        os.symlink(d, os.path.join(d, "link"))
        return True
    except OSError:
        return False
    finally:
        rmtree(d)


def git_env(home):
    return {"PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "HOME": home, "GIT_CONFIG_GLOBAL": "/dev/null",
            "GIT_CONFIG_NOSYSTEM": "1", "GIT_AUTHOR_DATE": GIT_DATE, "GIT_COMMITTER_DATE": GIT_DATE,
            # Windows' git has no fallback identity (GIT_CONFIG_GLOBAL=/dev/null), so `git merge`
            # failed with `Committer identity unknown` (headless/merge_goal_conflict).
            "GIT_AUTHOR_NAME": GIT_IDENTITY[0], "GIT_AUTHOR_EMAIL": GIT_IDENTITY[1],
            "GIT_COMMITTER_NAME": GIT_IDENTITY[0], "GIT_COMMITTER_EMAIL": GIT_IDENTITY[1],
            "LC_ALL": "C"}


def setup_env(genv):
    """A `setup` script's env: the sandbox git identity and a minimal PATH."""
    env = {**genv, "PATH": "/usr/bin:/bin:/usr/sbin:/sbin"}
    if IS_WINDOWS:
        env.update(windows_env())
        env["PATH"] = ";".join([env["PATH"], windows_posix_path()])
        tmp = os.environ.get("TMPDIR") or os.environ.get("TEMP")
        if tmp:
            env["TMPDIR"] = tmp
    return env


def child_env(d, sc, phase):
    h = d["home"]
    env = {"PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "HOME": h, "TMPDIR": d["tmp"],
           "XDG_CONFIG_HOME": os.path.join(h, ".config"), "XDG_DATA_HOME": os.path.join(h, ".local/share"),
           "XDG_CACHE_HOME": os.path.join(h, ".cache"), "XDG_STATE_HOME": os.path.join(h, ".local/state"),
           "SHIBACODE_DATA_DIR": d["data"], "SHIBACODE_KEYRING_BACKEND": "memory", "SHIBACODE_NO_AUDIO": "1", "SHIBACODE_RETRY_TIME_SCALE": "50",
           "SHIBACODE_TIMER_SCALE": "30",
           "LANG": "en_US.UTF-8", "TZ": "UTC", "NO_COLOR": "1", "TERM": "dumb",
           "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1",
           "GIT_AUTHOR_NAME": GIT_IDENTITY[0], "GIT_AUTHOR_EMAIL": GIT_IDENTITY[1],
           "GIT_COMMITTER_NAME": GIT_IDENTITY[0], "GIT_COMMITTER_EMAIL": GIT_IDENTITY[1]}
    env.update(sc.get("env") or {})
    env.update(phase.get("env") or {})
    if IS_WINDOWS:
        # The product's child processes (git, sh) need the Windows system dir on PATH, and a
        # from-scratch env has no SYSTEMROOT: without it a socket connect fails with
        # `Input/output error (os error 5)` before the fake server is ever reached.
        sysroot = windows_env()["SYSTEMROOT"]
        env.update(windows_env())
        env["PATH"] = ";".join([env["PATH"], os.path.join(sysroot, "System32"), sysroot, windows_posix_path()])
        # A NUL byte ends the environment block on Windows, so any key with an empty value silently
        # truncates everything after it (the server URL, the data dir): drop those instead.
        for k in [k for k, v in env.items() if not v]:
            del env[k]
    return env


def gen_stdin(s):
    """stdin is text or {"text": T, "repeat": N, "suffix": S}: T*N + S (large inputs)."""
    if isinstance(s, dict):
        return s["text"] * s.get("repeat", 1) + s.get("suffix", "")
    return s


def decoded(b):
    return b.decode("utf-8", errors="replace").replace("\r\n", "\n")


def prompts_of(sc, phase):
    if phase.get("stdin") is not None:
        return gen_stdin(phase["stdin"])
    if sc.get("stdin") is not None and not sc.get("phases"):
        return gen_stdin(sc["stdin"])
    idx = phase.get("turns")
    turns = sc["turns"] if idx is None else [sc["turns"][i] for i in idx]
    # A `prompt_match` turn is a nested worker's prompt: it arrives on the model side, never as
    # typed input, so it contributes nothing to stdin.
    return "".join(t["prompt"] + "\n" for t in turns if "prompt" in t)


def phases_of(sc):
    """Explicit phases, else one process per turn: --json-events treats all of
    stdin as ONE prompt, so extra turns resume the session (`execute` adds `--resume`)."""
    if sc.get("phases"):
        return sc["phases"]
    argv = sc.get("argv") or DEFAULT_ARGV
    # One process per USER turn; a `prompt_match` turn has no prompt to send.
    user_idx = [i for i, t in enumerate(sc["turns"]) if "prompt" in t]
    if len(user_idx) > 1 and "--json-events" in argv and sc.get("stdin") is None:
        return [{"turns": [i]} for i in user_idx]
    return [{}]


def execute(sc, bins, areas, keep=False):
    """Run scenario once -> (artifacts, info)."""
    h = hashlib.sha1(sc["id"].encode()).hexdigest()[:8]
    base = os.path.join(TMPROOT, f"cf-{h}")
    lock = open(base + ".lock", "w")
    _lock(lock)
    fake = None
    try:
        d = make_sandbox(sc, base)
        log = os.path.join(base, "requests.jsonl")
        fake = fakeserver.FakeServer(sc, log).start()
        url = f"http://127.0.0.1:{fake.port}"
        cfg = ""
        kind = {"anthropic": "anthropic", "responses": "openai-responses"}.get(sc.get("dialect", "openai"))
        if kind:
            cfg += f'[provider_kinds]\n"{url}" = "{kind}"\n'
        mock = lsp_mock(base)
        mcp_mock = os.path.join(REPO, "tests", "data", "mcp", "mock_server.py")
        # Paths pasted into TOML basic strings: a Windows `C:\Users\...` is an invalid escape there.
        cfg += sc.get("config_toml", "").replace("{FAKE}", url).replace("{MCPMOCK}", toml_path(mcp_mock)).replace("{LSPMOCK}", toml_path(mock)).replace("{SANDBOX}", toml_path(base))
        cfg = startable_scripts(base, cfg)
        if sc.get("trusted"):
            write_trust(d, url)
        if cfg:
            with open(os.path.join(d["data"], "config.toml"), "w", encoding="utf-8", newline="\n") as f:
                f.write(cfg)
        phases, info = [], {"stderr": []}
        for k, ph in enumerate(phases_of(sc)):
            argv = [a.replace("{FAKE}", url).replace("{MCPMOCK}", mcp_mock).replace("{LSPMOCK}", LSP_MOCK)
                    for a in (ph.get("argv") or sc.get("argv") or DEFAULT_ARGV)]
            # UX-1: `--headless`/`-p` start a fresh session, so every phase after the first resumes the latest.
            if k and not ph.get("fresh") and not {"--resume", "--new", "--no-session"} & set(argv):
                argv.append("--resume")
            for flag, val in (("--server-url", url), ("--model", "test-model"),
                              ("--session-dir", d["sessions"]), ("--cwd", d["work"])):
                if flag not in argv:
                    argv += [flag, val]
            binary = bins.get(ph.get("bin") or "primary") or bins["primary"]
            t0 = time.time()
            try:
                # Bytes: text mode would send `\r\n` on Windows.
                p = subprocess.run([binary, *argv], input=prompts_of(sc, ph).encode(), capture_output=True,
                                   cwd=d["work"], env=child_env(d, sc, ph), timeout=sc.get("timeout_s", 180),
                                   start_new_session=True)
                rc, out, err = p.returncode, decoded(p.stdout), decoded(p.stderr)
            except subprocess.TimeoutExpired as e:
                rc, out, err = "timeout", (e.stdout or b"").decode(errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or ""), "timeout"
            info["secs"] = info.get("secs", 0) + time.time() - t0
            info["stderr"].append(err)
            phases.append({"exit": rc, "stdout": out})
        reqs = []
        if os.path.exists(log):
            reqs = [json.loads(l) for l in open(log, encoding="utf-8") if l.strip()]
        # `strict_rounds`: every scripted round must be served. A prompt that stopped matching
        # (prompt drift in `data/prompts/`, a changed code path) leaves its queue behind and the
        # request falls to `tail`, which otherwise shows up only as a puzzling behaviour diff.
        unserved = fake.script.unserved()
        if unserved and sc.get("strict_rounds"):
            raise RuntimeError(
                f"{len(unserved)} scripted round(s) never served, (turn, round) {unserved[:8]}"
                " — a prompt stopped matching (drift?) or the run took another path")
        # The product prints `C:/...` for a path handed to it as `C:\...` (and a JSON body holds the
        # `\\`-escaped form), so every spelling of each path has to map to its placeholder.
        paths = {"<W>": d["work"], "<DATA>": d["data"], "<SESS>": d["sessions"],
                 "<TMP>": d["tmp"], "<HOME>": d["home"], "<LSPMOCK>": mock}
        run = {"phases": phases, "requests": reqs, "work": d["work"], "data": d["data"],
               "sessions": d["sessions"], "port": fake.port, "git_env": d["git_env"],
               "paths": [kv for name, p in paths.items() for kv in path_spellings(name, p)]}
        if IS_WINDOWS:
            run["paths"] += [(n, n + ".cmd") for n in ("mock_server.py", "lspwrap.sh")]
        arts = {a: compare.extract(a, run) for a in areas}
        return arts, info
    finally:
        if fake:
            fake.stop()
        if not keep:
            rmtree(base)
        _unlock(lock)
        lock.close()  # lock file is left in place: unlinking races with waiters


# ---------------------------------------------------------------- goldens
def golden_dir(root, sid):
    return os.path.join(root, *sid.split("/"))


def write_golden(root, sc, arts, ver):
    d = golden_dir(root, sc["id"])
    shutil.rmtree(d, ignore_errors=True)
    os.makedirs(d)
    for a, v in arts.items():
        with open(os.path.join(d, a + ".json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(v, f, indent=1, ensure_ascii=False, sort_keys=True)
            f.write("\n")
    with open(os.path.join(d, "meta.json"), "w", newline="\n") as f:
        json.dump({"scenario_sha": sc["_sha"], "reference": ver, "areas": list(arts)}, f, indent=1)
        f.write("\n")


def read_golden(root, sc, areas):
    d = golden_dir(root, sc["id"])
    # A scenario whose answer differs on Windows itself has its own golden.
    if IS_WINDOWS and os.path.isdir(golden_dir(root + "-windows", sc["id"])):
        d = golden_dir(root + "-windows", sc["id"])
    if not os.path.isdir(d):
        return None, "no golden (run with --record)"
    meta = json.load(open(os.path.join(d, "meta.json")))
    if meta.get("scenario_sha") != sc["_sha"]:
        return None, "golden stale: scenario changed since recording (re-record)"
    return {a: json.load(open(os.path.join(d, a + ".json"), encoding="utf-8")) for a in areas
            if os.path.exists(os.path.join(d, a + ".json"))}, None


# ---------------------------------------------------------------- main
def _platform_line(o):
    """The first `Platform: <os> (<arch>)` line anywhere in an artifact, or None."""
    m = PLATFORM_LINE.search(json.dumps(o))
    return m.group(0) if m else None


def _strip_note(s, note):
    """Drop the macOS BSD note and the newline that joined it to the Platform line, in the raw,
    once-escaped (request body) and twice-escaped (request artifact) forms."""
    for nl, body in (("\n", note), ("\\n", note), ("\\\\n", note)):
        s = s.replace(nl + body, "")
    return s


def fold_host_lines(o, fold_platform=False):
    """Fold the host-dependent `# Environment` text, only when `fold_platform` (the golden was
    recorded on another platform than this run: goldens come from macOS).

    Folds: the `Platform: <os> (<arch>)` line to a placeholder, and the macOS-only BSD note (with
    the single newline that precedes it). Nothing is folded when both sides name the same
    platform, so a real change to that block still differs. Also folds backslashes in path-valued
    fields, on Windows only.
    """
    if isinstance(o, dict):
        return {k: fold_path_field(fold_host_lines(v, fold_platform)) if (IS_WINDOWS and PATH_KEY.search(k))
                else fold_host_lines(v, fold_platform) for k, v in o.items()}
    if isinstance(o, list):
        return [fold_host_lines(x, fold_platform) for x in o]
    if isinstance(o, str) and fold_platform:
        note = macos_note()
        if note:
            o = _strip_note(o, note)
        return PLATFORM_LINE.sub("Platform: <HOST>", o)
    return o


def _fold_key(k):
    return compare.fs.fold_project_key(GIT_SHIM_DIR.sub(r"\1git-shim/<KEY>", k) if IS_WINDOWS else k)


def fold_project_keys(o):
    """Rename each project data file to a host-independent key (`projects/<name>-<KEY>.<ext>`).

    A project's data files are keyed by a hash of its cwd's spelling, which differs per platform,
    so the hash is not a product fact; the project name and extension stay, so distinct files stay
    apart, and two keys folding to one is an error rather than a silent overwrite.

    On Windows only, the git shim's dir hash (a hash of the git path) folds, and the shim file's
    `exec '<git path>'` is compared with that path replaced by `<GIT>`.
    """
    if isinstance(o, dict):
        out = {}
        for k, v in o.items():
            nk = _fold_key(k)
            if nk in out:
                raise ValueError(f"two fs keys fold to {nk!r}")
            if IS_WINDOWS and GIT_SHIM_FILE.search(k) and isinstance(v, str):
                v = GIT_SHIM_EXEC.sub("exec '<GIT>' -c ", v)
            out[nk] = fold_project_keys(v)
        return out
    if isinstance(o, list):
        return [fold_project_keys(x) for x in o]
    return o


def fold_path_field(o):
    """A path-valued string field: forward slashes are the canonical spelling the product
    reports, so a backslash left in one is a host spelling, not a product difference. Windows only."""
    if isinstance(o, str):
        return SEP.sub("/", o)
    if isinstance(o, list):
        return [fold_path_field(x) for x in o]
    return o


def compare_arts(golden, actual):
    golden, actual = json.loads(json.dumps(golden)), json.loads(json.dumps(actual))
    gp, ap = _platform_line(golden), _platform_line(actual)
    foreign = gp is not None and ap is not None and gp != ap
    golden, actual = fold_host_lines(golden, foreign), fold_host_lines(actual, foreign)
    for art in (golden, actual):
        if "fs" in art:
            art["fs"] = fold_project_keys(art["fs"])
    for art in (golden, actual):
        if "fs" in art:
            compare.fs.canon(art["fs"])
    if IS_WINDOWS:
        actual = host.fold(golden, actual)
    out = []
    for a in compare.ORDER:
        if a in golden and a in actual:
            ds = diffutil.diff(golden[a], actual[a])
            if ds:
                out.append((a, ds))
    return out


def one(sc, args, bins):
    areas = [a for a in (sc.get("compare") or compare.DEFAULT_AREAS) if a in compare.AREAS]
    t0 = time.time()
    try:
        if args.record:
            arts, info = execute(sc, bins, areas, args.keep)
            write_golden(args.goldens, sc, arts, bins["version"])
            return sc, [], info, time.time() - t0, None
        if args.determinism:
            g, _ = execute(sc, bins, areas, args.keep)
        else:
            g, err = read_golden(args.goldens, sc, areas)
            if g is None:
                return sc, [("golden", [err])], {}, time.time() - t0, None
        arts, info = execute(sc, bins, areas, args.keep)
        return sc, compare_arts(g, arts), info, time.time() - t0, None
    except Exception as e:  # noqa: BLE001
        return sc, [("error", [f"{type(e).__name__}: {e}"])], {}, time.time() - t0, e


EXPECTED_DEFAULT = os.path.join(HERE, "expected-pass.txt")


def read_expected(path):
    pats = []
    for line in open(path, encoding="utf-8"):
        line = line.split("#", 1)[0].strip()
        if line:
            pats.append(line)
    return pats


def listed(sid, pats):
    return any(fnmatch.fnmatchcase(sid, g) for g in pats)


def version_of(binary):
    env = {"PATH": "/usr/bin:/bin", "HOME": "/nonexistent"}
    if IS_WINDOWS:
        env.update(windows_env())
    try:
        return subprocess.run([binary, "--version"], capture_output=True, text=True, timeout=60,
                              env=env).stdout.strip()
    except Exception:  # noqa: BLE001
        return "unknown"


def find_new():
    if os.environ.get("SHIBACODE_BIN"):
        return os.environ["SHIBACODE_BIN"]
    for c in ("target/shiba/release/shibacode", "target/release/shibacode", "build/release/shibacode", "build/shibacode", "shibacode"):
        for name in ((c, c + ".exe") if IS_WINDOWS else (c,)):
            p = os.path.join(REPO, name)
            if os.path.isfile(p) and os.access(p, os.X_OK):
                return p
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("paths", nargs="*", help="scenario files/dirs (default tests/e2e/scenarios)")
    ap.add_argument("--record", action="store_true", help="write goldens from --bin")
    ap.add_argument("--determinism", action="store_true", help="run --bin twice, compare")
    ap.add_argument("--bin", help="binary under test (env SHIBACODE_BIN)")
    ap.add_argument("--goldens", default=os.path.join(HERE, "goldens"))
    ap.add_argument("-k", action="append", default=[], help="id substring/glob filter (repeatable)")
    ap.add_argument("-j", type=int, default=os.cpu_count() or 2)
    ap.add_argument("--keep", action="store_true", help="keep sandboxes under /tmp/cf-*")
    ap.add_argument("--expected", metavar="FILE", help="run only scenarios listed in FILE (gate)")
    ap.add_argument("--report", action="store_true", help="list passing scenarios missing from expected-pass.txt")
    ap.add_argument("-v", action="store_true", help="print all diff lines and stderr of failing runs")
    args = ap.parse_args()
    if IS_WINDOWS:
        # A redirected stdout on Windows is cp1252 by default, and scenario text carries
        # characters it cannot encode (`→`), which would crash the run mid-report.
        for stream in (sys.stdout, sys.stderr):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except (AttributeError, ValueError):
                pass

    # Absolute: `execute` runs the binary with cwd=<sandbox>/work, and Windows resolves a relative
    # binary path against that cwd (FileNotFoundError: [WinError 2]).
    new = args.bin or find_new()
    if not new:
        sys.exit("no binary under test: pass --bin or set SHIBACODE_BIN")
    new = os.path.abspath(new)
    if not (os.path.isfile(new) and os.access(new, os.X_OK)):
        sys.exit(f"--bin binary not found: {new}")
    bins = {"primary": new, "version": version_of(new)}
    scs = load_scenarios(args.paths or [os.path.join(HERE, "scenarios")], args.k)
    pats = []
    if args.expected or args.report:
        pats = read_expected(args.expected or EXPECTED_DEFAULT)
    if args.expected:
        dead = [g for g in pats if not any(fnmatch.fnmatchcase(s["id"], g) for s in load_scenarios(
            args.paths or [os.path.join(HERE, "scenarios")], []))]
        if dead:
            sys.exit(f"expected-pass.txt lists ids matching no scenario: {dead}")
        scs = [s for s in scs if listed(s["id"], pats)]
    if args.report:
        scs = [s for s in scs if not listed(s["id"], pats)]

    if not can_symlink():
        for s in [s for s in scs if "ln -s" in json.dumps(s["turns"])]:
            print(f"SKIP {s['id']}: this host cannot create symlinks")
            scs.remove(s)

    bad = 0
    passed = []
    t0 = time.time()
    with cf.ThreadPoolExecutor(max_workers=max(1, args.j)) as ex:
        for sc, diffs, info, secs, exc in ex.map(lambda s: one(s, args, bins), scs):
            if diffs:
                bad += 1
                if args.report:
                    continue
                print(f"DIFF {sc['id']} ({secs:.1f}s)")
                for area, ds in diffs:
                    print(f"  [{area}] {len(ds)} difference(s)")
                    for line in ds[: (40 if args.v else 6)]:
                        print(f"    {line}")
                if args.v and info.get("stderr"):
                    print("  stderr: " + info["stderr"][-1][-600:].replace("\n", "\n    "))
            else:
                passed.append(sc["id"])
                if not args.report:
                    print(f"ok   {sc['id']} ({secs:.1f}s)" if not args.record else f"rec  {sc['id']} ({secs:.1f}s)")
    if args.record:
        print(f"{len(scs)} scenarios recorded in {time.time() - t0:.1f}s")
        return 0
    if args.report:
        for sid in passed:
            print(f"PASS {sid}")
        print(f"{len(scs)} unlisted scenarios, {len(passed)} pass (add to tests/e2e/expected-pass.txt)")
        return 0
    print(f"{len(scs)} scenarios, {bad} differing")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
