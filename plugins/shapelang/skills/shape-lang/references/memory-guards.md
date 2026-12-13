# Decisions and review obligations

Use `shp decisions` on the changed paths, `shp explain` on the protected
target, then `shp memory` and `shp obligations`. Read the owner and summary
in the authored model. Keep the type target and `applies_to` identical.

| Trait | Target | Required context |
| --- | --- | --- |
| `PreserveInline` | function | `InlineRationale` from a rationale |
| `RequiresDescription` | function | nonempty description and `DescriptionRationale` |
| `ProtectedCheckOrder` | function | `CheckOrderRationale` from either |
| `RefactorSensitive` | function, component, resource | `RefactorConstraint` from a memory |
| `NonIdiomatic` | function, component, resource | `DesignRationale` from either |
| `TestOnly` | function, component | `TestOnlyPurpose` from a rationale |

A project trait can require `require_context LocalRationale<T> satisfied_by rationale or memory`.
Use the declared type parameter. Its `Fn`, `Component` or `Resource` bound
selects the target. An unbound parameter defaults to a function. Use a new
trait name so a local declaration cannot shadow a built-in obligation.

## Keep the reason with the decision

```shape
memory MergeOrder : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "Sort by timestamp before merging. Offline clients send older edits last."
  who { owner EditorTeam }
  guards { on_change require ReEvaluation<Self> }
  enforced_by test("tests/editor/autosaves.test.ts")
}
```

For a rule or protected resource, add an owned rationale or memory. Explain
the loss the protection prevents. A guarded function needs a source. Link
the real enforcing test with `enforced_by`, so changing it triggers review.

## What triggers the guard

- `on_change` covers a `change` entry modifying or removing the target,
  including functions rewritten or dropped by a component change. Editing a
  declaration in place alone is different. A change comparison checks
  decision edits separately.
- A path list also covers edits to a guarded function's source or an
  enforcing test, including paths the base recorded. Classify tests by
  what they enforce before dismissing them as test-only.
- `protects { shape RefactorSensitive }` narrows a guard to losing that
  trait. `protects { description }` concerns losing a required description.
  Such a guard skips ordinary source edits but still sees its enforcing
  tests. An unrecognised label falls back to broad checking.
- `guards { forbid transform RenameSymbol }` matches an explicit
  `modify fn … transform RenameSymbol`. It cannot infer an undeclared intent.

## Record real evidence

```shape
reevaluation MergeOrderReviewed {
  satisfies memory MergeOrder
  outcome Confirmed
  summary "The merge sorts both local and remote edits by timestamp before choosing a value. The offline replay test sends the newest edit first."
  reviewer EditorTeam
  decided_on "2026-12-13"
  evidence test("tests/editor/autosaves.test.ts")
}
```

This example assumes that review actually happened. Never invent a reviewer,
date, approval or test outcome. Explain how this change keeps the original
summary. If it does not, change the code or ask the owner. A reevaluation
cannot waive an effect prohibition or remove a path rule.

With a base, a newly triggered guard needs a summary absent from the base.
Changing only a name, date or evidence cannot refresh an old review.
Unchanged change entries can reuse a valid review. Without a base, source
and test edits need a review in a changed model file. A change entry alone
accepts any valid matching review.

If roles exist, reviewers and approvers must name declared roles.
A `sensitive` memory under `policy ReviewPolicy { require approver }`
also requires an approver. Preserve that requirement.

Use `when { review_by "2027-01-01" }` for a review date. Invalid dates always
fail. `shp check --as-of 2027-01-02` flags dates strictly before that day.
`--strict-freshness` supplies today in UTC. Review the underlying decision
before setting a new date. Finish with the full strict check.
