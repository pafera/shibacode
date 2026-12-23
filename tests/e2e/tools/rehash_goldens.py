#!/usr/bin/env python3
"""Rewrite `scenario_sha` in every golden's meta.json to the path-independent hash (no re-record)."""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CONF = os.path.dirname(HERE)
n = 0
for dp, _, fns in os.walk(os.path.join(CONF, "scenarios")):
    for f in sorted(fns):
        if not f.endswith(".json"):
            continue
        sc = json.load(open(os.path.join(dp, f), encoding="utf-8"))
        if not isinstance(sc, dict) or "turns" not in sc:
            continue
        sha = hashlib.sha256(json.dumps(sc, sort_keys=True).encode()).hexdigest()[:16]
        meta = os.path.join(CONF, "goldens", sc["id"], "meta.json")
        if not os.path.exists(meta):
            print("no golden:", sc["id"], file=sys.stderr)
            continue
        m = json.load(open(meta))
        if m.get("scenario_sha") != sha:
            m["scenario_sha"] = sha
            with open(meta, "w") as fh:
                json.dump(m, fh, indent=1)
                fh.write("\n")
            n += 1
print(f"{n} meta.json rewritten")
