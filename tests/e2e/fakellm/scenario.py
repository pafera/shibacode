"""Scenario loading and the scripted-response state machine (no I/O)."""
import json
import re
import threading

DEFAULT_USAGE = [10, 20, 0]  # prompt, completion, cached (total = p + c)
TAIL_TEXT = "done"


def load(path):
    with open(path, encoding="utf-8") as f:
        sc = json.load(f)
    validate(sc)
    return sc


CAPTURE = re.compile(r"\{\{(\w+)\}\}")


def validate(sc):
    for k in ("id", "turns"):
        if k not in sc:
            raise ValueError(f"scenario missing {k!r}")
    if sc.get("dialect", "openai") not in ("openai", "anthropic", "responses"):
        raise ValueError("dialect must be openai|anthropic|responses")
    groups = set()
    for t in sc["turns"]:
        if ("prompt" in t) == ("prompt_match" in t):
            raise ValueError("turn needs exactly one of prompt (exact) or prompt_match (regex)")
        if "rounds" not in t:
            raise ValueError("turn needs rounds")
        if "prompt_match" in t:
            try:
                rx = re.compile(t["prompt_match"])
            except re.error as e:
                raise ValueError(f"turn prompt_match is not a valid regex: {e}") from e
            groups |= set(rx.groupindex)
    # `{{name}}` in a round is filled from a named group of the matching `prompt_match`. Checked at
    # load time so a typo fails the run instead of being sent to the model verbatim.
    for t in sc["turns"]:
        for r in t["rounds"]:
            if not any(k in r for k in ("text", "tool_calls", "error")) and "finish" not in r:
                raise ValueError(f"round has no content: {r}")
            for name in CAPTURE.findall(json.dumps(r)):
                if name not in groups:
                    raise ValueError(
                        f"round uses {{{{{name}}}}} but no prompt_match defines a group {name!r}")


def finish_of(rnd):
    return rnd.get("finish") or ("tool_calls" if rnd.get("tool_calls") else "stop")


def usage_of(rnd):
    """[p, c, cached] or None (no usage frame)."""
    if "usage" in rnd:
        return rnd["usage"]
    return list(DEFAULT_USAGE)


class Script:
    """Routes a request to the next unused round of the turn whose prompt equals the request's
    last real user message — or, for a `prompt_match` turn, whose regex it matches. Exact prompts
    are tried first; patterns then follow in file order. Else the tail answer."""

    def __init__(self, sc):
        self.sc = sc
        self.lock = threading.Lock()
        self.queues = {}  # key -> [(turn_idx, round_idx, round)]
        self.patterns = []  # (compiled regex, key), in file order
        for ti, t in enumerate(sc["turns"]):
            if "prompt" in t:
                key = ("p", t["prompt"])
            else:
                key = ("m", t["prompt_match"])
                self.patterns.append((re.compile(t["prompt_match"]), key))
            q = self.queues.setdefault(key, [])
            for ri, r in enumerate(t["rounds"]):
                q.append((ti, ri, r))
        self.served = 0  # scripted rounds served so far
        self.captured = {}  # named groups of the last matching prompt_match
        self.fault_used = {}
        self.faults = sc.get("faults", [])
        self.tail = sc.get("tail", {"text": TAIL_TEXT, "usage": None})

    def next_fault(self):
        """Fault for the next scripted round, consuming one use; call under lock."""
        for i, f in enumerate(self.faults):
            if f.get("round", 0) != self.served:
                continue
            times = f.get("times", 1)
            used = self.fault_used.get(i, 0)
            if times == "always" or used < times:
                self.fault_used[i] = used + 1
                return f
        return None

    def route(self, candidates):
        """candidates: last-user-message texts (most specific first).
        Returns (label, round, fault). Faults do not consume rounds."""
        with self.lock:
            fault = self.next_fault()
            if fault is not None and (fault.get("status") or fault.get("whole_response")):
                return "fault", None, fault
            failing = fault is not None and (
                fault.get("drop_after_chunks") is not None or fault.get("stall") or fault.get("stall_ms")
                or fault.get("content_type") == "application/json")
            key = None
            for c in candidates:  # an exact prompt beats a pattern
                if self.queues.get(("p", c)):
                    key = ("p", c)
                    break
            if key is None:
                for rx, k in self.patterns:
                    if not self.queues.get(k):
                        continue
                    for c in candidates:
                        m = rx.search(c)
                        if m:
                            key = k
                            self.captured.update({n: v for n, v in m.groupdict().items() if v is not None})
                            break
                    if key is not None:
                        break
            if key is not None:
                q = self.queues[key]
                ti, ri, rnd = q[0] if failing else q.pop(0)  # failed responses do not consume the round
                self.served += 0 if failing else 1
                return f"t{ti}r{ri}", self.render(rnd), fault
            return "tail", self.tail, fault

    def render(self, rnd):
        """`{{name}}` in a round's strings, filled from the captures. Call under lock."""
        if not self.captured:
            return rnd
        def sub(s):
            return CAPTURE.sub(lambda m: self.captured.get(m.group(1), m.group(0)), s)
        out = dict(rnd)
        for k in ("text", "reasoning"):
            if isinstance(out.get(k), str):
                out[k] = sub(out[k])
        if out.get("tool_calls"):
            calls = []
            for c in out["tool_calls"]:
                c = dict(c)
                if isinstance(c.get("arguments"), str):
                    c["arguments"] = sub(c["arguments"])
                calls.append(c)
            out["tool_calls"] = calls
        return out

    def unserved(self):
        """Scripted rounds no request consumed, as (turn, round). `strict_rounds` fails on these:
        a prompt that stopped matching (prompt drift) leaves its whole queue behind."""
        with self.lock:
            return [(ti, ri) for q in self.queues.values() for (ti, ri, _) in q]
