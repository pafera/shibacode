"""L3: session files (snapshot, journal, meta) and ledger rows.
Node uuids are relabelled by tree position, not source order (the node map's
key order is not stable)."""
import json
import os
import re
import shutil
import sqlite3
import tempfile

from .normalize import PID, RAN_IN, Norm, canon

SESS_EPOCH_NUM = re.compile(r"-(\d{9,11})-")
LEDGER_TABLES = ("token_usage",)
DROP_KEYS = ("suspended_ms", "slow_tool_calls", "gap")  # presence/order depend on timing


def _label_nodes(nodes):
    kids = {}
    for nid, nd in nodes.items():
        kids.setdefault(nd.get("parent_id"), []).append(nid)
    mapping = {}

    def walk(parent, prefix):
        sib = sorted(kids.get(parent, []), key=lambda i: canon(nodes[i].get("message")))
        for r, nid in enumerate(sib):
            lab = f"{prefix}/{r}" if prefix else str(r)
            mapping[nid] = f"<NODE:{lab}>"
            walk(nid, lab)

    walk(None, "")
    for nid in nodes:  # orphans
        mapping.setdefault(nid, "<NODE:orphan>")
    return mapping


PID_CANON_DIGITS = 5  # pid width in the goldens; byte counters are compared as if every pid had it


def _pid_deltas(nodes):
    """Per-turn (digits - PID_CANON_DIGITS) over bash pid notices plus `[ran in]` line bytes, by user-message segment."""
    kids = {}
    for nid, nd in nodes.items():
        kids.setdefault(nd.get("parent_id"), []).append(nid)
    out, parent = [], None
    while kids.get(parent):
        nid = sorted(kids[parent], key=lambda i: canon(nodes[i].get("message")))[0]
        m = nodes[nid].get("message") or {}
        if m.get("role") == "user":
            out.append(0)
        elif out and m.get("role") == "tool" and isinstance(m.get("content"), str):
            for pm in PID.finditer(m["content"]):
                out[-1] += len(re.search(r"\d+", pm.group(0)).group(0)) - PID_CANON_DIGITS
            # A dropped `[ran in N.Ns]` line is not counted either.
            out[-1] += sum(len(rm.group(0)) for rm in RAN_IN.finditer(m["content"]))
        parent = nid
    return out


def _pid_fix(rec, deltas):
    """Byte counters embed the pid's digit count (`pid 4655`) and `[ran in]` lines: make them width- and load-independent."""
    turns = rec.get("turns") if isinstance(rec, dict) else None
    if not isinstance(turns, list):
        return
    # A journal record holds the turns from `turns_from` on.
    deltas = deltas[rec.get("turns_from") or 0:]
    if len(turns) != len(deltas) or not any(deltas):
        return
    for t, d in zip(turns, deltas):
        b = ((t or {}).get("tool_stats") or {}).get("bash")
        if d and isinstance(b, dict) and isinstance(b.get("bytes"), int):
            b["bytes"] -= d


def _ledger(db):
    if not os.path.exists(db):
        return {}
    tmp = tempfile.mkdtemp()
    try:
        for suf in ("", "-wal", "-shm"):
            if os.path.exists(db + suf):
                shutil.copy(db + suf, os.path.join(tmp, "l.db" + suf))
        c = sqlite3.connect(os.path.join(tmp, "l.db"))
        out = {}
        for t in LEDGER_TABLES:
            cur = c.execute(f"select * from {t} order by id")
            cols = [d[0] for d in cur.description]
            out[t] = [dict(zip(cols, r)) for r in cur.fetchall()]
        c.close()
        return out
    except sqlite3.Error as e:
        return {"error": str(e)}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _journal(n, line, deltas=()):
    if not line.startswith("{"):
        return n.text(line)
    raw = json.loads(line)
    _pid_fix(raw, deltas)
    rec = n.value(raw)
    for k in ("upserted", "leaves"):  # unordered in the source
        if isinstance(rec.get(k), list):
            rec[k].sort(key=canon)
    up = (rec.get("cache_delta") or {}).get("upserted") if isinstance(rec, dict) else None
    if isinstance(up, list):  # HashMap order, as `cross_turn_cache.entries`
        up.sort(key=canon)
    return rec


# Session sidecars not compared (the tool-call ledger).
PORT_ONLY_SUFFIXES = (".tools.ndjson",)


def _creation_order(sd, names):
    """Two sessions started in one second differ only by a random nonce, so name order would hand
    `<NONCE1>` to either: order by the epoch, then by the session's first-written file."""
    stems = {}
    for f in names:
        stem = f.split(".", 1)[0]
        t = os.stat(os.path.join(sd, f)).st_mtime_ns
        stems[stem] = min(stems.get(stem, t), t)
    epoch = lambda f: [int(x) for x in SESS_EPOCH_NUM.findall(f)]
    return sorted(names, key=lambda f: (epoch(f), stems[f.split(".", 1)[0]], f))


def extract(run):
    sd = run["sessions"]
    n = Norm(run["paths"], run.get("port"), drop_keys=DROP_KEYS)
    files = _creation_order(sd, os.listdir(sd)) if os.path.isdir(sd) else []
    files = [f for f in files if not f.endswith(PORT_ONLY_SUFFIXES)]
    nodes, sid = {}, []
    for f in files:  # snapshot nodes + journal upserts form one tree
        p = os.path.join(sd, f)
        try:
            if f.endswith(".json"):
                doc = json.load(open(p, encoding="utf-8"))
                nodes.update((doc.get("tree") or {}).get("nodes") or {})
                sid.append(doc.get("id"))
            elif f.endswith(".journal"):
                for l in open(p, encoding="utf-8"):
                    if l.startswith("{"):
                        for nd in json.loads(l).get("upserted") or []:
                            nodes[nd["id"]] = nd
        except (ValueError, KeyError, TypeError):
            continue
    ids = n.ids.setdefault("UUID", {})
    ids.update(_label_nodes(nodes))
    ids.update({i: "<SID>" for i in sid if i})
    deltas = _pid_deltas(nodes)
    out = {}
    for f in files:
        p = os.path.join(sd, f)
        key = n.text(f)
        txt = open(p, encoding="utf-8", errors="replace").read()
        if f.endswith(".journal"):
            out[key] = [_journal(n, l, deltas) for l in txt.splitlines() if l]
        elif f.endswith((".json", ".meta")):
            try:
                raw = json.loads(txt)
                _pid_fix(raw, deltas)
                out[key] = n.value(raw)
                ent = (out[key].get("cross_turn_cache") or {}).get("entries") if isinstance(out[key], dict) else None
                if isinstance(ent, list):  # HashMap order in the source
                    ent.sort(key=canon)
            except ValueError:
                out[key] = n.text(txt)
        else:
            out[key] = "<present>"
    led = _ledger(os.path.join(run["data"], "shibacode.db"))
    return {"files": out, "ledger": n.value(led)}


AREAS = {"session": extract}
