---
name: shape-review
description: >-
  This skill should be used to review a concrete code diff for real reachable
  bugs, combining complete local review with focused authored-Shape
  investigation. Do not use it for pure model drift, authored contract-diff
  risk, style preferences, or speculative architecture concerns.
---

# Shape Review

## Boundary

Review changed code first, then use authored Shape to find concrete bugs that a diff-only review may miss. Keep pure source-to-model drift out of code-bug comments.

## Shape Evidence Contract

- Treat authored Shape as typed architecture evidence, not proof of implementation behavior.
- Treat generated relations and analyzer output as investigation leads only.
- Source-confirm every Shape-derived candidate.
- Do not infer safety or defects from model silence.
- Keep checker diagnostics separate from reachable code bugs.

Resolve the repository's Shape command once, verify it with `--version`, and reuse it consistently.

## Decision Authority

- A recorded decision (a rule, trait, memory, or rationale) outranks the code. When they disagree, change the code or ask the decision's owner.
- An error that prints a `Decision` line, or that the closing `Errors from recorded decisions:` line names, is cleared by changing the code, by a new reevaluation that says how the change keeps the decision (guards only), or by the owner's answer; never by editing the decision. Other errors in the same output keep the fix their own text gives.
- A reevaluation must say how the change keeps the memory's summary. If the change drops what the summary says, stop and ask the owner named in `Required:`.
- Never weaken, remove, or reword a rule, trait, memory, rationale, or guard to make a check pass. Effects, claims, and attestations describe the code: update them after the code changes, never instead of changing it.

A changed line that breaks a recorded decision is a finding even when the model was edited to match, unless the decision's owner approved the change (a pull request records that in its `## Rule loosening` section). Compare against the base version of the decision, not the edited one. Its fix is a code change or a question to the owner, never an edit to the decision.

## Evidence Ledger

```text
Candidate:
  changed line:
  concrete trigger:
  observable incorrect outcome:
  authored fact and discovery command:
  source confirmation:
  plausible prevention mechanism:
  prevention evidence:
  status: open | verified | disproved | blocked
```

Every retained finding must include the changed line, reachable trigger, and observable incorrect result. For Shape-derived candidates, also include the exact authored fact, discovery command, and source confirmation.

## Root-Cause Grouping

Group findings by the smallest code correction that resolves them.

- If multiple symptoms arise from the same changed behavior and are fixed by the same correction, emit one comment.
- Emit a second comment only when it has a distinct root cause and needs a distinct fix.
- Group by the correcting change, not by the number of downstream manifestations.

## Workflow

1. Read every changed hunk and its immediate implementation context. Record plausible correctness, security, data, lifecycle, concurrency, and API-contract defects.
2. Do not suppress local bugs because Shape has no relevant claim.
3. Run `<SHAPE_CMD> check --changed-files <list>` when an exact changed-file list exists; otherwise run static `check`.
4. Classify checker diagnostics as `introduced`, `pre-existing`, or `unclassified` only when evidence supports that classification. Do not convert diagnostics directly into code comments.
5. When `<SHAPE_CMD> --help` lists `decisions`, run `<SHAPE_CMD> decisions --changed-files <list>`, or `decisions` on the changed paths, to list the memories, rationales, rules, and final forbids the model records for each changed file, with each decision's text and owner. The list is a starting point, not a complete one. Check each changed hunk against those decisions. A file reported as unanchored is model silence, not clearance. Then run focused `explain` for architecture-significant changed symbols.
6. Run `graph show SYMBOL` without a kind filter first. Filter only when incidence is noisy or a specific rule requires one kind.
7. Run `memory` and `obligations` only for guarded targets, permissions, ownership, atomicity, or final forbids.
8. Run `analyze` only as a source-investigation lead.
9. Expand by default only to direct authored relations, direct callers/callees, or one explicit coordinated path. Traverse wider only when an authored rule or concrete evidence requires it.
10. Test candidates against declared input contracts, source-confirmed callers, and plausible protections; retain only reachable failures.
11. Group surviving candidates by root cause and smallest correction.
12. Drop handled, unreachable, stale-model, duplicate, stylistic, or speculative candidates.

Run graph statistics only when the model is unfamiliar, the relationship spans several subsystems, graph size affects the investigation, or a global rule/hypercycle matters.

## Output

Return code bugs and model maintenance warnings separately:

```json
{
  "comments": [
    {
      "path": "relative/file.ext",
      "line": 42,
      "body": "Concrete defect, trigger, and outcome."
    }
  ],
  "shape_model_warnings": [
    {
      "shape_source": "shape/foo.shape",
      "symbol": "Foo.bar",
      "reason": "Source-confirmed explanation of why the authored claim is stale."
    }
  ]
}
```

Return only the JSON object, without the evidence ledger or surrounding prose.

Use one root cause per comment. In every Shape-derived comment, name the authored symbol and the focused command that exposed it, such as `DocumentParser.parseDocument` via `shp explain DocumentParser.parseDocument`. An independently verified local bug may remain a code-only finding without Shape attribution.

When no result survives verification, return exactly:

```json
{"comments":[],"shape_model_warnings":[]}
```
