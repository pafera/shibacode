"""Print the raw (unmasked) VT grid at each snapshot of one scenario.

usage: python3 tests/e2e/tui/dump_grid.py <absolute bin> <scenario id> [settle_ms]

A debugging aid for a differing scenario: `run.py -v` shows the masked diff,
this shows the rows, scrollback depth and cursor the masks were applied to.
"""
import importlib.util
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("tui_run", HERE / "run.py")
tr = importlib.util.module_from_spec(spec)
sys.modules["tui_run"] = tr
spec.loader.exec_module(tr)

last = [None]
_snapshot = tr.vt.Screen.snapshot


def _remember(self):
    last[0] = self
    return _snapshot(self)


tr.vt.Screen.snapshot = _remember
_mask = tr.mask


def _dump(snap, norm, sc, paths):
    s = last[0]
    print("--- grid scrollback=%d cursor=%s" % (len(s.scrollback), (s.cursor_row, s.cursor_col)))
    for i, row in enumerate(s.rows_text()):
        if row.strip():
            print(i, repr(row[:78]))
    return _mask(snap, norm, sc, paths)


tr.mask = _dump

if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    sc = [x for x in tr.load_scenarios(sys.argv[2]) if x["id"] == sys.argv[2]][0]
    if len(sys.argv) > 3:
        sc["settle_ms"] = int(sys.argv[3])
    tr.run_scenario(sc, sys.argv[1])
