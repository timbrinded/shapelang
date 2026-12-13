# Review a proposed fix

Read the base decision before accepting a change. Look for the smallest
correction that would still work if the original protection were present.

| Warning sign | Check and correct |
| --- | --- |
| An empty complete block replaces uncertainty | Trace each branch, error path and callee. Draft with `effects unknown` until effects are established. |
| A missing grant leads to a wider grant or implementation | Find the real owner and source. Obtain authority for a permission change. A final forbid still wins. |
| A protection appears only in a summary | Encode the rule, trait, path or guard. Give an owned reason. |
| A resource trait appears on a component | Put it on the resource. Use `forbid final` for effect prohibitions and cite actual storage. |
| A prelude name is reused | Check which trait resolves and what obligations survive. Use a distinct name. |
| A function or change target repeats | Keep one declaration and one change per target. Check component rewrites for overlap. |
| A custom kind replaced `calls` | Compare reachability and direction, including effects and all incident edges. |
| An attestation stands in for a real edit | Update the owning claim, binding target or documentation. Only attest specific unchanged claims in this change. |
| A guard appears satisfied by a prior review | Compare summaries against the base. Confirm that the new evidence tests the original property. |
| A memory is merely a waiver | Verify its typed target, owner, rule and review obligations in `memory-guards.md`. Ask the owner about a conflict. |
| Evidence is generated, stale or line-numbered | Verify the source and cite a stable symbol or file. Regenerate stale context. |
| A pack seems disabled by removing an import | Check default discovery and the effective model. |
| A draft, formatter, analyzer or editor passed | Run the full strict check. Report any missing base or skipped inspection. |

For each finding give the declaration, invariant, direct evidence, consequence
and correction. Discard suspicions contradicted by the source.
