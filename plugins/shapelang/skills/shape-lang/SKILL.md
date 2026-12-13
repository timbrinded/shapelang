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

# Shape language

Use the repository's wrapper wherever this skill says `shp`. Read its instructions,
then run `shp --version`, `shp --help` and `shp check --help`. These are Shape v0.11.0 commands.
If the installed CLI lacks a check, name the gap, use the supported checks and
inspect the uncovered changes directly. Never report the full check as passed.

## Choose the task

| Mode | Read | Deliver |
| --- | --- | --- |
| `author` | `references/make-shape-protocol.md` | Updated claims, source evidence, open questions and checks |
| `review` | `references/antipatterns.md` | Declaration, violated invariant, evidence and smallest correction |
| `debug` | `references/cli-workflows.md` | Cause, decision or claim at fault, fix and verification |
| `teach` | `references/teaching-guide.md` | Short explanation and a checked example |
| `operate` | `references/cli-workflows.md` | Command, exit meaning and limits |
| `drift-review` | `references/drift-review.md` | Verified differences between changed code and authored claims in the specified JSON |

For guards, policy or freshness read `references/memory-guards.md`. For syntax
patterns see `references/examples.md`. Keep this task incremental. A whole-repo
index, a speculative proposal, contract weakening and code bugs have separate scopes.

## Establish what must hold

1. Before editing or reviewing, run `shp decisions` on the affected paths or
   `shp decisions --changed-files changed.txt`. Read the relevant authored files,
   including vendored modules. A missing link leaves a question open.
2. Use `shp explain Component.fn` and `shp graph show Component` for context.
   Check `shp memory` and `shp obligations` for guards. Use `shp graph stats [files...]` to
   size a broader investigation and `shp graph all [files...]` only for unresolved routes.
3. Verify behaviour in source. Authored Shape records claims. Generated AST,
   `shp analyze` and inferred edges are leads. A checker pass establishes
   consistency within the checked scope. Track the path, evidence and status
   of each discrepancy. Report any that remain open.

**A recorded decision outranks the code.** For a conflict with a rule, trait,
memory or rationale, change the code or ask its owner. Read the `Decision`
and `Required` lines. Never weaken, remove or reword a decision or guard
to make a check pass. A grant, attestation or reevaluation cannot waive a
final forbid. For a misplaced function, correct its source or move the claim
to the component that implements it. Do not stretch an implementation glob
to borrow another component's grants.

A guard needs a fresh reevaluation saying **how** the change preserves the
summary, with real evidence and reviewer. If it breaks the decision, ask
the owner. For an explicitly requested decision change, keep the diagnostic,
link the owner's reason where the repository requires it and never invent approval.

## Change and verify

- Edit the owning authored model. Cite `file#symbol` or a stable file, never
  line numbers. Include source and effect evidence. Keep uncertain effects
  `unknown`. Use `shp check --allow-unknown-effects` only while drafting.
- Model the actual dependency, effect, storage or permission. For a governed
  file with unchanged claims, write one narrow, current attestation. Never
  edit generated files by hand. Regenerate and check them as the repo requires.
- Format edited files with `shp fmt` and run `shp fmt --check`. Finish with a
  **strict** check. Prefer the repository's gate. For a whole Git change run
  `shp check --since REF` from the root using the actual target ref.
  For a supplied list use the matching base and explicit flags in
  `references/cli-workflows.md`. If only a model is available run `shp check`
  and state what remains unchecked.
- Give the exact commands, scope, outcomes, warnings and unresolved evidence.
  Coverage alone omits bindings. Advisory or draft success cannot close the task.
