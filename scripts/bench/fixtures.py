"""Session fixtures for bench.py: real sessions driven through a shibacode binary
and the fake LLM, cached under tests/e2e/.cache/bench/<tag>/ (git-ignored)."""
import json
import os
import shutil
import subprocess
import sys
import time
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
CONF = os.path.join(os.path.dirname(os.path.dirname(HERE)), "tests", "e2e")
sys.path[:0] = [CONF, os.path.join(CONF, "fakellm")]
import run as crun  # noqa: E402
import server as fakesrv  # noqa: E402

REF = None  # set by bench.py
GEN = "g1"
BASE = os.path.join(crun.TMPROOT, "shibabench")
BIG_BYTES = 20_000_000
_cache = None


def _drive(d, prompt, rounds, resume=None):
    sc = {"id": "bench/fixture", "turns": [{"prompt": prompt, "rounds": rounds}]}
    f = fakesrv.FakeServer(sc, None).start()
    try:
        argv = [REF, "--headless", "--json-events", "--no-probe", "--agent", "--server-url",
                f"http://127.0.0.1:{f.port}", "--model", "test-model", "--session-dir", d["sessions"], "--cwd", d["work"]]
        if resume:
            argv += ["--resume", resume]
        p = subprocess.run(argv, input=prompt + "\n", capture_output=True, text=True, env=crun.child_env(d, {}, {}),
                           cwd=d["work"], timeout=300)
        if p.returncode != 0 or '"kind":"done"' not in p.stdout:
            raise RuntimeError(f"fixture drive failed rc={p.returncode}: {p.stdout[-300:]} {p.stderr[-300:]}")
    finally:
        f.stop()


def _session(d):
    """The one session file in the sandbox (every drive after the first resumes it)."""
    js = [n for n in os.listdir(d["sessions"]) if n.endswith(".json")]
    if len(js) != 1:
        raise RuntimeError(f"expected one session in {d['sessions']}, found {sorted(js)}")
    return os.path.join(d["sessions"], js[0])


def _meta(d):
    return json.load(open(_session(d) + ".meta"))


def _save(d, out):
    os.makedirs(out, exist_ok=True)
    names = []
    for n in os.listdir(d["sessions"]):
        p = os.path.join(d["sessions"], n)
        if os.path.isfile(p) and n.endswith((".json", ".json.meta", ".journal")):
            shutil.copyfile(p, os.path.join(out, n))
            names.append(n)
    return sorted(names)


def _gen_hist(target, out):
    d = crun.make_sandbox({"files": {f"f{i}.txt": "x\n" for i in range(target)}}, BASE)
    idx, turn, msgs, sess = 0, 0, 0, None
    cap = target + 10  # every turn adds >= 2 messages
    while msgs < target - 2:
        if turn >= cap:
            raise RuntimeError(f"_gen_hist({target}): {turn} turns but only {msgs} messages; session not growing")
        k = max(0, min(400, (target - msgs - (3 if msgs == 0 else 2)) // 2))
        rounds = [{"tool_calls": [{"id": f"c{idx + i}", "name": "glob", "arguments": json.dumps({"pattern": f"f{idx + i}.txt"})}],
                   "usage": [100, 5, 0]} for i in range(k)] + [{"text": f"seed answer {turn}", "usage": [100, 5, 0]}]
        _drive(d, f"seed turn {turn}", rounds, sess)
        sess = sess or _session(d)
        idx += k
        turn += 1
        msgs = _meta(d)["messages_count"]
    return {"files": _save(d, out), "messages": msgs}


def _gen_seed(out):
    d = crun.make_sandbox({}, BASE)
    _drive(d, "seed", [{"text": "seed answer"}])
    return {"files": _save(d, out), "messages": _meta(d)["messages_count"]}


def _pad(text, n, tag):
    line = f"{tag} lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor\n"
    return (line * (n // len(line) + 1))[:n]


def _gen_big(src, out):
    """hist2000 plus an inactive side branch of padded messages (bulk that is loaded
    but not sent; a 20 MB history cannot fit any context window without compacting)."""
    os.makedirs(out, exist_ok=True)
    js = next(n for n in src["files"] if n.endswith(".json"))
    snap = json.load(open(os.path.join(src["dir"], js), encoding="utf-8"))
    tree = snap["tree"]
    base = os.path.getsize(os.path.join(src["dir"], js))
    count = 1000
    each = (BIG_BYTES - base) // count
    prev = tree["root_id"]
    for i in range(count):
        nid = str(uuid.uuid4())
        role = "user" if i % 2 == 0 else "assistant"
        node = {"id": nid, "parent_id": prev, "message": {"role": role, "content": _pad("", each, nid[:8])},
                "branch_id": "alt", "created_unix": snap["created_unix"]}
        if role == "assistant":
            node["finish_reason"] = "stop"
        tree["nodes"][nid] = node
        prev = nid
    tree["leaves"].append(prev)
    for n in src["files"]:
        if not n.endswith(".json"):
            shutil.copyfile(os.path.join(src["dir"], n), os.path.join(out, n))
    with open(os.path.join(out, js), "w", encoding="utf-8") as f:
        json.dump(snap, f, ensure_ascii=False, separators=(",", ":"))
    return {"files": sorted(os.listdir(out)), "messages": src["messages"]}


def ensure():
    """-> {'seed','hist50','hist2000','big20mb'}: each {dir, files, messages[, bytes]}."""
    global _cache
    if _cache:
        return _cache
    global REF
    if not (REF and os.path.isfile(REF) and os.access(REF, os.X_OK)):
        raise RuntimeError(f"binary for fixture generation not found: {REF}")
    ver = subprocess.run([REF, "--version"], capture_output=True, text=True).stdout.split()[-1]
    root = os.path.join(CONF, ".cache", "bench", f"{GEN}-{ver}")
    man = os.path.join(root, "manifest.json")
    if os.path.exists(man):
        _cache = json.load(open(man))
        return _cache
    t0 = time.time()
    shutil.rmtree(root, ignore_errors=True)
    fx = {}
    for name, fn in (("seed", lambda o: _gen_seed(o)), ("hist50", lambda o: _gen_hist(50, o)),
                     ("hist2000", lambda o: _gen_hist(2000, o))):
        out = os.path.join(root, name)
        fx[name] = fn(out)
        fx[name]["dir"] = out
    out = os.path.join(root, "big20mb")
    fx["big20mb"] = _gen_big(fx["hist2000"], out)
    fx["big20mb"]["dir"] = out
    js = next(n for n in fx["big20mb"]["files"] if n.endswith(".json"))
    fx["big20mb"]["bytes"] = os.path.getsize(os.path.join(out, js))
    json.dump(fx, open(man, "w"), indent=1)
    print(f"fixtures generated in {time.time() - t0:.0f}s: {root}", file=sys.stderr)
    _cache = fx
    return fx


def install(fix, d):
    for n in fix["files"]:
        shutil.copyfile(os.path.join(fix["dir"], n), os.path.join(d["sessions"], n))
    return os.path.join(d["sessions"], next(n for n in fix["files"] if n.endswith(".json")))


def materialize_many(seed, d, count):
    """count renamed copies of the seed session, other cwds, staggered times."""
    js = next(n for n in seed["files"] if n.endswith(".json"))
    snap = json.load(open(os.path.join(seed["dir"], js), encoding="utf-8"))
    meta = json.load(open(os.path.join(seed["dir"], js + ".meta"), encoding="utf-8"))
    now = int(time.time())
    for i in range(count):
        t = now - 60 * (i + 1)
        uid = uuid.uuid4()
        proj = f"p{i % 20}"
        stem = f"session-{proj}-{t}-{uid.hex}"
        for o in (snap, meta):
            o["id"], o["cwd"], o["created_unix"], o["updated_unix"] = str(uid), f"{BASE}/other/{proj}", t, t
        p = os.path.join(d["sessions"], stem + ".json")
        with open(p, "w", encoding="utf-8") as f:
            json.dump(snap, f, ensure_ascii=False, separators=(",", ":"))
        with open(p + ".meta", "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
        os.utime(p, (t, t))
