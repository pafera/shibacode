#!/usr/bin/env python3
"""Re-apply `compare/normalize.py` to every stored golden (no re-record).

A golden stores the *normalised* artifacts, so a new rule in `normalize.py` leaves older
goldens holding the raw text while the run under test produces the placeholder. Re-recording
would fix that too, but it re-runs every scenario; this only rewrites
the strings a rule already governs. Idempotent: normalised text does not match a second time.

  renormalize_goldens.py --check   # list scenarios whose goldens would change (exit 1 if any)
  renormalize_goldens.py           # rewrite them
"""
import argparse
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CONF = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(CONF, "compare"))
import normalize  # noqa: E402


def norm_value(o):
    """`Norm.value` with no sandbox paths (a golden already carries `<W>`/`<DATA>`…)."""
    return normalize.Norm({}).value(o)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="report, do not write")
    a = ap.parse_args()
    changed = []
    for d in sorted(glob.glob(os.path.join(CONF, "goldens", "*", "*"))):
        if not os.path.isdir(d):
            continue
        sid = "/".join(d.split(os.sep)[-2:])
        for f in sorted(glob.glob(os.path.join(d, "*.json"))):
            if f.endswith("meta.json"):
                continue
            old = json.load(open(f, encoding="utf-8"))
            new = norm_value(old)
            if new != old:
                changed.append((sid, os.path.basename(f)))
                if not a.check:
                    with open(f, "w", encoding="utf-8") as fh:
                        json.dump(new, fh, indent=1, ensure_ascii=False, sort_keys=True)
                        fh.write("\n")
    for sid, area in changed:
        print(f"{'would change' if a.check else 'rewrote'}: {sid}/{area}")
    print(f"{len(changed)} golden file(s) {'to change' if a.check else 'rewritten'}")
    return 1 if (a.check and changed) else 0


if __name__ == "__main__":
    sys.exit(main())
