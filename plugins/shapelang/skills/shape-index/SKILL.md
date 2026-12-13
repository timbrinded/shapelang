---
name: shape-index
description: >-
  This skill should be used only when explicitly asked to create or refresh a
  whole-repository authored Shape model from a fixed repository baseline.
  Survey architecture-significant subsystems, treat generated AST as read-only
  navigation, verify claims in source, and author validated model batches. Do
  not use it for incremental edits, pending-change review, or preflight planning.
---

# Shape index

Use only on an explicit request to build or refresh a whole repository's
authored model. Keep indexing independent of pending changes.

## Fix the starting point

1. Require a user-specified commit or a clean default-branch commit.
   Use a separate clean checkout for active work. Record the baseline SHA.
   A pending review diff is unsuitable as a baseline.
2. Read project instructions and verify the canonical Shape command with
   `shp --version` and `shp check --help`. Check any existing model first.
3. Locate the generated AST manifest and run an existing read-only freshness
   check if available. Record missing or stale context. Use anchors and
   analyzer output for navigation only. Never edit generated Shape or
   regenerate it during authored indexing without an explicit request.
4. Survey subsystems, entry points, authored modules and required review
   documents. Mark each area `modeled`, `deferred` or `not architecture-significant`
   with a reason. Read `references/current-cli-authoring.md` before writing.

## Author in small batches

Begin with one well-supported workflow. Trace it through source and tests.
Reconcile what the documentation requires with what actually runs. A recorded
decision outranks code. Keep every existing rule, trait, memory, rationale,
guard, binding and coverage obligation. Never weaken, remove or reword one to
make a check pass. When code conflicts, record the exact gap and ask the owner
whether to change the code. A reevaluation must explain how the change keeps
the decision. Never invent authority, reviews or evidence.

- Model resources, storage, ownership, permitted grants and every verified
  material effect. Cite stable `file#symbol` anchors, or file-only references
  if no stable symbol exists. Keep unresolved effects `unknown`.
- Describe direct calls and providers. Add `coordinated_call` where the order
  of participants matters to completion. Use typed rules for real boundaries.
  There is no rule quota. Use typed review context for important behaviour
  that Shape cannot enforce. Include the reason and owner when known.
- Connect source to implementations and `on_change require shape_update`.
  Model mandatory document reviews with bindings and cite enforcing tests
  with `enforced_by`. Record omissions and unresolved ownership.
- Format edited files and run `shp check --check-cited-paths` after each batch.
  Use `--allow-unknown-effects` only for draft work. Review the authored diff,
  update coverage decisions and continue. Consult grammar or checker internals
  only for a concrete unresolved question. Keep temporary probes isolated.

## Completion

Run `shp fmt --check` and `shp check --since BASELINE_SHA` or the repository's
equivalent full strict check. Resolve misplaced functions at the actual
owner. Do not expand paths to borrow grants. Restore any unapproved decision
edit and report its cause. A passing check alone cannot establish coverage.

Return exactly one state.

- `complete` when each significant area has a coverage decision, source
  and docs agree with the model, no material gap remains, and strict checks pass.
- `incomplete_with_explicit_gaps` when useful batches exist but evidence,
  decisions, model coverage or strict checks remain open.
- `blocked` when the baseline, tools or evidence prevent reliable indexing.

Report the SHA, generated context availability and freshness, whether it
remained unchanged, covered workflows, explicit gaps and exact check results.
