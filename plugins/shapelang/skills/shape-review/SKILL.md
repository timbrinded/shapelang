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
- An error that prints a `Decision` line, or that the closing `Errors from recorded decisions:` line names, is cleared by changing the code, by a new reevaluation that says how the change keeps the decision (guards only), or by the owner's answer; never by editing the decision. Other errors in the same output keep the fix their own text gives. The exception is `function outside its implementation`: it is cleared by declaring the function under the component whose implementation holds its file, or by correcting its `source` path. Widening another component's `paths` to clear it loosens a decision, and `--check-loosening` reports it as `rule loosening`.
- A reevaluation must say how the change keeps the memory's summary. If the change drops what the summary says, stop and ask the owner named in `Required:`.
- Never weaken, remove, or reword a rule, trait, memory, rationale, or guard to make a check pass. Effects, claims, and attestations describe the code: update them after the code changes, never instead of changing it.

Not in the pinned release yet: the `Decision` line, the closing line, the owner in `Required:`, and `function outside its implementation`. When the installed `shp` prints no `Decision` line, treat `forbidden effect`, `forbidden path`, `forbidden provides`, `forbidden hypercycle`, `guarded shape changed`, `guarded source changed`, and `rule loosening` as errors from recorded decisions. To find the memory or rationale that applies to what the error names, run `memory`: it lists each one under its target, rules included, with its owner. `explain` on a function or resource also lists them under `satisfied by`. Read the summary in the `.shape` file.

A changed line that breaks a recorded decision is a finding even when the model was edited to match, unless the decision's owner approved the change (a pull request records that in its `## Rule loosening` section). Compare against the base version of the decision, not the edited one. Its fix is a code change or a question to the owner, never an edit to the decision.

A test that a memory or rationale lists in `enforced_by` holds that decision in place. A change that stops the test checking what the decision says is a finding even though nothing fails at runtime: its trigger is a later change that breaks the decision, and its outcome is that no test fails. For example, dropping the out-of-order case from `tests/editor/out-of-order-autosaves.test.ts`, which `MergeRefactorConstraint` lists, lets the sort in `Editor.mergeAutosaves` be removed with no test failing. `enforced_by` is not in the pinned release yet.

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
3. When the diff has a known base, run `<SHAPE_CMD> check --changed-files <list> --base-ref <base> --check-cited-paths --check-loosening`, and add `--check-source-effects` once `<SHAPE_CMD> check --help` lists it (it is not in the pinned release yet). Without a base, run `<SHAPE_CMD> check --changed-files <list>` when an exact changed-file list exists, otherwise static `check`; these do not compare decisions with the base, so read each removed or rewritten decision in the `.shape` hunks yourself. When `--check-source-effects` did not run, read each hard delete, truncate, or table drop in the changed code: find the resource whose `storage` named that table before the change, and check its final forbids with `explain <resource>`, which lists them under `final forbidden effects`.

   Each `decision edit`, `rule loosening`, or `forbidden effect in source` error names a decision the change removes, narrows, or breaks: find the changed code that breaks it or relies on the edit, and judge that code by Decision Authority. `decision edit` and `forbidden effect in source` are not in the pinned release yet; there `--check-loosening` reports only `rule loosening`, an edit that hides an error, so read removed and rewritten decisions in the `.shape` diff by hand. The source scan is lexical: it skips test code and migration rollbacks and misses a table name held in a variable, so a clean result does not clear code that touches a protected resource.
4. Classify checker diagnostics as `introduced`, `pre-existing`, or `unclassified` only when evidence supports that classification. Do not convert diagnostics directly into code comments.
5. When `<SHAPE_CMD> --help` lists `decisions`, run `<SHAPE_CMD> decisions --changed-files <list>`, or `decisions` on the changed paths, to list the memories, rationales, rules, and final forbids the model records for each changed file, with each decision's text and owner. The list is a starting point, not a complete one. It reads the head model only, so it leaves out a decision the change deleted and shows a rewritten one in its new wording: read the base text in the `.shape` diff or with `git show <base>:<file>`. Check each changed hunk against those decisions. A path it reports with "no function, implementation, binding or enforced_by test in the model names this path" is model silence, not clearance. Then run focused `explain` for architecture-significant changed symbols.
6. Run `graph show SYMBOL` without a kind filter first. Filter only when incidence is noisy or a specific rule requires one kind.
7. Run `memory` and `obligations` only for guarded targets, permissions, ownership, atomicity, or final forbids.
8. Run `analyze` only as a source-investigation lead.
9. Expand by default only to direct authored relations, direct callers/callees, or one explicit coordinated path. Traverse wider only when an authored rule or concrete evidence requires it.
10. Test candidates against declared input contracts, source-confirmed callers, and plausible protections; retain only reachable failures and weakened enforcing tests (see Decision Authority).
11. Group surviving candidates by root cause and smallest correction.
12. Drop handled, unreachable, stale-model, duplicate, stylistic, or speculative candidates. A stale model is a description the code no longer matches: an effect, relation, `source` or `evidence` ref, or attestation. Report it under `shape_model_warnings`. Changed code that breaks a rule, trait, memory, or rationale is a comment under Decision Authority, never a stale model.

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
      "reason": "Source-confirmed explanation of why the authored description is stale."
    }
  ]
}
```

Return only the JSON object, without the evidence ledger or surrounding prose.

Use one root cause per comment. In every Shape-derived comment, name the authored symbol and the focused command that exposed it, such as `DocumentParser.parseDocument` via `shp explain DocumentParser.parseDocument`. An independently verified local bug may remain a code-only finding without Shape attribution.

A comment on code that breaks a recorded decision also quotes the base summary and names the owner of the memory or rationale behind the decision, and gives a code change or a question to that owner as the fix. When no memory or rationale records the decision, quote the base rule or trait instead and name no owner. For example: `purgeOldRevisions` now hard-deletes rows from `revisions`, which breaks rationale `RevisionsAreRecoverable` (owner HistoryTeam, via `shp explain Revision`): "Writers must always be able to recover an earlier revision, so revisions are hidden with a tombstone and never deleted." Append a tombstone instead, or ask HistoryTeam. `shape_model_warnings` holds stale descriptions only.

When no result survives verification, return exactly:

```json
{"comments":[],"shape_model_warnings":[]}
```
