"""Facts of a Windows host in a run compared with a golden recorded on macOS.

Each rule accepts one known difference and nothing near it; see tests/e2e/README.md, "Windows".
"""
import re

# The estimate for the prompt is this much lower per request: the `Platform:` line is shorter.
TOKENS_PER_REQUEST = (31, 34)
TOKEN_KEY = re.compile(r"^(billed_prompt_tokens|context_peak_tokens|prompt_tokens|total_tokens|prompt|p)$")
TOKEN_LINE = re.compile(r"^(prompt_tokens|total_tokens) = (\d+)$", re.M)
# `/private/tmp` against `C:/Tmp` or Git Bash's `/c/Tmp`.
GOLDEN_ROOT = re.compile(r"(?:/private)?/tmp/(?=cf-)")
ACTUAL_ROOT = re.compile(r"(?:\b[A-Za-z]:|/[a-z])(?:/|\\\\?)Tmp(?:/|\\\\?)(?=cf-)", re.I)
# A worktree and a code index are keyed by a hash of the project path's spelling.
PATH_HASH = re.compile(r"((?:worktrees|code_index)/(?:[\w.]+-)?)[0-9a-f]{16}(?=/|\.db|$)")
# sqlite's own files beside the index: they stay or go with the last connection.
INDEX_SIDE = re.compile(r"(?:^|/)code_index/.*\.db-(?:shm|wal)$")
GIT_VERSION = re.compile(r"git version \d[\w.]*(?: \(Apple Git-[\d.]+\))?")
# Any other absolute path: `/bin/x` is `C:/bin/x`.
DRIVE = re.compile(r"(?<![A-Za-z0-9_])[A-Z]:/(?=[A-Za-z:])")


def _tokens_match(g, a):
    lo, hi = TOKENS_PER_REQUEST
    d = g - a
    return d > 0 and -(-d // hi) <= d // lo


def _bytes_match(g, a):
    """Tool output counted with the host's paths: 6 bytes less for each `C:/Tmp`, 2 more for a `C:`."""
    d = g - a
    return d % 2 == 0 and -12 <= d <= 96


def _text(g, a):
    """`a` in the golden's spelling where only the host's paths and token lines differ."""
    g2, a2 = GOLDEN_ROOT.sub("<TMPROOT>/", g), GOLDEN_ROOT.sub("<TMPROOT>/", ACTUAL_ROOT.sub("<TMPROOT>/", a))
    a2 = DRIVE.sub("/", a2)
    g2, a2 = GIT_VERSION.sub("git version <V>", g2), GIT_VERSION.sub("git version <V>", a2)
    g2, a2 = PATH_HASH.sub(r"\1<KEY>", g2), PATH_HASH.sub(r"\1<KEY>", a2)
    gl, al = TOKEN_LINE.findall(g2), TOKEN_LINE.findall(a2)
    if len(gl) == len(al) and all(
            x[0] == y[0] and (x[1] == y[1] or _tokens_match(int(x[1]), int(y[1]))) for x, y in zip(gl, al)):
        vals = iter(gl)
        a2 = TOKEN_LINE.sub(lambda m: "{} = {}".format(*next(vals)), a2)
    return g if g2 == a2 else a


def fold(g, a, key=None):
    """`a` with each value replaced by the golden's where it differs by a host fact alone."""
    if isinstance(g, dict) and isinstance(a, dict):
        names = {PATH_HASH.sub(r"\1<KEY>", k): k for k in g}
        out = {}
        for k, v in a.items():
            k = k if k in g else names.get(PATH_HASH.sub(r"\1<KEY>", k), k)
            out[k] = fold(g[k], v, k) if k in g else v
        for k in g:
            if k not in out and INDEX_SIDE.search(k):
                out[k] = g[k]
        return out
    if isinstance(g, list) and isinstance(a, list):
        return [fold(g[i], v, key) if i < len(g) else v for i, v in enumerate(a)]
    if isinstance(g, str) and isinstance(a, str):
        return _text(g, a)
    if isinstance(g, int) and isinstance(a, int) and not isinstance(g, bool) and key:
        if TOKEN_KEY.search(key) and _tokens_match(g, a):
            return g
        if key == "bytes" and _bytes_match(g, a):
            return g
    return a
