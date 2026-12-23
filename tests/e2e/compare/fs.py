"""L3: working tree + data dir files (not sessions/db: see session.py)."""
import hashlib
import json
import os
import re
import subprocess

from .normalize import Norm

MAX_TEXT = 256 * 1024
DB_SUFFIX = (".db", ".db-shm", ".db-wal", ".sqlite")
# `<DATA>/projects/<name>-<hash>.<ext>`: the hash is of the project path's spelling (see _snap).
PROJECT_KEY = re.compile(r"(^|/)projects/([^/]*)-[0-9a-f]{16}(\.[^/]*)$")
# Runtime droppings: the sqlite bytes (compared by presence below).
# Windows leaves the (empty) `config.toml.lock` behind after the process exits; POSIX removes it.
SKIP_WINDOWS = ("config.toml.lock",) if os.name == "nt" else ()
SKIP_DATA = ("shibacode.db", "shibacode.db-shm", "shibacode.db-wal")


def fold_project_key(key):
    """`projects/<name>-<16 hex>.<ext>` -> `projects/<name>-<KEY>.<ext>`: only keys under
    `projects/`, and the project name stays so distinct projects do not collapse."""
    return PROJECT_KEY.sub(r"\1projects/\2-<KEY>\3", key)


def _walk(root, skip_top=()):
    for dp, dns, fns in os.walk(root):
        dns[:] = sorted(d for d in dns if not (dp == root and d in skip_top))
        for f in sorted(fns):
            p = os.path.join(dp, f)
            yield os.path.relpath(p, root), p


def _sort_entries(v):
    """Equal turn+size cache entries tie in unstable order: sort by canonical JSON."""
    ent = v.get("entries") if isinstance(v, dict) else None
    if isinstance(ent, list):
        ent.sort(key=lambda e: json.dumps(e, sort_keys=True))


def _sort_usage(txt):
    """`config.toml` `[provider_usage."<url>\\0<model>"]` tables are written in unstable order:
    sort those tables among themselves, every other table stays in place."""
    secs, cur = [], []
    for line in txt.split("\n"):
        if line.startswith("[") and cur:
            secs.append(cur)
            cur = []
        cur.append(line)
    secs.append(cur)
    idx = [i for i, sec in enumerate(secs) if sec[0].startswith("[provider_usage.")]
    for i, sec in zip(idx, sorted((secs[i] for i in idx), key=lambda sec: sec[0])):
        secs[i] = sec
    return "\n".join(l for sec in secs for l in sec)


def canon(art):
    """Apply the same sort to an fs artifact recorded before the rule existed (goldens)."""
    data = art.get("data") or {}
    for k, v in data.items():
        if k.endswith(".cache.json"):
            _sort_entries(v)
        if k.endswith("config.toml") and isinstance(v, str):
            data[k] = _sort_usage(v)


def _structured(rel, txt, n):
    """.json/.jsonl: normalise per value (timing keys, ids), not per text."""
    try:
        if rel.endswith(".jsonl"):
            return [n.value(json.loads(l)) for l in txt.splitlines() if l.strip()]
        if rel.endswith(".json"):
            v = n.value(json.loads(txt))
            if rel.endswith(".cache.json"):
                _sort_entries(v)
            return v
    except ValueError:
        pass
    if rel.endswith("config.toml"):
        return _sort_usage(n.text(txt))
    return n.text(txt)


def _snap(root, n, skip_top=(), skip_files=()):
    out = {}
    for rel, p in _walk(root, skip_top):
        if rel in skip_files or rel in SKIP_WINDOWS or os.path.islink(p):
            continue
        try:
            raw = open(p, "rb").read()
        except OSError:
            continue
        key = n.text(rel.replace(os.sep, "/") if os.sep != "/" else rel)  # goldens use `/` keys
        # A project's data files are keyed by a hash of its cwd spelling, which differs per platform
        # (`<name>-<hex>`): the scenario's work dir is already `<W>`, so the hash is not a product fact.
        key = fold_project_key(key)
        if key in out:
            raise ValueError(f"two files fold to the key {key!r}")
        if rel.endswith(DB_SUFFIX):  # sqlite bytes (indexes, caches) are not reproducible: presence only
            out[key] = "<present>"
            continue
        try:
            if len(raw) > MAX_TEXT:
                raise UnicodeDecodeError("utf-8", b"", 0, 1, "big")
            txt = raw.decode("utf-8")
            out[key] = _structured(rel, txt, n)
        except UnicodeDecodeError:
            out[key] = "sha256:" + hashlib.sha256(raw).hexdigest()
    return out


def extract(run):
    n = Norm(run["paths"], run.get("port"))
    work = _snap(run["work"], n, skip_top=(".git",))
    # `git-exec/<hash>`: a git wrapper keyed by this host's git and helper paths.
    data = _snap(run["data"], n, skip_top=("git-exec",), skip_files=SKIP_DATA)
    git = {}
    if os.path.isdir(os.path.join(run["work"], ".git")):
        def g(*a):
            return subprocess.run(["git", "-C", run["work"], *a], capture_output=True, text=True,
                                  env=run["git_env"]).stdout
        git = {"status": n.text(g("status", "--porcelain=v1")),
               "commits": g("rev-list", "--count", "--all").strip(),
               # Normalised: a goal branch carries a millis hex and a counter, so it
               # differs on every run.
               "branches": [n.text(b) for b in g("branch", "--format=%(refname:short)").split()]}
    return {"work": work, "data": data, "git": git}


AREAS = {"fs": extract}
