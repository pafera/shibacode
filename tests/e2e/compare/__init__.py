"""Comparators. Each module exposes AREAS = {area: extract(run) -> JSON-able}.
Artifacts are stored as goldens and compared with diffutil.diff (requests use
exact string equality, see requests.py)."""
from . import events, fs, requests, session, stdout, verdict
from .normalize import Norm

AREAS = {}
for _m in (events, requests, fs, session, stdout, verdict):
    AREAS.update(_m.AREAS)
ORDER = ["events", "requests", "fs", "session", "stdout", "exit", "verdict"]
DEFAULT_AREAS = [a for a in ORDER if a != "stdout"]  # stdout is opt-in via `compare`


def norm_for(run):
    return Norm(run["paths"], run.get("port"))


def extract(area, run):
    return AREAS[area](run)
