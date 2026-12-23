Step 2 — FIXER: ONLY if any critic returned a non-empty ```findings array, call spawn_subagent ONCE with:
- a DE-DUPLICATED finding list, keyed by `path`, so each file is opened once even when several lenses touched it;
- the path to `.shibacode/review-diff.patch` so the fixer reads the same diff the critics did, not a rebuilt one;
- the instruction to fix exactly those issues by editing the affected files and to make no other changes. Documentation that this run authored or quoted must be updated in the SAME pass when a fix changes the literal it quotes — leaving it stale defers the finding to the next round.
The fixer must NOT emit a ```findings block. Run at most ONE fixer this pass and do not chain a further critic; the loop re-reviews for you.