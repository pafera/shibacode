"""L1: json-events stream. Text/thinking chunks are concatenated per message;
tool_call/tool_result runs (parallel tools) are ordered by id; estimated
usage counts are masked."""
import json

from .normalize import Norm

VERDICT_SCHEMA = "shibacode.run-verdict.v1"


def parse_stdout(stdout):
    """-> (events, verdict_or_None). Non-JSON lines become __raw events."""
    evs, verdict = [], None
    for line in stdout.splitlines():
        if not line.strip():
            continue
        try:
            o = json.loads(line)
        except ValueError:
            evs.append({"kind": "__raw", "line": line})
            continue
        if not isinstance(o, dict):  # plain-text answers such as `4` or `true` parse as JSON
            evs.append({"kind": "__raw", "line": line})
        elif o.get("schema") == VERDICT_SCHEMA:
            verdict = o
        else:
            evs.append(o)
    return evs, verdict


def _merge(evs):
    out = []
    for e in evs:
        if out and e.get("kind") in ("text", "thinking") and out[-1].get("kind") == e["kind"]:
            out[-1] = dict(out[-1], text=out[-1].get("text", "") + e.get("text", ""))
        else:
            out.append(dict(e))
    return out


def _order_tools(evs):
    out, run = [], []

    def flush():
        run.sort(key=lambda e: (str(e.get("id")), e["kind"] != "tool_call"))
        fr = [e for e in run if e["kind"] == "tool_result" and e.get("name") == "find_relevant"]
        if len(fr) > 1:  # parallel first-time index builds race on a sqlite lock: result is ok or "database is locked"
            for e in fr:
                e["ok"], e["output"] = "<RACE>", "<RACE: parallel find_relevant>"
        out.extend(run)
        run.clear()

    for e in evs:
        if e.get("kind") in ("tool_call", "tool_result"):
            run.append(e)
        else:
            flush()
            out.append(e)
    flush()
    return out


def extract(run):
    n = Norm(run["paths"], run.get("port"))
    out = []
    for i, ph in enumerate(run["phases"]):
        evs, _ = parse_stdout(ph["stdout"])
        evs = _order_tools(_merge(evs))
        for e in evs:
            if e.get("kind") == "usage" and e.get("estimated") is True:
                for k in ("prompt_tokens", "completion_tokens", "total_tokens", "prompt_cache_hit_tokens"):
                    if k in e:
                        e[k] = "<EST>"
        if len(run["phases"]) > 1:
            out.append({"kind": "__phase", "n": i})
        out.extend(n.value(e) for e in evs)
    return out


AREAS = {"events": extract}
