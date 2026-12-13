---
title: Design Memory
description: Record why code must behave a certain way and require another look when the code or its tests change.
video:
  name: shape-design-memory
  caption: "In 50 seconds, see why the editor still needs a sort that looks redundant and how a guard asks for review."
---

An editor merges autosaves as they arrive. The sync library sometimes
delivers an older revision last. Removing a sort can make yesterday's
text overwrite today's, even though the function still reads exactly
the same data.

An [effect summary](/shapelang/concepts/effect-model/) can tell you what
the function reads. **Design memory** tells the next person why the sort
matters. A **guard** asks them to check that promise again when the code
changes.

![A trait requires an explanation, while a guard requires a new review when a protected change occurs.](../../../assets/diagrams/design-memory.svg)

## Required context

### A minimal example

Save this in `shape/editor.shape`.

```shape
module editor

resource Autosave

component Editor {
  grants Read<Autosave>
  fn mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
}
```

Run `shp check`. The read is granted. The unresolved question is why the
function needs special care.

```text
error: missing required context

fn Editor.mergeAutosaves has shape RefactorSensitive.
RefactorSensitive requires RefactorConstraint<fn Editor.mergeAutosaves>.

No matching rationale or memory found.
```

Add this to the same file and run `shp check` again.

```shape
memory MergeOrder : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "The sync library delivers autosaves out of order. Sort by revision before merging so an older save cannot replace a newer one."
  who {
    owner EditorTeam
  }
}
```

The check now passes. Someone reading the summary knows the failure mode
and what a replacement algorithm would have to preserve.

### Anatomy of a context declaration

Read the first line from left to right. `memory` is the kind, `MergeOrder`
is the name you will cite in reviews, `RefactorConstraint` is the type
and `fn Editor.mergeAutosaves` is the target.

A requirement matches on **kind, type and target**. A memory about a
different function cannot satisfy this one. If you write `applies_to`,
repeat the same target. A mismatch leaves the obligation open. Without
that line Shape uses the target in the type.

Use `summary` for the consequence a reviewer needs to understand and
`who { owner EditorTeam }` for a real decision owner. The checker can
display an owner. It cannot tell whether the person reading the error has
permission to reverse the decision.

### Rationale and memory

Use a `rationale` for a deliberate choice. For example, the team keeps
the conflict rules together so a reviewer can see which branch wins.

```shape
rationale MergeInline : InlineRationale<fn Editor.mergeAutosaves> {
  why CognitiveLocality
  summary "Keep the conflict rules together so reviewers can compare their precedence."
  who { owner EditorTeam }
}
```

Use a `memory` for a constraint learned from experience. If the team has
reproduced the failure but cannot explain it yet, write `status Unexplained`
and say what you observed. `confidence` records how strong the evidence
is. These labels help readers. Shape gives them no special meaning.

You can know every effect a function has while still being unsure why an
upstream library behaves this way. Use `effects unknown` only for a gap
in the effect analysis.

### Built-in shape traits

Choose a trait when a missing explanation should fail every check.
Apply it to the listed kind of declaration. On another kind it creates
no context obligation.

| Trait | Applies to | Required type | Accepted kind |
| --- | --- | --- | --- |
| `PreserveInline` | Function | `InlineRationale` | Rationale |
| `RequiresDescription` | Function | `DescriptionRationale` and a description | Rationale |
| `ProtectedCheckOrder` | Function | `CheckOrderRationale` | Either |
| `RefactorSensitive` | Function, component, resource | `RefactorConstraint` | Memory |
| `NonIdiomatic` | Function, component, resource | `DesignRationale` | Either |
| `TestOnly` | Function, component | `TestOnlyPurpose` | Rationale |

### Required descriptions

A description says **what** the function does. Its rationale says **why**
that description needs to stay visible.

```shape
module selection

component Editor {
  fn chooseLatest : RequiresDescription
    description required "Selects the save with the highest revision number."
    effects complete {}
}

rationale ExplainSelection : DescriptionRationale<fn Editor.chooseLatest> {
  why Recoverability
  summary "Delivery time and revision order differ. State which save wins."
}
```

The trait accepts a nonempty description with or without `required`.
Writing `description required ""` fails even without the trait.
Whitespace alone is empty.

### Components and resources

Place the context on the smallest thing that owns the constraint.
If every reader must interpret the same log format, record that decision
on the resource. A note on one reader is easy for the next one to miss.

```shape
module history

resource Revision : RefactorSensitive

memory PreviousFormat : RefactorConstraint<resource Revision> {
  status Explained
  summary "Older clients omit the author field. Readers must accept its absence until those clients retire."
  who { owner HistoryTeam }
}
```

Use `component Name` for a boundary shared by several functions. A
context can also target a `relation`, `implementation` or `rule`.
Those targets can carry reasons and guards without a shape trait.

### Project-defined obligations

A project can choose which explanations it needs. This trait requires
a rationale on any function marked `PreserveLocal`.

```shape
module editor

trait PreserveLocal<T: Fn> {
  require_context LocalRationale<T> satisfied_by rationale
}

component Editor {
  fn settleConflict : PreserveLocal
    effects complete {}
}

rationale LocalPrecedence : LocalRationale<fn Editor.settleConflict> {
  summary "All precedence decisions must remain visible in one function."
}
```

Use `Fn`, `Component` or `Resource` as the bound. `Function` and an
omitted bound mean `Fn`. The parameter in `require_context` must be
declared by the trait. Omit `satisfied_by` to accept either kind or
use `satisfied_by memory` to require a memory. An invalid parameter or
bound produces `invalid require_context`.

## Guards and reevaluation

A written explanation survives edits to the code. Add a guard when you
also need a reviewer to check that the explanation still holds. In the
first example, replace `MergeOrder` with this version.

```shape
memory MergeOrder : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "The sync library delivers autosaves out of order. Sort by revision before merging so an older save cannot replace a newer one."
  who { owner EditorTeam }
  guards {
    on_change require ReEvaluation<Self>
  }
  enforced_by test("tests/editor/out-of-order-autosaves.test.ts")
}
```

Use paths that exist in your repository. Run
`shp decisions src/editor/merge.ts` before changing the function.
Run `shp check --since origin/main` after the change to compare against
the branch that already contains the guard.

### When a guard fires

| Change | What asks for review? |
| --- | --- |
| A `change` entry modifies or removes the target | `guarded shape changed` |
| A component entry rewrites or drops a guarded function | The function's guard, unless the function was restated unchanged |
| A file containing a guarded function changes | `guarded source changed` for an applicable source guard |
| A linked enforcement test changes | The same source diagnostic, even for a decision on a rule |
| You edit a declaration in place in a `.shape` file | No `change` event. The base comparison can still report a decision edit. |

Only `ReEvaluation<Self>` or `ReEvaluation` has this effect after
`on_change require`. Other requirement names can parse without triggering
review. Plain `shp check` sees model changes expressed as `change` entries.
It needs a changed-file list or `--since` to see edits to source or tests.

### How `change` entries are applied

Shape applies all loaded entries after reading the declarations and
checks the result. An entry is active on every run while it remains in
the model. A `modify fn` entry replaces the whole summary. Omitting its
traits, source or description removes them.

Use one entry per target. Two competing entries produce
[conflicting change](/shapelang/reference/diagnostics/#error-conflicting-change).
Adding a function that exists, modifying a missing target or attempting
to change a prelude trait produces
[invalid change](/shapelang/reference/diagnostics/#error-invalid-change).
Removing a target can also leave a context pointing nowhere.

### A guarded change

Add this entry to the guarded editor example. A direct `modify fn`
counts as a change even if it repeats the old summary.

```shape
change RefactorMerge {
  modify fn Editor.mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
}
```

Run `shp obligations` to see which decision needs another look. Run
`shp check` to enforce it. Ask what would happen if revision 9 arrived
before revision 8.

- If the code could leave revision 8 on screen, restore the sort or
  discuss a different decision with `EditorTeam`.
- If reading the code and running the test confirm revision 9 still
  wins, record **how you established that**.

### Valid reevaluations

Here is an example of a completed review. Use your own findings, reviewer,
date and evidence.

```shape
reevaluation MergeRechecked {
  satisfies memory MergeOrder
  outcome Confirmed
  summary "The new comparator still orders by revision before merging. The test delivers 9 before 8 and verifies that 9 wins."
  reviewer EditorTeam
  decided_on "2026-12-10"
  evidence test("tests/editor/out-of-order-autosaves.test.ts")
}
```

Name an existing memory or rationale in `satisfies`. Include the outcome,
a nonempty summary, a reviewer, a decision date and at least one evidence
reference. Some policies also require an approver. Missing fields produce
`invalid reevaluation` and leave the guard open.

**The reviewer checks the reasoning.** Shape records `outcome` as an
identifier and `decided_on` as text. It cannot establish that anyone ran
the test or that the summary is true. A reevaluation never waives a
[final forbid](/shapelang/concepts/effect-model/#nothing-waives-a-final-forbid).
A [no-change attestation](/shapelang/guides/keep-model-current/#the-architecture-is-unchanged)
can address coverage but never clears a guard.

### When the guarded code changes

A review for an earlier change should stay in the record. The checker
uses the base model to decide whether it applies to this change.

- **With a base**, an edit to guarded code, an enforcing test or a new
  `change` entry needs a summary absent from every reevaluation in the
  base. Renaming an old review, changing its date or changing the evidence
  alone is insufficient. A carried-over, unchanged entry keeps its earlier
  review. Layout and comments do not make the entry new.
- **Without a base**, a source or test edit needs a valid reevaluation
  in a changed Shape file. For model entries alone, an old valid review
  can satisfy the guard. Prefer a base for pull requests.

File checks work at file granularity. If a neighbour changed, explain how
you verified the guarded function was unaffected. The check considers
function source paths at both the base and the head. Moving a source
reference cannot hide an edit to the old file. A guarded function
without a source can produce
[guarded function has no source](/shapelang/reference/diagnostics/#error-guarded-function-has-no-source).

A newly added context serves as its initial review for that change.
When the same edit triggers both the model and file checks, one current
review of that decision can address both.

### Tests that enforce a decision

`enforced_by` makes the test part of the decision. An ordinary
`evidence` line alone does not do that. Link a small, focused test so
unrelated edits seldom trigger a review. Repeat the line for a fixture
or helper if changing it could silently weaken the test.

With a base, the links already present there are the ones that trigger
review. Removing a link while editing the test still triggers it.
A newly added link does not trigger on its own addition.

If a test moves, update the path and review the move. The old path
changed too. The change check distinguishes a move from a removed
protection and calls attention to reviews that cite tests edited in the
same change. Read those test diffs before trusting the evidence.

### Approvers and roles

`reviewer` is required. To require an additional approver for
reevaluations of memories marked `sensitive`, add a policy.

```shape
role EditorTeam
role ReleaseReviewer

policy ReviewPolicy {
  require approver
}
```

A `rationale` cannot be marked sensitive. Without roles, names are free
identifiers. Once any role exists, reviewers and approvers must name
declared roles. The checker validates the names. Your review process
establishes who actually approved the work.

### Narrowing a guard with protects

Use this inside a context when losing a trait or description is what
needs attention.

```shape no-verify
protects {
  shape PreserveInline, description
}
guards {
  on_change require ReEvaluation<Self>
}
```

The guard now watches for removal of those properties. A description is
detectable on functions. Shape recognises the built-in shape traits,
`AppendOnly` and declared traits. If any entry cannot be detected, the
guard falls back to watching the entire target.

A guard narrowed to detectable model properties alone does not fire on
a source edit. For an existing context, a new trait declared in the
same change cannot narrow an existing source guard. `protects` has no
effect on transform guards.

### Forbidding named transforms

A guard can say `forbid transform ExtractHelper`. It reacts when a
`modify fn` entry explicitly declares `transform ExtractHelper`.
Labels must match exactly. Shape cannot infer that someone extracted a
helper from reading the source. For changes that must always prompt
review, use an `on_change` guard.

### Guarding relations

A relation can be important enough to guard even if its endpoints stay
the same. For example, replacing an ordered write path with an informal
link can remove it from graph traversal. Connect the reason to the named
relation and guard it.

```shape
rationale WriteOrder : DesignRationale<relation RevisionWritePath> {
  summary "The revision log must validate every write before it reaches storage."
  who { owner HistoryTeam }
  guards { on_change require ReEvaluation<Self> }
}
```

Use this with the [editor example](/shapelang/concepts/relations/#kinds-and-traversal).
A `change` entry that rewires or removes the relation now requires review.

## Give a rule its reason

Add this to the [public feed example](/shapelang/concepts/relations/#relations).

```shape
rationale DraftsStayPrivate : DesignRationale<rule no_feed_to_drafts> {
  applies_to rule no_feed_to_drafts
  why DraftsArePrivate
  summary "An unpublished draft belongs to its writer. The public feed must never reach it."
  who { owner EditorTeam }
}
```

The forbidden path still fails. Its `Decision` line now tells the author
why the rule exists and whom to ask.

## Review freshness

Inside a rationale or memory, use `when { review_by "2027-03-31" }`
for a decision that needs revisiting. Use a real `YYYY-MM-DD` date.
Malformed dates fail even with freshness enforcement off.

```bash
shp obligations --as-of 2027-04-01
shp check --as-of 2027-04-01
```

The first command lists overdue reviews. The second fails for any date
before 1 April. A review due on the selected day is still current.
`--strict-freshness` uses today's UTC date. An explicit `--as-of` takes
precedence. Without either option valid dates are informational.

## Inspecting design memory

| Start with | Run |
| --- | --- |
| A file you intend to edit | `shp decisions src/editor/merge.ts` |
| A symbol and its guards | `shp explain Editor.mergeAutosaves` |
| Reasons, owners and rules across the project | `shp memory` |
| Missing context, open model guards or invalid reviews | `shp obligations` |
| A pull request including code and tests | `shp check --since origin/main` |

The first four commands help you investigate. `obligations` cannot see
a source diff. Finish with the change check, then inspect the code and
tests that support the review.
