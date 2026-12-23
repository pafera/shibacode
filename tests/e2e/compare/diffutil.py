"""Small structural diff producing readable lines."""
import difflib


def _short(v, n=160):
    s = repr(v)
    return s if len(s) <= n else s[:n] + f"...({len(s)} chars)"


def str_diff(a, b, ctx=60):
    for i, (x, y) in enumerate(zip(a, b)):
        if x != y:
            return f"first difference at char {i}: golden=...{a[max(0, i - ctx):i + ctx]!r} actual=...{b[max(0, i - ctx):i + ctx]!r}"
    return f"length differs: golden={len(a)} actual={len(b)} (common prefix equal; tail golden={a[len(b):][:ctx]!r} actual={b[len(a):][:ctx]!r})"


def diff(a, b, path="", out=None, limit=40):
    """golden a vs actual b."""
    out = [] if out is None else out
    if len(out) >= limit:
        return out
    if type(a) is not type(b) and not (isinstance(a, (int, float)) and isinstance(b, (int, float))):
        out.append(f"{path or '.'}: golden={_short(a)} actual={_short(b)}")
    elif isinstance(a, dict):
        for k in sorted(set(a) | set(b), key=str):
            p = f"{path}.{k}"
            if k not in b:
                out.append(f"{p}: missing in actual (golden={_short(a[k])})")
            elif k not in a:
                out.append(f"{p}: unexpected in actual ({_short(b[k])})")
            else:
                diff(a[k], b[k], p, out, limit)
    elif isinstance(a, list):
        if len(a) != len(b):
            out.append(f"{path or '.'}: length golden={len(a)} actual={len(b)}")
        for i, (x, y) in enumerate(zip(a, b)):
            diff(x, y, f"{path}[{i}]", out, limit)
    elif a != b:
        if isinstance(a, str) and isinstance(b, str) and (len(a) > 80 or len(b) > 80):
            out.append(f"{path or '.'}: {str_diff(a, b)}")
        else:
            out.append(f"{path or '.'}: golden={_short(a)} actual={_short(b)}")
    return out[:limit]
