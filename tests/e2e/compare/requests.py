"""L2: request log. Completion POST bodies are compared as exact strings
(after path/id/timestamp substitution); other requests as a sorted list."""
from .normalize import Norm

COMPLETION = ("/v1/chat/completions", "/v1/messages", "/v1/responses")
KEEP_HEADERS = ("accept", "content-type", "authorization", "x-api-key", "api-key", "anthropic-version")


def extract(run):
    n = Norm(run["paths"], run.get("port"))
    comp, aux = [], []
    for r in run["requests"]:
        p = r["path"].split("?")[0]
        if p in COMPLETION:
            comp.append({"path": n.text(r["path"]), "served": r["served"],
                         "headers": {k: v for k, v in sorted(r["headers"].items()) if k in KEEP_HEADERS},
                         "body": n.text(r["body"])})
        else:
            aux.append(f"{r['method']} {n.text(r['path'])}")
    return {"completions": comp, "aux": sorted(aux)}


AREAS = {"requests": extract}
