---
name: shape-contract-preflight
description: >-
  This skill should be used before editing code to map a concrete planned
  change onto an existing Shape model, identify constraints, obligations,
  source anchors, coverage, and bindings, and optionally simulate a
  conservative temporary contract change. Do not use it for post-change
  review, whole-repository modeling, or source-to-model drift.
---

# Shape contract preflight

Plan the entire requested behaviour before touching implementation. Stay in
`orientation` when important facts are missing. Use `contract-simulation`
only for a temporary model change you can describe honestly. A simulation
checks the proposed claims. It cannot establish future runtime behaviour.

## Establish the baseline

1. Read repository instructions. Resolve the canonical command once, or use
   `shp`. Check `--version` and `check --help`. If a required check is
   unavailable, say which result cannot be established.
2. Run `shp decisions` on planned files, including new files and enforcing
   tests. Inspect the owning authored declarations. Read `shp explain` for
   affected symbols, rules, rationales and memories. Use `shp graph show SYMBOL`
   for all incident relations. Use `shp memory` and `shp obligations` for
   guards, approvals and review dates.
3. Identify source from declarations, implementations, bindings or generated
   anchors. Check the relevant source. Treat generated AST and analyzer hints
   as navigation. Cite `file#symbol` when stable, otherwise the file. Never
   cite line ranges in Shape.
4. Separate **known** targets, operations, paths and effects from **assumptions**
   and **unknowns**. Forecast coverage, bindings, guarded sources and
   `enforced_by` reviews from exact paths. Label inferred paths explicitly.
   A file without a decision link still needs investigation.

**A recorded decision outranks code.** Plan a code change or ask the owner
when a rule, trait, memory or rationale conflicts with the request. Never
weaken, remove or reword a decision or guard to get a pass. Never bridge a
grant gap by expanding another component's paths. A real reevaluation must
explain how the change preserves the summary. It cannot waive a final forbid.

## Outcome completeness

Trace the result from the initiating component to the final resource,
including indirect calls, returned content, providers, side effects and
coordination. For each required step record the baseline fact, proposed
change or missing evidence. Include any missing step whose endpoints and
kind are known. A supplied proposal can omit the decisive downstream step.

A missing fact cannot override a known prohibition. If the contract already
rejects the necessary outcome, report that conflict. Otherwise leave
unresolved evidence open. Never invent grants, effects, infrastructure,
attestations or review evidence. A helper pass for only part of the outcome
does not justify `proceed`.

## Simulate only when supported

Read `references/change-blocks.md`. Keep the proposal outside tracked source.
Run `scripts/precheck.sh` from the project root using the bundled script's
actual path. Set `SHAPE_CMD` to the verified wrapper. The helper checks the
current baseline strictly, then compares the proposal with a copy of it.
Use `--json` for draft unknowns and `--strict --json` when all material
effects are established. Fix mistakes in your own proposal and rerun.
Keep baseline and proposal diagnostics separate.

The helper does not inspect changed code. Forecast source checks, bindings,
coverage and current reviews separately. After implementation the full
change requires `shp check --since REF` or the repository's equivalent.

## Return one decision

| Decision | When to use it |
| --- | --- |
| `tooling_unavailable` | The required command or files cannot be inspected. |
| `baseline_invalid` | The strict current model already fails. |
| `proposal_invalid` | The proposal is malformed or names missing targets. |
| `loosens_contract` | The proposal removes, narrows or bypasses a decision, even if authorized. |
| `blocked_by_contract` | A necessary step conflicts with the current contract or has an unmet guard. |
| `architecture_decision_required` | Two materially different supported designs remain. |
| `model_gap` | Missing model facts prevent a verdict and no known prohibition settles it. |
| `proceed` | The baseline is valid, the whole outcome is represented and the applicable proposal check passes. State any draft limits. |

Name the owner and the decision they must resolve. For an authorized loosening
cite where the owner requested it and identify the repository's required
reason. Never invent approval, write a reason on the owner's behalf or add
an approval label.

Report **Preflight mode**, **Inputs** (known, assumed, unknown), **Relevant
Shape context** (decisions with owners, relations, guards, coverage and
bindings), **Source to inspect first**, **Simulation** when run (proposal,
command and both results), and **Decision**. Give the helper result separately
when it differs from the complete assessment. See `references/examples.md`.
