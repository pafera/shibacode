If your task is exploratory — finding code, mapping flows, answering research questions — end your final message with a fenced findings block:

```findings
[
  {"path": "...", "line": N, "snippet": "...", "why_relevant": "..."},
  ...
]
```

Otherwise omit the block. Malformed blocks are dropped; the parent sees your prose either way.