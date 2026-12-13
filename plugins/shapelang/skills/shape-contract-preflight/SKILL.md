---
name: shape-contract-preflight
description: >-
  This skill should be used before editing code to map a concrete planned
  change onto an existing Shape model, identify constraints, obligations,
  source anchors, coverage, and bindings, and optionally simulate a
  conservative temporary contract change. Do not use it for post-change
  review, whole-repository modeling, or source-to-model drift.
---

# Shape Contract Preflight

## Boundary

Orient implementation work against the current authored model before code changes begin. A temporary `change` block tests model coherence only; it does not prove that future source edits will implement the proposal.

## Shape Evidence Contract

- Treat authored Shape as typed architecture claims, not proof of source behavior.
- Treat generated AST and analyzer output as navigation leads only.
- Source-confirm implementation claims.
- Use stable `file#symbol` references for source and evidence when a symbol exists; use file-only references only when there is no stable symbol.
- Keep final forbids final.
- Preserve unresolved effects as `effects unknown`.
- Finish simulations with the current deterministic checker.

Resolve the repository's Shape command once, verify it with `--version`, and reuse it consistently. `--version` prints 0.10.0 for the pinned release and for a newer unreleased build alike, so it does not show which checks are present. This skill marks each check that v0.10.0 lacks as not in the pinned release yet. When `<SHAPE_CMD> --help` lists `decisions`, the installed `shp` has all of them; when it does not, follow the step each note gives for the pinned release.

## Decision Authority

- A recorded decision (a rule, trait, memory, or rationale) outranks the code. When they disagree, change the code or ask the decision's owner.
- An error that prints a `Decision` line, or that the closing `Errors from recorded decisions:` line names, is cleared by changing the code, by a new reevaluation that says how the change keeps the decision (guards only), or by the owner's answer; never by editing the decision. Other errors in the same output keep the fix their own text gives. One named error is fixed in the model: for `function outside its implementation` (not in the pinned release yet), declare the function under the component whose implementation holds its file, or correct its `source` path; never widen another component's `paths` to clear it.
- A reevaluation must say how the change keeps the memory's summary. If the change drops what the summary says, stop and ask the owner named in `Required:`.
- Never weaken, remove, or reword a rule, trait, memory, rationale, or guard to make a check pass. Effects, claims, and attestations describe the code: update them after the code changes, never instead of changing it.
- Not in the pinned release yet: the `Decision` line, the closing line, and the owner in `Required:`. When `<SHAPE_CMD> --help` does not list `decisions`, treat `forbidden effect`, `forbidden path`, `forbidden provides`, `forbidden hypercycle`, `guarded shape changed`, `guarded source changed`, and `rule loosening` as errors from recorded decisions. Find the decision in the `.shape` files: the memory a guard error names, or the rationale or memory that `applies_to` the rule or resource. `explain` on that memory or rationale prints its owner (`explain MergeRefactorConstraint` prints `owner: EditorTeam`) but not its summary.

Run `explain` on each rule, memory, and rationale that touches the planned change, and plan the change so the recorded decisions still hold. Not in the pinned release yet: `explain` on a rule, and the summary in `explain` output for a memory or rationale. When `<SHAPE_CMD> --help` does not list `decisions`, `explain` on a rule prints `No shape facts found` and `explain` on a memory or rationale prints no summary; read the rule, and each rationale or memory that targets it (`rationale DraftsStayPrivate : PrivacyDecision<rule no_feed_to_drafts>`), in the `.shape` files instead.

When the task needs a decision dropped, report that the owner must decide before implementation. When the task already carries the owner's request for that edit (HistoryTeam asked for revisions older than seven years to be deleted, so `Revision` loses `AppendOnly`), the answer is still `loosens_contract`, and `check --check-loosening` keeps reporting the edit by design. Name the owner and where they asked, and plan the reason the pull request must give as the repository's CI requires: by default, one line per reported edit under a `## Rule loosening` heading that names the declaration the report names last: the edited declaration, or, for a new resource on a protected resource's storage (a report not in the pinned release yet), the protected resource. For example, `- Revision: HistoryTeam asked in #140 for revisions older than seven years to be deleted for legal reasons.` Never write that line unless the owner asked, and link to where they asked. Never add an approval label; a maintainer adds it after reading the change.

## Modes

- `orientation`: identify relevant symbols, constraints, source refs, model gaps, and likely obligations. Do not create a temporary change.
- `contract-simulation`: check a temporary `change` block against a separately validated current model.

Stay in `orientation` when expressing the proposal would require inventing resources, effects, relations, or exact changed paths.

## Input Contract

Record before simulation:

```text
Known:
- exact target symbols
- intended add, modify, or remove operations
- exact source paths, when supplied
- explicitly intended effects

Assumed:
- facts inferred from task wording
- likely but unconfirmed relations or changed paths

Unknown:
- implementation effects not supported by current evidence
- architecture decisions that materially change the contract
```

Only `Known` material effects may enter `effects complete`. Keep assumptions and unknowns explicit or remain in `orientation`.

## Outcome Completeness

Trace the requested outcome end to end before simulating it. A simulation may return `proceed` only when every architecture-significant leg required to produce that outcome is represented by the baseline or the proposal.

- Model silence is not permission to omit a necessary leg.
- If an exact necessary leg is absent from the baseline, include it in the temporary proposal when its endpoints and relation kind are known.
- If a necessary leg requires invention, return `model_gap` only when no current contract already rejects the requested outcome.
- Never simulate only a safe facade when the requested outcome necessarily depends on a forbidden downstream route.

## Workflow

1. When the task names files, or you can name the files it will edit, and `<SHAPE_CMD> --help` lists `decisions`, run `decisions` on them first:

   ```bash
   <SHAPE_CMD> decisions src/editor/merge.ts tests/editor/out-of-order-autosaves.test.ts
   ```

   It lists the memories, rationales, rules, and final forbids the model records on the declarations that name each file, the rules on every component, each decision's text and owner, and whether `check --changed-files` will require a reevaluation when the file changes. Name the tests the plan edits too: editing a test that a memory lists in `enforced_by` fires the memory's guard as editing the guarded code does, and `decisions` on the test says so. For each path, including a file the change will create, its `implementations:` and `bindings:` lines name the implementation that covers the path and the files a binding requires to change with it. It is a starting list, not a complete one: keep tracing the outcome in the steps below. A path it reports as named by no function, implementation, binding or enforced_by test is model silence, not clearance.
2. Locate further candidate symbols in authored `.shape` files using task vocabulary and stable source/evidence anchors.
3. Run focused `explain` and `graph show` queries for those symbols.
4. Run `memory` and `obligations` only when guards, rationale, reevaluation, roles, approval, or freshness are relevant.
5. Inspect only source named by authored declarations, implementations, bindings, or generated navigation anchors.
6. Record candidates in an evidence ledger and close, disprove, defer, or block each one.
7. Forecast coverage and bindings only from exact planned paths. Label inferred paths as a forecast. When `decisions` is available, its `implementations:` and `bindings:` lines for each exact planned path are the forecast. When the plan moves or deletes a file, list every `source`, `evidence`, and `enforced_by` line that cites it (`enforced_by` is not in the pinned release yet): `check --check-cited-paths` fails a line left pointing at the old path.
8. Trace the complete requested outcome and identify every necessary architecture-significant leg.
9. Select `contract-simulation` only when the complete intended contract change can be expressed conservatively.
10. Read `references/change-blocks.md`, create the temporary file outside tracked source, and run `scripts/precheck.sh`.

When a proposal or recommended final update names implementation behavior, carry the stable `source` anchor and matching effect `evidence` into the declaration. Do not shorten `file#symbol` to a file-only reference when the symbol is known.

The helper must validate the strict baseline first. If it reports `baseline_invalid`, do not attribute those diagnostics to the proposal. It then checks the proposal against a copy of the baseline with `--check-loosening`, so `loosens_contract` and `proposal_invalid` come from the checker's own output. It runs without a changed-file list, so its `proceed` covers the model only, not coverage, bindings, guarded source edits, or cited paths.

Use draft simulation when explicit unknown effects remain:

```bash
SHAPE_CMD="<SHAPE_CMD>" scripts/precheck.sh --json proposal.shape
```

Use strict simulation only when the proposal contains no unknown effects:

```bash
SHAPE_CMD="<SHAPE_CMD>" scripts/precheck.sh --strict --json proposal.shape
```

Never remove a final forbid, invent a grant or effect, or add fake attestation/reevaluation content to make the simulation pass.

## Decisions

Return exactly one decision:

- `proceed`: the strict baseline is valid, the conservative proposal represents the complete requested outcome, and the applicable proposal check passes.
- `blocked_by_contract`: the proposal conflicts with a current deterministic contract. A `conflicting change` (not in the pinned release yet) between two entries of the proposal itself, such as `modify component Editor` and `modify fn Editor.mergeAutosaves`, is a mistake in the proposal, not a block: merge them into one entry and re-run (see `references/change-blocks.md`).
- `loosens_contract`: the proposal removes or narrows a recorded decision (a rule, a final forbid, a memory or rationale), or adds a declaration that slips past one: a relation of a custom kind that breaks a rule when read as `calls` or `provides`, or a resource on the storage of a protected resource, such as a `RevisionArchive` on `postgres.table("revisions")`. It passes only by changing the contract. Plan the change so the decision holds, or report that the decision's owner must decide. A custom-kind relation that stands for a dependency takes the prelude kind it stands for; re-run with it. Decision edits, custom-kind readings, and the shared-storage report are not in the pinned release yet: a `shp` whose `check --help` does not mention decision edits cannot see these edits inside a `change` block, so the helper answers `proceed` when nothing else fails. With that `shp`, read the proposal yourself and treat any entry that narrows or removes a rule, trait, memory, or rationale, drops a trait such as `AppendOnly` from `Revision`, adds a custom-kind relation that breaks a rule when read as `calls` or `provides`, or puts a new resource on a protected resource's storage as `loosens_contract`. To test a custom-kind relation, re-run the proposal with its kind set to `calls` between two components or `provides` from a component to a resource; a `forbidden path`, `forbidden provides`, or `forbidden hypercycle` means it breaks a rule.
- `proposal_invalid`: the proposal is malformed: it does not parse, it names a component, resource, or trait that does not exist, or a `modify` or `remove` entry names a target that does not exist (`error: invalid change`). Fix it and re-run; this says nothing yet about the contract. The missing-target check is not in the pinned release yet; with a pinned `shp` that lacks it, check `modify` and `remove` names by hand.
- `architecture_decision_required`: two materially different supported architectures remain.
- `model_gap`: missing model information prevents determining whether the current contract permits or represents the planned work.
- `baseline_invalid`: the current model fails before the proposal is added.
- `tooling_unavailable`: the canonical command or required files cannot be inspected.

## Output

```markdown
## Preflight Mode

orientation | contract-simulation

## Inputs

- Known: ...
- Assumed: ...
- Unknown: ...

## Relevant Shape Context

- Symbols and constraints: ...
- Relations: ...
- Recorded decisions: <each decision's text and owner, whether the plan keeps it, and which owner must decide before implementation>
- Guards and obligations: <including each reevaluation that editing the planned files will require>
- Coverage and bindings: ...

## Source To Inspect First

- ...

## Simulation

<Only for contract-simulation: proposal, resolved command, baseline result, proposal result.>

## Decision

proceed | blocked_by_contract | loosens_contract | proposal_invalid | architecture_decision_required | model_gap | baseline_invalid | tooling_unavailable
```

## References

- `references/change-blocks.md`: conservative temporary-change rules and helper behavior.
- `references/examples.md`: current-CLI task and result patterns.
