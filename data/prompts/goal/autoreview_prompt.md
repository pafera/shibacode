Review the current code changes in git on this branch against its parent branch `{parent}`, using a two-step critic-then-fixer protocol, so the agent that decides the diff is clean is never the one that wrote or fixed it.
Step 1 — CRITICS: brief each critic to obtain the diff with {diff_scope}, and ONLY find fault — it must NOT edit any file. Begin every critic's brief with this exact first line, which routes it to the read-only critic's own model: `{REVIEW_CRITIC_TAG}`. {EMPTY_DIFF_RULE} Nothing in this branch has been checked yet, so the critics review every change on its merits and must not assume any part is already correct. Sweep these lenses:
{sweep}
- COMPLETENESS: is the branch finished — nothing half-done, no dead code or debug leftover, and no documentation or version bump the change itself calls for left out?
{fanout_block}
Each critic MUST end its reply with a fenced ```findings block: a JSON array with one object per issue it found (fields: path, line, snippet, why_relevant), or an empty array `[]` when its lens is clean. Critics report issues; they do not fix them.
{AUTOREVIEW_FIXER_STEP}
Another review pass runs only if this one actually changed files, so a pass that finds nothing — or finds issues and fixes none of them — ends the review. If a subagent fails or errors, do that step's work yourself.
The fixes are committed on this run's own branch in a separate worktree, and are NOT merged anywhere: the user inspects the branch and confirms the merge themselves. Do not merge it, and do not edit the main checkout.