---
name: shape-lang
description: >-
  This skill should be used for incremental Shape language work: authoring or
  repairing `.shape` files, explaining syntax or diagnostics, formatting,
  validation, teaching, source-to-model drift review, and CLI/editor operation.
  Do not use it for whole-repository modeling (`shape-index`),
  pre-implementation planning (`shape-contract-preflight`), authored
  contract-diff risk (`shape-contract-guard`), or code-change bug review
  (`shape-review`).
---

# Shape Lang

## Shape Evidence Contract

- Treat authored Shape as typed, reviewable architecture claims, not prose and not proof of source correctness.
- Treat checker output as deterministic evidence about the loaded model.
- Treat generated AST and analyzer output as investigation leads, never final claims.
- Source-confirm claims about implementation behavior.
- Keep final forbids final.
- Preserve unresolved effects as `effects unknown`; never manufacture completeness.
- Prefer `file#symbol` references, then file-only references. Never author line numbers or ranges.

## Decision Authority

- A recorded decision (a rule, trait, memory, or rationale) outranks the code. When they disagree, change the code or ask the decision's owner.
- An error that prints a `Decision` line, or that the closing `Errors from recorded decisions:` line names, is cleared by changing the code, by a new reevaluation that says how the change keeps the decision (guards only), or by the owner's answer; never by editing the decision. Other errors in the same output keep the fix their own text gives.
- One error the closing line names is fixed in the model: for `function outside its implementation`, declare the function under the component whose implementation `paths` hold its `source`, or correct the `source` path. Never widen another component's `paths` to clear it. If the moved function then needs a grant its new component lacks, such as a `Feed` function that reads `PrivateDraft`, ask the owner.
- A reevaluation must say how the change keeps the memory's summary. If the change drops what the summary says, stop and ask the owner named in `Required:`.
- Not in the pinned release yet: the `Decision` line, the closing line, the owner in `Required:`, and `function outside its implementation`. With a shp that prints none of them, treat `forbidden effect`, `forbidden path`, `forbidden hypercycle`, `forbidden provides`, `guarded shape changed`, `guarded source changed`, and `rule loosening` as errors from recorded decisions. `memory` lists each memory and rationale with its target and owner; read the summary in the `.shape` file.
- Never weaken, remove, or reword a rule, trait, memory, rationale, or guard to make a check pass. The `storage` of a resource with a final forbid belongs to that decision: change it only when the table really moved, and say so in the pull request. Effects, claims, and attestations describe the code: update them after the code changes, never instead of changing it.
- When the owner asked for a decision edit, make it and expect `check --check-loosening` to keep reporting it. Record the owner's reason as the repository's CI requires; the policy the Shape CI guide shows is one line per reported edit, under a `## Rule loosening` heading in the pull request body, naming the declaration and the reason. Never write that reason, or add an approval label, unless the owner asked, and link to where they asked.

## Resolve The Command

1. Read repository instructions for the canonical Shape command.
2. Otherwise use `shp`.
3. Run `<SHAPE_CMD> --version`, `<SHAPE_CMD> --help`, and `<SHAPE_CMD> check --help` once.
4. Run other command-specific `--help` only when the installed command rejects or contradicts documented syntax.
5. Reuse `<SHAPE_CMD>` consistently.

Use only the Shape v0.10.0 commands documented by this skill and the installed
CLI help. A feature this skill marks "not in the pinned release yet" is newer:
use it only once the installed help lists it, and otherwise follow the by-hand
step its note gives. A build from source also prints 0.10.0 for `--version`,
so read the help instead: when `--help` lists `decisions` and `check --help`
lists `--check-source-effects`, the marked checks are present.

## Select A Mode

| Mode | Use | Required result |
| --- | --- | --- |
| `author` | Create or edit an incremental authored claim. | Edited declarations, evidence used, unresolved uncertainty, and exact validation results. |
| `review` | Inspect authored Shape for semantic mistakes. | Exact declaration, violated invariant, evidence, and smallest valid correction. |
| `debug` | Explain and repair a diagnostic. | Diagnostic, whether it comes from a recorded decision (it has a `Decision` line or the closing decision line, or, with an older shp, a title Decision Authority lists) or from a description that no longer matches the code, semantic cause, minimal fix, and verification. A decision diagnostic is fixed in the code or taken to its owner, except as Decision Authority notes. |
| `teach` | Explain a Shape concept. | Concise explanation plus a parseable, checked example. |
| `operate` | Choose a CLI or editor workflow. | Exact command, output/exit semantics, and relevant caveat. |
| `drift-review` | Compare changed source behavior with the current authored model. | Verified faithfulness findings or a clean result; do not report code bugs. |

Load only the supporting reference needed for the selected mode:

- `author` or authored-model `review`: `references/make-shape-protocol.md`
- `debug` or `operate`: `references/cli-workflows.md`
- `teach`: `references/teaching-guide.md`
- `drift-review`: `references/drift-review.md`
- Memory Guards, rationales, reevaluations, policy, or freshness: `references/memory-guards.md`
- Canonical snippets: `references/examples.md`
- Antipattern review or generated-draft cleanup: `references/antipatterns.md`

## Work From Evidence

Maintain a compact ledger for investigative work:

```text
Candidate:
  trigger:
  affected symbol/path:
  evidence class: deterministic | authored | source-confirmed | candidate-only
  evidence:
  unresolved question:
  status: open | verified | disproved | blocked
```

Close every candidate, explicitly defer it, or state why evidence could not be obtained.

Use tools by need:

- First, when a task edits or reviews files and `<SHAPE_CMD> --help` lists `decisions`: run `decisions` on those files (or `decisions --changed-files changed.txt`) to see what the model records for them. It prints each memory, rationale, rule, and final forbid on the declarations that name the files, and the rules on every component, with each decision's text and owner and whether `check --changed-files` will require a reevaluation. It is a starting list, not a complete one. A path it reports as named by no function, implementation, binding or enforced_by test is model silence, not clearance.
- Always: inspect the relevant authored model and run the applicable final deterministic check.
- Triggered: use `memory` and `obligations` for guarded design context; `graph show` for relevant relations; `analyze` for uncertain effects or targets.
- Escalation only: use `graph all` when focused incidence cannot resolve a global route or rule; use `graph stats` when model size or relation-heavy work matters.

## Authoring Invariants

- Use `effects complete` only when every material effect is represented.
- Include `source` for functions and `evidence` for material effects when available.
- Represent structural dependencies as top-level relations. Prefer `calls`, `callbacks`, `provides`, and `coordinated_call`. A `forbid path ... over provides` rule also follows declared effects: a `Recommender` function whose `effects complete` lists `Read<PrivateDraft>` completes `Feed -> PrivateDraft` without a `provides` relation (not in the pinned release yet).
- Write every protection as `forbid final`; a plain `forbid` protects nothing. Put a trait with final forbids on the resource it protects (`resource Revision : AppendOnly`), never on a component or function, where it constrains nothing.
- Give each resource a final forbid protects a `storage` value naming its real table, such as `storage postgres.table("revisions")` on `Revision`. `check --check-source-effects` (not in the pinned release yet) matches deletes in changed code by that value, and otherwise only by a table named exactly like the resource, ignoring case, so without it `db.deleteFrom("revisions")` passes.
- Give a rule, and a resource with a final forbid, a `rationale` or `memory` with an owner and a summary written for whoever meets its error (`references/memory-guards.md`, Rule and Resource Reasons).
- Give a stricter trait its own name. In the pinned release, a project trait named after a prelude trait such as `AppendOnly` replaces it, so a final forbid it leaves out stops applying.
- Declare each function once, under the component whose implementation `paths` hold its `source`.
- In `change` blocks, use `modify fn` for an existing function, and give each target one entry across all change blocks; a `modify component` or `remove component` entry counts as an entry for each of the component's functions. In the pinned release, `add fn` replaces a guarded function without firing its guard, and the last entry applied wins.
- Write rules, memories, rationales, reevaluations, `change` blocks, and attestations only in authored files. Every file under `shape/generated/ast/` counts as generated whatever its `module` line (not in the pinned release yet; there, only when its module is also `shape.generated.ast` or a child), and reviewers and the CI review jobs skip that directory.
- Not in the pinned release yet: the errors that report a break of these invariants (`invalid trait` and `invalid rule` for a plain forbid, `invalid trait application`, `weakened prelude trait`, `duplicate fn`, `function outside its implementation`, `invalid change`, `conflicting change`, `invalid generated declaration`). The pinned release reports none of these breaks, so check each invariant by hand.
- Treat vendored `.shape` modules under the discovered Shape root as active policy. Imports affect name visibility, not policy activation.
- Update the authored model for governed source changes, or add a narrow current attestation only when the architecture contract truly did not change. Write each attestation for the current change; never copy an old one.
- Satisfy a real guard obligation with a valid reevaluation only when the change keeps the guarded decision, and say how in its summary; never add one merely to silence a diagnostic.
- Promote generated anchors, analyzer hints, or generated relations only after source review.

## Complete The Task

For authored edits:

```bash
<SHAPE_CMD> fmt <edited-shape-files>
<SHAPE_CMD> fmt --check
```

When an exact changed-file list exists, use the combined semantic, coverage, and binding gate:

```bash
<SHAPE_CMD> check --changed-files changed.txt
```

When you know the commit the changed-file list was diffed against, finish with the pull-request gate instead, and delete the attestations it reports as stale. With the base, only attestations written for this change count, and a guard the change fires needs a reevaluation written for it; `--check-cited-paths` reports cited files that do not exist; `--check-loosening` reports edits to recorded decisions:

```bash
<SHAPE_CMD> check --changed-files changed.txt --base-ref <base> --check-cited-paths --check-loosening
<SHAPE_CMD> attest prune --base-ref <base>
```

Pruning only removes attestations already present in the base; it never removes one written for this change.

Add `--check-source-effects` to that check once `<SHAPE_CMD> check --help` lists it. It is not in the pinned release yet, and the pinned release rejects the unknown flag with exit 2 and checks nothing. Until then, read each delete, truncate, or drop in the changed code yourself, for example a new `db.deleteFrom("revisions")` while `Revision` is `AppendOnly`. In the pinned release `--check-loosening` reports only rule loosening, so also read the `.shape` diff for removed or rewritten rules, traits, memories, and rationales.

A `rule loosening`, `decision edit`, or `forbidden effect in source` error comes from a recorded decision: clear it as Decision Authority says, never by editing the model to match.

Without a changed-file list, finish with:

```bash
<SHAPE_CMD> check
```

Use `coverage --changed-files` only to isolate coverage diagnostics; it does not enforce bindings. Use `--allow-unknown-effects` only during draft authoring and never as the final gate.

Use `--as-of YYYY-MM-DD` for reproducible freshness checks. Use `--strict-freshness` only when current UTC time is intentionally part of an interactive check.

When generated AST is committed, run the repository's generation and freshness commands. Change the generator and regenerate; never hand-edit generated Shape.
