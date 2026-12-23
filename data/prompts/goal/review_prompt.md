Review the current code changes in git as a whole using a two-step critic-then-fixer protocol, so the agent that decides the diff is clean is never the one that wrote or fixed it.
Step 1 — CRITICS: brief each critic to obtain the combined diff with {diff_scope}, and ONLY find fault — it must NOT edit any file. {EMPTY_DIFF_RULE} Each task was already verified on its own during implementation, so the critics focus on integration problems that only the combined diff reveals. Sweep these lenses:
{sweep}
{CRITIC_FANOUT}
Each critic MUST end its reply with a fenced ```findings block: a JSON array with one object per issue it found (fields: path, line, snippet, why_relevant), or an empty array `[]` when its lens is clean. Critics report issues; they do not fix them.
{FIXER_STEP}
The review loop re-reviews only while the CRITICS keep finding issues, so accurate empty arrays are what let the goal proceed to commit. If the subagent fails or errors, do that step's work yourself.
To see where the acceptance gate stands at any point, call check with `acceptance_plan` set to the plan path (the rehearsal runs its two halves as separate builds, each capped by the gate's own fixed budget, which `timeout_seconds` does not extend). Do not extract the ```sh block by hand.