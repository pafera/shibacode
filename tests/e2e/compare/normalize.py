"""Normalisation shared by all comparators (see tests/e2e/README.md)."""
import json
import re

UUID = re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b")
NONCE32 = re.compile(r"(?<![0-9a-zA-Z])[0-9a-f]{32}(?![0-9a-zA-Z])")
ISO_TS = re.compile(r"\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?")
REF = re.compile(r'(?:(?<=shiba#)|(?<=ref=\\")|(?<=ref="))[0-9a-f]{10}')  # expand_output refs: random per run
PID = re.compile(r"\(pid \d+, running [\d:]+\)")
CONN_DROP = re.compile(r"unexpected EOF during chunk size line|Connection reset by peer \(os error \d+\)")  # RST vs FIN race
SESS_EPOCH = re.compile(r"(session-[A-Za-z0-9_.-]*?-)\d{9,11}(-)")
VERSION = re.compile(r"\bshibacode[ /]v?\d+\.\d+\.\d+\b")
# Goal and subagent branch names carry a millis hex and a counter, so they differ on every
# run. The slug is kept as the key so the same goal always maps to the same placeholder. A
# goal's plan path embeds the branch minus its `goal-` prefix, and the worktree path embeds the branch, so all three
# have to be replaced or the derived forms would leak the raw hex.
PLAN_PATH = re.compile(r"docs/plan-([a-z0-9][a-z0-9-]*?)-[0-9a-f]{8,}-[0-9a-f]{1,6}(?:-\d+)?\.md")
GOAL_BRANCH = re.compile(r"goal-([a-z0-9][a-z0-9-]*?)-[0-9a-f]{8,}-[0-9a-f]{1,6}\b")
SUBAGENT_BRANCH = re.compile(r"subagent-\d+-[0-9a-f]{8,}\b")
# `{n}s elapsed` in a goal stage banner (a duration, so it moves with machine load).
ELAPSED_BANNER = re.compile(r"\b\d+s elapsed\b")
# bash `elapsed_note` (`[ran in 1.5s]` line, >= 1 s): present only under load. Raw request bodies hold `\n` escaped.
RAN_IN = re.compile(r"\[ran in \d+\.\ds\](?:\n|\\n)")
# A goal worktree's own commit id. The binary makes that commit with the real clock, so
# `acceptance_gated_tip` differs between two runs of the SAME binary (`--determinism` reproduces it).
# Deliberately narrow: `base_commit` is the fixture's pinned commit and DOES match, so normalising
# every `*_commit` would throw away real signal. Keyed on the field name, never on the shape — a
# content hash (`read_image`'s image bytes) is 40 hex too and IS deterministic.
SHA_KEY = re.compile(r"_tip$")
SHA40 = re.compile(r"[0-9a-f]{40}")
TS_KEY = re.compile(r"(_unix|_at|_ts|_secs|_ms|_millis|_ns|mtime)$|^(ms|gap|ts|timestamp|elapsed|duration)$")


class Norm:
    """paths: placeholder -> real path (longest real path replaced first).
    Ids get placeholders in order of first appearance, per Norm instance."""

    def __init__(self, paths, port=None, extra_text=(), drop_keys=()):
        self.drop_keys = set(drop_keys)
        # A list of (placeholder, real path) pairs, or a dict of the same: several spellings of one
        # path share a placeholder, so a list keeps them all (a dict would keep only the last).
        pairs = paths.items() if isinstance(paths, dict) else paths
        self.paths = sorted(((v, k) for k, v in pairs if v),
                            key=lambda kv: -len(kv[0].pattern if isinstance(kv[0], re.Pattern) else kv[0]))
        self.port = port
        self.ids = {}
        self.extra = list(extra_text)  # (compiled regex, repl)

    def _id(self, kind, v):
        d = self.ids.setdefault(kind, {})
        if v not in d:
            d[v] = f"<{kind}{len(d) + 1}>"
        return d[v]

    def text(self, s):
        for real, ph in self.paths:
            if isinstance(real, re.Pattern):
                s = real.sub(ph, s)
                continue
            s = s.replace(real, ph)
            if real.startswith("/private/"):
                s = s.replace(real[len("/private"):], ph)
        if self.port:
            s = s.replace(f"127.0.0.1:{self.port}", "<FAKE>").replace(f"localhost:{self.port}", "<FAKE>")
        s = SESS_EPOCH.sub(r"\1<EPOCH>\2", s)
        s = UUID.sub(lambda m: self._id("UUID", m.group(0)), s)
        s = NONCE32.sub(lambda m: self._id("NONCE", m.group(0)), s)
        s = REF.sub(lambda m: self._id("REF", m.group(0)), s)
        s = PID.sub("(pid <PID>, running <T>)", s)
        s = CONN_DROP.sub("<CONN_DROP>", s)
        s = ISO_TS.sub("<TS>", s)
        s = VERSION.sub("shibacode <VERSION>", s)
        s = PLAN_PATH.sub(lambda m: self._id("PLAN", m.group(1)), s)
        s = GOAL_BRANCH.sub(lambda m: self._id("GOAL", m.group(1)), s)
        s = SUBAGENT_BRANCH.sub(lambda m: self._id("SUB", m.group(0)), s)
        s = ELAPSED_BANNER.sub("<N>s elapsed", s)
        s = RAN_IN.sub("", s)
        for rx, repl in self.extra:
            s = rx.sub(repl, s)
        return s

    def value(self, o, key=None):
        """Normalise a JSON value; dict keys are visited sorted so id
        placeholders do not depend on source key order."""
        if isinstance(o, dict):
            return {self.text(k): self.value(o[k], k) for k in sorted(o) if k not in self.drop_keys}
        if isinstance(o, list):
            return [self.value(x, key) for x in o]
        if isinstance(o, str):
            if key and SHA_KEY.search(key) and SHA40.fullmatch(o):
                return "<SHA>"
            return self.text(o)
        if isinstance(o, (int, float)) and not isinstance(o, bool) and key and TS_KEY.search(key):
            return "<TIME>"
        return o


def canon(o):
    return json.dumps(o, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
