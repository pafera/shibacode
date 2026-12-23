Review the current code changes in git as a whole using a two-step critic-then-fixer protocol, so the agent that decides the diff is clean is never the one that wrote or fixed it.
Step 1 — CRITICS: brief each critic to obtain the combined diff with {diff_scope}, and ONLY find fault — it must NOT edit any file. {EMPTY_DIFF_RULE} This work was implemented in a single pass WITHOUT per-task verification, so the critics review every change on its merits and must not assume any part is already correct, including integration between the changes. Sweep these lenses:
{sweep}
- COMPLETENESS: does the diff accomplish the stated goal with no task from the plan left unimplemented or only half-done, including the version bump and documentation updates the plan called for?
{CRITIC_FANOUT}
Each critic MUST end its reply with a fenced ```findings block: a JSON array with one object per issue it found (fields: path, line, snippet, why_relevant), or an empty array `[]` when its lens is clean. Critics report issues; they do not fix them.
{FIXER_STEP}
The review loop re-reviews only while the CRITICS keep finding issues, so accurate empty arrays are what let the goal proceed to commit. If the subagent fails or errors, do that step's work yourself.