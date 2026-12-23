"""L5: raw stdout lines, for the modes that speak a line protocol instead of
emitting json-events — `--mcp-server` is one.

Every other area parses stdout into a structured shape. A protocol server's
stdout *is* the payload: JSON-RPC lines on stdout, diagnostics on stderr, compared
line-for-line.

Three normalisations:

- **Key order.** JSON objects are unordered by the spec, so a line that parses
  as JSON is re-serialised with sorted keys first.
- **`serverInfo.version`.** A bare `X.Y.Z` in a JSON field, so `Norm`'s
  `shibacode vX.Y.Z` rule does not match it; it would otherwise pin the recording
  build's version.
- **`inputSchema`.** This area compares the protocol envelope — ids, `jsonrpc`,
  tool *names* and descriptions, and every `tools/call` result — not the schema
  bodies (hand-written in `data/tools/*.json`). The schema is replaced by a marker recording whether it was present and
  an object, so a missing or non-object schema still fails.
"""
import json
import re

from .normalize import Norm

VERSION_FIELD = re.compile(r'"version":\s*"[^"]*"')


def _strip_schemas(v):
    """Replace every `tools[*].inputSchema` with a marker of its *semantic* content.

    The marker keeps the property names and the required list — what a caller actually acts on —
    and drops the `schemars` metadata (`$schema`, `title`, `default`, `format`, `minimum`) plus the
    nullable `type` spelling. A missing schema, or one that is not an object, still fails.
    """
    if isinstance(v, dict):
        for k, val in list(v.items()):
            if k == "inputSchema":
                if isinstance(val, dict):
                    props = val.get("properties")
                    v[k] = {
                        "__schema__": "object",
                        "__props__": sorted(props.keys()) if isinstance(props, dict) else [],
                        "__required__": sorted(val.get("required") or []),
                    }
                else:
                    v[k] = {"__schema__": type(val).__name__}
            else:
                _strip_schemas(val)
    elif isinstance(v, list):
        for e in v:
            _strip_schemas(e)
    return v


def _canonical(line):
    try:
        return json.dumps(_strip_schemas(json.loads(line)), sort_keys=True, separators=(",", ":"))
    except (ValueError, TypeError):
        return line


def extract(run):
    n = Norm(run["paths"], run.get("port"), extra_text=[(VERSION_FIELD, '"version":"<VERSION>"')])
    out = []
    for i, ph in enumerate(run["phases"]):
        if len(run["phases"]) > 1:
            out.append({"kind": "__phase", "n": i})
        for line in ph["stdout"].splitlines():
            if not line.strip():
                continue
            out.append(_canonical(n.text(line)))
    return out


AREAS = {"stdout": extract}
