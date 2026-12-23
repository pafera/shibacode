"""L4: exit code and RunVerdict line."""
from . import events
from .normalize import Norm


def extract_exit(run):
    return [{"exit": ph["exit"]} for ph in run["phases"]]


def extract_verdict(run):
    n = Norm(run["paths"], run.get("port"))
    out = []
    for ph in run["phases"]:
        _, v = events.parse_stdout(ph["stdout"])
        out.append(n.value(v) if v is not None else None)
    return out


AREAS = {"exit": extract_exit, "verdict": extract_verdict}
