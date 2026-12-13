# Author or review a claim

Start with one behaviour that would matter in review. Identify who owns the
decision and who implements it. Trace the caller, callee and affected resource
before editing. Use the project's naming and split modules along existing
ownership boundaries.

1. Inspect `shp decisions src/history/log.ts` and the current authored model.
   Read `shp explain Revision`, the implementation and the tests. If the code
   contradicts a recorded decision, fix it or ask the owner.
2. Describe the resource and its actual storage. A trait containing
   `forbid final` belongs on the resource. Give a stricter trait a new name.
   Add an owned rationale or memory for the rule or protected resource so
   a future diagnostic can quote it.
3. Declare each function once under the component whose implementation
   covers its source. List all material effects with evidence. Ownership
   and grants are separate. Check permissions independently of what the
   function currently does. If uncertain, draft `effects unknown` and
   record which call needs inspection. Empty `effects complete {}` is a claim
   that no material effect occurs.
4. Write structural dependencies as top-level relations with their actual
   direction and kind. Prefer `calls`, `callbacks`, `provides` or
   `coordinated_call` to a custom label. Specify traversal kinds and test
   a prohibited route and a permitted neighbour. Paths over `provides` can
   finish through a declared effect on the target.
5. Edit the owning model directly. In a `change` block use `modify fn` for an
   existing function and restate its source. Give a target one change
   entry across all files. Check component replacements for overlapping
   function edits. Keep decisions, changes, attestations and reevaluations
   outside `shape/generated/ast/` regardless of module name.
6. Run the strict check in `cli-workflows.md`. Resolve coverage and bindings
   separately. Inspect fresh guard obligations and the decision changes.
   Only claims reviewed against source can be promoted from generated drafts.

## When the model still holds

A copy-only edit to a reporting function may justify this entry in an
authored file changed in this review.

```shape
attest no_shape_change {
  source ts("src/audit/reporting.ts")
  reason "Only the printed heading changed. The query and returned fields are identical."
}
```

Use the exact governed path. Renaming an old attestation or moving it cannot
make it current. A docs binding may require its own allowed attestation.
An attestation cannot excuse a new effect, call or missed guard.

## Domain packs

Default discovery loads every module under `shape/`, including vendored
policy. An import changes name visibility. A pack rule can apply without
an import. Pin a reviewed revision, examine changed names, final forbids and
rules, and check the whole model. Prefer opt-in traits where consumers choose
a policy. Avoid fetching a floating pack in CI.
