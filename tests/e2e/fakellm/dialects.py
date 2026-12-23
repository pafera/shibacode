"""SSE emitters. Each returns (frames, ) where frames is a list of complete
SSE frame strings (including the trailing blank line). The terminal frame
(`data: [DONE]` for chat) is returned separately so faults can omit it."""
import json
from scenario import finish_of, usage_of


def _j(o, sort=False):
    return json.dumps(o, separators=(",", ":"), ensure_ascii=False, sort_keys=sort)


def _split(s, n):
    if not n or n <= 0 or len(s) <= n:
        return [s]
    return [s[i:i + n] for i in range(0, len(s), n)]


def _data(o, sort=False):
    return "data: " + _j(o, sort) + "\n\n"


def _ev(name, o):
    return f"event: {name}\ndata: {_j(o)}\n\n"


# ---- OpenAI chat completions (mirrors MockLlmBuilder byte for byte) ----
def openai(rnd, model="test-model"):
    frames = []
    cs = rnd.get("chunk_size")
    if rnd.get("error"):
        return [_data({"error": rnd["error"]}, True)], True
    if rnd.get("reasoning"):
        for p in _split(rnd["reasoning"], cs):
            frames.append(_data({"choices": [{"delta": {"reasoning_content": p}, "finish_reason": None}]}, True))
    finish = finish_of(rnd)
    calls = rnd.get("tool_calls") or []
    if calls:
        if rnd.get("text"):
            for p in _split(rnd["text"], cs):
                frames.append(_data({"choices": [{"delta": {"content": p}, "finish_reason": None}]}, True))
        for i, tc in enumerate(calls):
            last = i == len(calls) - 1
            frames.append(_data({"choices": [{"delta": {"tool_calls": [{
                "index": 0, "id": tc["id"], "type": "function",
                "function": {"name": tc["name"], "arguments": tc["arguments"]}}]},
                "finish_reason": finish if last else None}]}, True))
    elif "text" in rnd and rnd["text"] is None:  # `text: null`: bare finish chunk, `delta: {}`
        frames.append(_data({"choices": [{"delta": {}, "finish_reason": finish}]}, True))
    else:
        parts = _split(rnd.get("text") or "", cs)
        for i, p in enumerate(parts):
            last = i == len(parts) - 1
            frames.append(_data({"choices": [{"delta": {"content": p},
                                              "finish_reason": finish if last else None}]}, True))
    u = usage_of(rnd)
    if u:
        p, c, cached = (list(u) + [0, 0, 0])[:3]
        uo = {"prompt_tokens": p, "completion_tokens": c, "total_tokens": p + c}
        if cached:
            uo["prompt_tokens_details"] = {"cached_tokens": cached}
        frames.append(_data({"choices": [], "usage": uo}, True))
    return frames, False


OPENAI_DONE = "data: [DONE]\n\n"

_STOP = {"stop": "end_turn", "length": "max_tokens", "tool_calls": "tool_use", "content_filter": "refusal"}


# ---- Anthropic /v1/messages ----
def anthropic(rnd, model="test-model"):
    f = []
    u = usage_of(rnd)
    p, c, cached = (list(u) + [0, 0, 0])[:3] if u else (0, 0, 0)
    f.append(_ev("message_start", {"type": "message_start", "message": {
        "id": "msg_fake", "type": "message", "role": "assistant", "model": model, "content": [],
        "stop_reason": None, "stop_sequence": None,
        "usage": {"input_tokens": max(p - cached, 0), "output_tokens": 1,
                  "cache_read_input_tokens": cached, "cache_creation_input_tokens": 0}}}))
    if rnd.get("error"):
        f.append(_ev("error", {"type": "error", "error": {
            "type": rnd["error"].get("type", "api_error"), "message": rnd["error"].get("message", "fake error")}}))
        return f, True
    cs = rnd.get("chunk_size")
    idx = 0

    def block(start, deltas):
        nonlocal idx
        f.append(_ev("content_block_start", {"type": "content_block_start", "index": idx, "content_block": start}))
        for d in deltas:
            f.append(_ev("content_block_delta", {"type": "content_block_delta", "index": idx, "delta": d}))
        f.append(_ev("content_block_stop", {"type": "content_block_stop", "index": idx}))
        idx += 1

    if rnd.get("reasoning"):
        ds = [{"type": "thinking_delta", "thinking": s} for s in _split(rnd["reasoning"], cs)]
        ds.append({"type": "signature_delta", "signature": "fake-sig"})
        block({"type": "thinking", "thinking": "", "signature": ""}, ds)
    if rnd.get("text") or not rnd.get("tool_calls"):
        block({"type": "text", "text": ""},
              [{"type": "text_delta", "text": s} for s in _split(rnd.get("text") or "", cs)])
    for tc in rnd.get("tool_calls") or []:
        block({"type": "tool_use", "id": tc["id"], "name": tc["name"], "input": {}},
              [{"type": "input_json_delta", "partial_json": s} for s in _split(tc["arguments"], cs)])
    f.append(_ev("message_delta", {"type": "message_delta",
                                   "delta": {"stop_reason": _STOP.get(finish_of(rnd), "end_turn"), "stop_sequence": None},
                                   "usage": {"output_tokens": c}}))
    f.append(_ev("message_stop", {"type": "message_stop"}))
    return f, False


# ---- OpenAI Responses /v1/responses ----
def responses(rnd, model="test-model"):
    f = []
    seq = 0

    def ev(name, o):
        nonlocal seq
        o = dict(o, type=name, sequence_number=seq)
        seq += 1
        f.append(_ev(name, o))

    base = {"id": "resp_fake", "object": "response", "model": model, "status": "in_progress", "output": []}
    ev("response.created", {"response": base})
    ev("response.in_progress", {"response": base})
    if rnd.get("error"):
        e = rnd["error"]
        ev("response.failed", {"response": dict(base, status="failed", error={
            "code": e.get("code", e.get("type", "server_error")), "message": e.get("message", "fake error")})})
        return f, True
    cs = rnd.get("chunk_size")
    out = []
    oi = 0
    if rnd.get("reasoning"):
        item = {"id": "rs_0", "type": "reasoning", "summary": []}
        ev("response.output_item.added", {"output_index": oi, "item": item})
        ev("response.reasoning_summary_part.added", {"item_id": "rs_0", "output_index": oi, "summary_index": 0,
                                                      "part": {"type": "summary_text", "text": ""}})
        for s in _split(rnd["reasoning"], cs):
            ev("response.reasoning_summary_text.delta", {"item_id": "rs_0", "output_index": oi, "summary_index": 0, "delta": s})
        done = {"id": "rs_0", "type": "reasoning", "encrypted_content": "fake-enc",
                "summary": [{"type": "summary_text", "text": rnd["reasoning"]}]}
        ev("response.output_item.done", {"output_index": oi, "item": done})
        out.append(done)
        oi += 1
    if rnd.get("text") or not rnd.get("tool_calls"):
        t = rnd.get("text") or ""
        mid = f"msg_{oi}"
        ev("response.output_item.added", {"output_index": oi, "item": {
            "id": mid, "type": "message", "status": "in_progress", "role": "assistant", "content": []}})
        ev("response.content_part.added", {"item_id": mid, "output_index": oi, "content_index": 0,
                                           "part": {"type": "output_text", "text": "", "annotations": []}})
        for s in _split(t, cs):
            ev("response.output_text.delta", {"item_id": mid, "output_index": oi, "content_index": 0, "delta": s})
        ev("response.output_text.done", {"item_id": mid, "output_index": oi, "content_index": 0, "text": t})
        part = {"type": "output_text", "text": t, "annotations": []}
        ev("response.content_part.done", {"item_id": mid, "output_index": oi, "content_index": 0, "part": part})
        done = {"id": mid, "type": "message", "status": "completed", "role": "assistant", "content": [part]}
        ev("response.output_item.done", {"output_index": oi, "item": done})
        out.append(done)
        oi += 1
    for tc in rnd.get("tool_calls") or []:
        fid = f"fc_{oi}"
        ev("response.output_item.added", {"output_index": oi, "item": {
            "id": fid, "type": "function_call", "status": "in_progress", "call_id": tc["id"],
            "name": tc["name"], "arguments": ""}})
        for s in _split(tc["arguments"], cs):
            ev("response.function_call_arguments.delta", {"item_id": fid, "output_index": oi, "delta": s})
        ev("response.function_call_arguments.done", {"item_id": fid, "output_index": oi, "arguments": tc["arguments"]})
        done = {"id": fid, "type": "function_call", "status": "completed", "call_id": tc["id"],
                "name": tc["name"], "arguments": tc["arguments"]}
        ev("response.output_item.done", {"output_index": oi, "item": done})
        out.append(done)
        oi += 1
    u = usage_of(rnd)
    ro = dict(base, status="completed", output=out)
    if u:
        p, c, cached = (list(u) + [0, 0, 0])[:3]
        ro["usage"] = {"input_tokens": p, "output_tokens": c, "total_tokens": p + c,
                       "input_tokens_details": {"cached_tokens": cached},
                       "output_tokens_details": {"reasoning_tokens": 0}}
    fin = finish_of(rnd)
    if fin == "length":
        ev("response.incomplete", {"response": dict(ro, status="incomplete", incomplete_details={"reason": "max_output_tokens"})})
    elif fin == "content_filter":
        ev("response.incomplete", {"response": dict(ro, status="incomplete", incomplete_details={"reason": "content_filter"})})
    else:
        ev("response.completed", {"response": ro})
    return f, False


EMITTERS = {"openai": openai, "anthropic": anthropic, "responses": responses}
PATH_DIALECT = {"/v1/chat/completions": "openai", "/v1/messages": "anthropic", "/v1/responses": "responses"}


# ---- last-real-user-message extraction ----
def _texts(content):
    if isinstance(content, str):
        return [content]
    out = []
    if isinstance(content, list):
        for b in content:
            if isinstance(b, dict) and b.get("type") in ("text", "input_text") and isinstance(b.get("text"), str):
                out.append(b["text"])
    return out


def user_candidates(dialect, body):
    """Texts of the last real user message, best candidate first."""
    try:
        o = json.loads(body)
    except Exception:
        return []
    if dialect == "responses":
        items = o.get("input")
        if isinstance(items, str):
            return [items]
        for it in reversed(items or []):
            if isinstance(it, dict) and it.get("role") == "user":
                t = _texts(it.get("content"))
                if t:
                    return ["".join(t)] + list(reversed(t))
        return []
    for m in reversed(o.get("messages") or []):
        if isinstance(m, dict) and m.get("role") == "user":
            c = m.get("content")
            if dialect == "anthropic" and isinstance(c, list) and any(
                    isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
                continue  # tool results (+ ephemeral trailers) are not a user turn
            t = _texts(c)
            if dialect == "openai":
                return ["".join(t)] if isinstance(m.get("content"), str) or t else []
            if t:
                return ["".join(t)] + list(reversed(t))
    return []
