---
title: Design Memory
description: Record why fragile shapes exist with rationale and memory, require that context through shape traits, guard changes with reevaluation, and enforce review dates.
video:
  name: shape-design-memory
  caption: "Design memory in 50 seconds: a coding agent tidies away a sort the upstream sync library needs, and the team's note holds the change until a review is recorded. Narrated, with captions."
---

Design memory records why a fragile part of the Shape model looks the way it does, as typed `rationale` and `memory` declarations. It covers constraints that an effect summary cannot express: a merge step that must stay inline, an error ordering that callers depend on, compatibility code, or a test-only helper that looks like production code. The checker enforces design memory through two separate mechanisms:

- **Required context.** A shape trait such as `RefactorSensitive` requires a `rationale` or `memory` of a matching type for the same target. `shp check` evaluates this on every run and reports `missing required context` until one exists.
- **Guards.** A `rationale` or `memory` can guard its target. The guard fires on three triggers: a `change` entry that modifies or removes the target (`guarded shape changed`); with a changed-file list, an edit to a guarded function's `source` file, at the head or the base; and an edit to a test the context lists in `enforced_by` (both `guarded source changed`; the base `source` and `enforced_by` triggers are not in the pinned release yet). `shp check` reports the error until a valid `reevaluation` satisfies the guarding declaration. Editing the guarded declaration itself in place in the Shape model fires nothing.

One declaration can take part in both: the same `memory` can satisfy a trait's requirement and carry a guard. Neither mechanism can make an effect rejected by a final forbid pass; see [Effect Model](/shapelang/concepts/effect-model/).

Review freshness is a separate, opt-in check: given a reference date, `shp check` fails on a context whose `review_by` date has passed (see [Review freshness](#review-freshness)).

![Design memory has two lanes: a shape trait requires a matching rationale or memory on every check, and a guard on that rationale or memory requires a reevaluation (for a file edit, one written for that change) when a change entry modifies its target, when the function's source file changes, or when a test listed in enforced_by changes, but not when the Shape declaration is edited in place; neither lane clears a final forbid.](../../../assets/diagrams/design-memory.svg)

## Required context

### A minimal example

`Editor.mergeAutosaves` merges a draft's pending autosaves. The upstream sync library sends autosaves out of order, so the merge must keep its sort; a clean-up that drops the sort looks harmless but breaks the merge. The shape trait `RefactorSensitive` marks the function as needing recorded context:

```shape
module editor

resource Autosave

component Editor {
  owns Autosave
  grants Read<Autosave>
  fn mergeAutosaves : RefactorSensitive
    effects complete {
      Read<Autosave>
    }
}
```

`shp check shape/editor.shape` exits 1:

```text
error: missing required context

fn Editor.mergeAutosaves has shape RefactorSensitive.
RefactorSensitive requires RefactorConstraint<fn Editor.mergeAutosaves>.

No matching rationale or memory found.

caused by:
  - shape/editor.shape: fn Editor.mergeAutosaves : RefactorSensitive
  - standard prelude: RefactorSensitive requires RefactorConstraint
```

The prelude defines this requirement: on a function, `RefactorSensitive` needs a `RefactorConstraint` for that function, and only a `memory` satisfies it. Adding one to the module makes the check pass:

```shape
memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "The sync library sends autosaves out of order, so keep the sort."
  who {
    owner EditorTeam
  }
}
```

```text
Shape check passed.
```

### Anatomy of a context declaration

`rationale` and `memory` declarations, together called contexts, share one form: the kind, a name, and a context type written with its target, such as `RefactorConstraint<fn Editor.mergeAutosaves>`. The target must be a declared `fn`, `component`, `resource`, `relation`, `implementation`, or `rule`; otherwise `shp check` reports `invalid context target`.

A context satisfies a trait's requirement only when its context type name, its kind, and its target all match what the trait requires. A `rationale` of type `RefactorConstraint` therefore does not satisfy `RefactorSensitive`, which accepts only a memory.

`applies_to` names the target again and must name the same one as the context type. When it names a different target, `shp check` reports `context target mismatch`, and the obligation stays unmet, so `missing required context` is reported as well. When `applies_to` is omitted, the checker uses the context type's target.

The remaining members are recorded for reviewers. The checker stores `status`, `confidence`, `why`, and `owner` as identifiers and `summary` as text, `shp memory` and `shp explain` display several of them, and a diagnostic about the context's target quotes its `why`, owner, and `summary` on a `Decision` line (not in the pinned release yet), but the checker never interprets their values. The `who { owner ... }` and `when { review_by ... }` blocks each hold one value. [Language Syntax](/shapelang/reference/language-syntax/) lists every member each declaration accepts, and [Diagnostics](/shapelang/reference/diagnostics/#design-memory) gives the printed form, cause, and fix of every design-memory diagnostic this page names.

### Rationale and memory

A `rationale` records a deliberate design choice and its reason, given as `why`. A `memory` records a known constraint, often one learned from past failures, with `status` and `confidence`; only a `memory` can be marked `sensitive` (see [Approvers and roles](#approvers-and-roles)). The table in the next section fixes the accepted kind for most traits; among the built-in traits, the choice between the two is open only for `ProtectedCheckOrder` and `NonIdiomatic`, which accept either.

`status` tells reviewers how well a constraint is understood. `MergeRefactorConstraint` is `Explained`: its cause is known, because the upstream sync library sends autosaves out of order. `status Unexplained` records a constraint that is real but whose cause is not yet understood, such as `RevisionLogBoundary` in [Components and resources](#components-and-resources); it signals to reviewers that the memory still needs an explanation. Neither value is related to `effects unknown`, which marks incomplete effect analysis: a function whose memory is `Unexplained` can still have a complete effect summary.

Adding `PreserveInline` to `mergeAutosaves` asks for a rationale that explains why the function stays inline:

```shape
component Editor {
  owns Autosave
  grants Read<Autosave>
  fn mergeAutosaves : PreserveInline, RefactorSensitive
    effects complete {
      Read<Autosave>
    }
}

rationale MergeInline : InlineRationale<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  why CognitiveLocality
  summary "Merge steps stay inline so reviewers can read the conflict rules in one place."
  who {
    owner EditorTeam
  }
}
```

With this rationale and `MergeRefactorConstraint` both present, the check passes.

### Built-in shape traits

The prelude defines six shape traits. Each one requires a context type for the same target, satisfied by the kinds listed:

| Shape trait | Targets | Required context type | Satisfied by |
| --- | --- | --- | --- |
| `PreserveInline` | `fn` | `InlineRationale` | rationale |
| `RequiresDescription` | `fn` | `DescriptionRationale`, plus a non-empty `description` | rationale |
| `ProtectedCheckOrder` | `fn` | `CheckOrderRationale` | rationale or memory |
| `RefactorSensitive` | `fn`, `component`, `resource` | `RefactorConstraint` | memory |
| `NonIdiomatic` | `fn`, `component`, `resource` | `DesignRationale` | rationale or memory |
| `TestOnly` | `fn`, `component` | `TestOnlyPurpose` | rationale |

A shape trait goes in the same trait list as any other trait: `fn name : Trait`, `component Name : Trait { ... }`, or `resource Name : Trait`. On a declaration kind that its row does not list, a shape trait derives no obligation, and the checker reports nothing.

### Required descriptions

`RequiresDescription` adds a second requirement: the function needs a non-empty `description` as well as a `DescriptionRationale` rationale. The description keeps a short explanation beside the effect summary. In this example `mergeAutosaves` carries only `RequiresDescription`:

```shape
component Editor {
  owns Autosave
  grants Read<Autosave>
  fn mergeAutosaves : RequiresDescription
    description required "Merges the pending autosaves into the current draft."
    effects complete {
      Read<Autosave>
    }
}

rationale MergeDescription : DescriptionRationale<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  why Recoverability
  summary "Reviewers need the merge's purpose beside its effect summary."
  who {
    owner EditorTeam
  }
}
```

Without the `description` line, `shp check` exits 1:

```text
error: missing required description

fn Editor.mergeAutosaves has shape RequiresDescription.
RequiresDescription requires a description.

caused by:
  - shape/editor.shape: fn Editor.mergeAutosaves : RequiresDescription
  - standard prelude: RequiresDescription requires description
```

The trait accepts a description written with or without `required`. `required` makes an empty description an error: `description required ""`, or one of only whitespace, fails with `missing required description`, with or without the trait.

### Components and resources

Components and resources take shape traits in their trait lists. Shape traits sit beside semantic traits such as `AppendOnly`, which derive no context obligation:

```shape
module editor

resource Revision : AppendOnly, RefactorSensitive

component RevisionLog : RefactorSensitive {
  owns Revision
  grants Append<Revision>
  fn appendRevision
    effects complete {
      Append<Revision>
    }
}

memory RevisionLayout : RefactorConstraint<resource Revision> {
  applies_to resource Revision
  status Explained
  confidence High
  summary "External export tools parse the Revision field layout."
  who {
    owner HistoryTeam
  }
}

memory RevisionLogBoundary : RefactorConstraint<component RevisionLog> {
  applies_to component RevisionLog
  status Unexplained
  confidence Medium
  summary "Splitting RevisionLog has broken revision exports before; the cause is not known."
  who {
    owner HistoryTeam
  }
}
```

`AppendOnly` contributes final forbids on `Revision`, and `RefactorSensitive` contributes a required context. The model passes; removing `RevisionLogBoundary` reports `missing required context` for `component RevisionLog`.

### Project-defined obligations

A `require_context` member on a `trait` makes it a shape trait with a project-defined obligation. The bound of the type parameter it names chooses which declarations receive the obligation:

```shape
module editor

trait PreserveLocal<T: Fn> {
  require_context LocalRationale<T> satisfied_by rationale
}

resource Autosave

component Editor : PreserveLocal {
  owns Autosave
  grants Read<Autosave>
  fn mergeAutosaves : PreserveLocal
    effects complete {
      Read<Autosave>
    }
}
```

`shp check shape/editor.shape` exits 1 with one diagnostic, for the function only:

```text
error: missing required context

fn Editor.mergeAutosaves has shape PreserveLocal.
PreserveLocal requires LocalRationale<fn Editor.mergeAutosaves>.

No matching rationale or memory found.

caused by:
  - shape/editor.shape: fn Editor.mergeAutosaves : PreserveLocal
  - shape/editor.shape: trait PreserveLocal require_context LocalRationale<T>
```

A `rationale MergeLocal : LocalRationale<fn Editor.mergeAutosaves>` satisfies it. The rules:

- The bound `Fn` (also `Function`, or no bound at all) targets functions; `Component` and `Resource` target those kinds. Bounds are case-insensitive.
- The same trait on another kind of declaration derives nothing. `component Editor : PreserveLocal` above requires no context, because `T` is bound to `Fn`.
- `satisfied_by rationale`, `satisfied_by memory`, or `satisfied_by rationale or memory` sets the accepted kinds. Without `satisfied_by`, either kind is accepted.
- A `require_context` that names a type parameter the trait does not declare, or a parameter with any other bound, is reported as `invalid require_context`, and its obligation is dropped.
- The `caused by:` block cites the trait's `require_context` line instead of the standard prelude.
- A trait declared in the same module with the name of a built-in shape trait replaces that built-in obligation.

## Guards and reevaluation

### When a guard fires

A guard is a `guards` block inside a `rationale` or `memory`, and it protects that context's target. A `change` declaration groups `add`, `modify`, and `remove` entries against the Shape model; [Language Syntax](/shapelang/reference/language-syntax/) lists the entry forms. A guard fires from a `change` declaration: a `modify` or `remove` entry whose target is the guarded `fn`, `component`, `resource`, `relation`, `rule`, or `implementation`, which covers every kind a context can target (`rule` and `implementation` entries fire guards only after the pinned release). A `modify component` or `remove component` entry also fires the guards of each function it rewrites or drops, but not of a function it restates unchanged (not in the pinned release yet). With a changed-file list, a guard also fires from file edits: a guard on a function when the function's `source` file changed, and a guard on any target when a test the context lists in `enforced_by` changed (not in the pinned release yet); see [When the guarded code changes](#when-the-guarded-code-changes) and [Tests that enforce a decision](#tests-that-enforce-a-decision).

A `guards` block holds two kinds of action:

- `on_change require ReEvaluation<Self>` (or `ReEvaluation`) fires on any `modify` or `remove` of the target. A `protects` block can narrow it to the removal of named properties (see [Narrowing a guard with protects](#narrowing-a-guard-with-protects)). Any other requirement name after `require` parses and has no effect.
- `forbid transform LABEL` fires on a `modify fn` that declares that transform label (see [Forbidding named transforms](#forbidding-named-transforms)).

`shp explain` on a target lists the contexts that guard it, each with its summary (the summaries are not in the pinned release yet), which shows what a planned change must satisfy. `shp memory` does not print guard clauses.

When a guard fires, the diagnostic quotes the guarding context on a `Decision` line and lists three ways forward, in order: keep the protected shape; if the change keeps the decision, add a reevaluation that says how; if it drops the decision, stop and ask the context's owner. The `Decision` line and the three steps are not in the pinned release yet; there, `Required:` asks only for a reevaluation that satisfies the context or for the protected shape to be kept. A reevaluation records a review of the decision. It is not a way to clear a change that contradicts the summary.

### How `change` entries are applied

Editing a declaration in place in the Shape model produces no change event, so an in-place edit never triggers `guarded shape changed`.

The checker applies `change` declarations after all other declarations and checks the result. The checked Shape model then contains the changed declarations, not the originals, so every other rule, including the grant check, sees the modified function. Nothing in the checker marks a `change` as pending or done: every `change` declaration in the loaded files is applied and checked on every run. An entry the checker cannot apply safely is reported and left out instead: two entries for one target fail with [`conflicting change`](/shapelang/reference/diagnostics/#error-conflicting-change), and an `add fn` for an existing function, a `remove` or `modify` of a prelude trait, or a `remove` or `modify` whose target does not exist fails with [`invalid change`](/shapelang/reference/diagnostics/#error-invalid-change). Both errors are not in the pinned release yet.

A `modify fn` entry restates the complete function summary. Traits or a description that the entry omits count as removed. Without a guard, a `modify fn` that omits `RefactorSensitive` also drops that trait's required-context obligation, and the check reports nothing.

A `remove` entry leaves every context on the removed target pointing at a declaration that no longer exists, which `shp check` reports as `invalid context target`.

### A guarded change

Here `MergeRefactorConstraint` guards `mergeAutosaves`, and `change RefactorMerge` modifies the function. The `modify fn` entry repeats `: RefactorSensitive` and the `source` line because a modify restates the whole function; an entry that leaves out `source` drops it, which [`guarded function has no source`](/shapelang/reference/diagnostics/#error-guarded-function-has-no-source) reports (not in the pinned release yet). Any `modify fn` counts as a change, even one that restates the function unchanged, as this one does. A function restated unchanged inside `modify component` does not (not in the pinned release yet):

```shape
module editor

resource Autosave

component Editor {
  owns Autosave
  grants Read<Autosave>
  fn mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
}

memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "The sync library sends autosaves out of order, so keep the sort."
  who {
    owner EditorTeam
  }
  guards {
    on_change require ReEvaluation<Self>
  }
}

change RefactorMerge {
  modify fn Editor.mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
}
```

`shp check shape/editor.shape` exits 1:

```text
error: guarded shape changed

fn Editor.mergeAutosaves is protected by memory MergeRefactorConstraint.
Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."
This change modifies the guarded target.

Required:
  keep the protected shape;
  if the change keeps the decision, add a reevaluation satisfying memory MergeRefactorConstraint, written for this change, whose summary says how;
  if it drops the decision, stop and ask EditorTeam.

caused by:
  - shape/editor.shape: change RefactorMerge modify fn Editor.mergeAutosaves
  - shape/editor.shape: memory MergeRefactorConstraint guards on_change require ReEvaluation<Self>

Errors from recorded decisions: guarded shape changed. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

`shp obligations` reports the same work:

```text
Open Shape Obligations

guarded changes:
  fn editor::Editor.mergeAutosaves changed; requires reevaluation satisfying memory MergeRefactorConstraint
```

A reevaluation that satisfies the memory clears the guard. Adding this declaration to the module makes the check pass:

```shape
reevaluation MergeRechecked {
  satisfies memory MergeRefactorConstraint
  outcome Confirmed
  summary "Refactor keeps the sort the sync library needs."
  reviewer EditorTeam
  decided_on "2026-06-02"
  evidence test("editor/out-of-order-autosaves.test.ts")
}
```

```text
Shape check passed.
```

### Valid reevaluations

A `reevaluation` is valid when it has all of these:

- `satisfies memory NAME` or `satisfies rationale NAME`, naming a context that exists;
- `outcome`, an identifier the checker does not interpret, such as `Confirmed`;
- a non-empty `summary`;
- at least one `evidence` source ref, which the checker records but does not open;
- `reviewer`;
- `decided_on`, a string the checker does not parse as a date;
- `approver`, when the rules in [Approvers and roles](#approvers-and-roles) require one.

An invalid reevaluation is reported as `invalid reevaluation` with the missing piece, and it does not satisfy the guard. Without the `evidence` line, the example above exits 1. The `guarded shape changed` error above is still reported, followed by (excerpt):

```text
error: invalid reevaluation

reevaluation editor::MergeRechecked is invalid: missing evidence.

caused by:
  - shape/editor.shape: reevaluation MergeRechecked
```

A valid reevaluation is not tied to a particular change, and it does not expire. Without a base model, while it exists none of that context's guards fire on a `change` declaration, whether `on_change` or `forbid transform`, for this change or for any later `modify` or `remove` of the target. With a base model (`--base-ref` or `--base-model`), a `change` entry that is new in this change is cleared only by a reevaluation written for this change: one whose `summary` no reevaluation in the base has. An entry carried over unchanged from the base keeps the older rule, so a committed `change` block does not fire again on every pull request. A comment or a layout change inside the entry keeps it carried over; any other edit, or a target name that now resolves to another declaration, makes it new. This rule for `change` entries is not in the pinned release yet; there, any valid reevaluation clears every `change` entry, with or without a base. An edit to the guarded function's source, or to a test that enforces the decision, likewise needs a reevaluation written for that change, as described in [When the guarded code changes](#when-the-guarded-code-changes). A reevaluation should follow the review it records and cite the evidence that review used.

An attestation never satisfies a guard. `attest no_shape_change` answers the coverage question of whether a governed source change needs a model update; see [Keep the Model Current](/shapelang/guides/keep-model-current/).

### When the guarded code changes

Declaring a `change` is up to whoever edits the model, so a guard that listened only to `change` declarations would miss the most common edit: changing the guarded code and leaving the model alone. With a changed-file list (`shp check --changed-files`), an `on_change require ReEvaluation` guard on a function also fires when the file in the function's `source` is in the list.

This model gives `mergeAutosaves` a `source`, and `changed.txt` lists `src/editor/merge.ts`:

```shape
module editor

resource Autosave

component Editor {
  owns Autosave
  grants Read<Autosave>
  fn mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
}

memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "The sync library sends autosaves out of order, so keep the sort."
  who {
    owner EditorTeam
  }
  guards {
    on_change require ReEvaluation<Self>
  }
}
```

`shp check --changed-files changed.txt` exits 1:

```text
error: guarded source changed

src/editor/merge.ts changed. It is the source of fn Editor.mergeAutosaves, which is protected by memory MergeRefactorConstraint.
Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."

Required:
  keep this behaviour, or leave src/editor/merge.ts unchanged;
  if the change keeps the decision, add a reevaluation satisfying memory MergeRefactorConstraint, written for this change, whose summary says how;
  if it drops the decision, stop and ask EditorTeam.

caused by:
  - shape/editor.shape: fn Editor.mergeAutosaves
  - shape/editor.shape: memory MergeRefactorConstraint guards on_change require ReEvaluation<Self>

Errors from recorded decisions: guarded source changed. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

A valid reevaluation clears it only when it was written for this change. With a base model (`--base-ref` or `--base-model`), that means no reevaluation in the base has the same `summary`, so redating, renaming, or re-pointing the evidence of an old reevaluation does not count. The `summary` rule is not in the pinned release yet; there, a reevaluation with any changed field, even only a new `decided_on`, counts as written for this change, so check that a reevaluation in the diff records a new review and not only a new date. Without a base, it means the reevaluation is declared in a `.shape` file in the changed-file list. A reevaluation carried over from an earlier change does not count here, although it still satisfies the guard for `change` entries carried over from the base.

- The match is by file. Editing any function in `src/editor/merge.ts` fires the guard, because the changed-file list does not say which lines changed. When the edit does not touch the guarded function, the reevaluation records that finding.
- The function's `source` counts at the head and at the base, so deleting or repointing the `source` line while editing the code still fires the guard. A guarded function with no `source` at all is reported as `guarded function has no source`, since nothing could fire its guard. The base `source` and that error are not in the pinned release yet. `evidence` paths do not count; to make a test fire the guard, list it with `enforced_by`, as described in [Tests that enforce a decision](#tests-that-enforce-a-decision).
- `forbid transform` guards never fire on a source edit, and neither do `on_change` guards whose `protects` block names only descriptions or declared traits, since a source edit cannot be matched against those properties. With a base model, for a `rationale` or `memory` that already existed at the base, a `protects shape` label counts as a declared trait only when the trait existed there too, so an empty trait added in the same change cannot narrow the guard. A context added in this change reads its traits as written.
- When a `change` declaration also modifies the function and no reevaluation clears that `change` entry, only `guarded shape changed` is reported; one reevaluation written for this change clears both.
- With a base model, a guard whose `rationale` or `memory` this change adds does not fire on this change, since writing the context is its review. Renaming an existing context removes the base one, which [`--check-loosening`](/shapelang/reference/cli/#rule-loosening-and-decision-edits) reports.

### Tests that enforce a decision

A decision is often held in place by a test as much as by the code: the sort in `mergeAutosaves` stays because a test feeds it out-of-order autosaves. Weakening that test and then changing the code would pass every check that looks only at the function. `enforced_by` links the decision to the test, so editing the test fires the same guard as editing the code. `enforced_by` is not in the pinned release yet; use it once `shp check --help` mentions `enforced_by`:

```shape
module editor

resource Autosave

component Editor {
  owns Autosave
  grants Read<Autosave>
  fn mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
}

memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "The sync library sends autosaves out of order, so keep the sort."
  who {
    owner EditorTeam
  }
  guards {
    on_change require ReEvaluation<Self>
  }
  enforced_by test("tests/editor/out-of-order-autosaves.test.ts")
}
```

With a base model that already lists the test, and `changed.txt` naming `tests/editor/out-of-order-autosaves.test.ts`, `shp check --changed-files changed.txt --base-ref origin/main` exits 1:

```text
error: guarded source changed

tests/editor/out-of-order-autosaves.test.ts changed. It is a test that enforces memory MergeRefactorConstraint, which protects fn Editor.mergeAutosaves.
Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."

Required:
  keep the test checking what the decision says, or leave tests/editor/out-of-order-autosaves.test.ts unchanged;
  if the change keeps the decision, add a reevaluation satisfying memory MergeRefactorConstraint, written for this change, whose summary says how;
  if it drops the decision, stop and ask EditorTeam.

caused by:
  - shape/editor.shape: memory MergeRefactorConstraint enforced_by test("tests/editor/out-of-order-autosaves.test.ts")
  - shape/editor.shape: memory MergeRefactorConstraint guards on_change require ReEvaluation<Self>

warning: no implementation governs source paths

The changed-file list names 1 file other than a .shape file, but no implementation declares on_change require shape_update, so coverage does not check it against this model.

Errors from recorded decisions: guarded source changed. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

- `enforced_by` is a member of `memory` and `rationale`, and it can repeat. It usually takes a `test(...)` reference, but any source reference works, such as `ts(...)` for a helper file; a `#title` suffix is kept for readers but not checked.
- It fires only for a context with an `on_change require ReEvaluation` guard, whatever the context targets, and it is cleared the same way as a source edit: by a reevaluation written for this change.
- With a base model, the tests the base lists fire, whether or not the head still lists them, so deleting or repointing the line while editing the test still fires. A link added in this change does not fire on its own test edits.
- Only the listed files fire the guard. A test that reads its cases from a fixture file, or checks the decision through a helper, can be weakened by editing that file instead, so add an `enforced_by` line for each fixture or helper the test depends on for the decision.
- [`--check-cited-paths`](/shapelang/reference/cli/) reports an `enforced_by` path that is not a file in the repository.
- [`--check-loosening`](/shapelang/reference/cli/#rule-loosening-and-decision-edits) reports removing an `enforced_by` line as a decision edit. Moving a test is not one: when the change deletes the listed file and the line now names a new file the change adds, the report lists the move as a decision change. The deleted path still fires the guard, so a move needs a reevaluation, like moving the guarded code.
- A reevaluation whose `evidence` names an enforcing test the same change edits is listed under the decision changes, so a reviewer sees when the evidence for a review was rewritten in the change it approves.

Link a small, focused test file that exercises the decision and little else. Every edit to a linked file fires the guard, because the changed-file list does not say which lines changed, so linking a large shared test file makes the guard fire on unrelated work and teaches people to write reevaluations by habit.

### Approvers and roles

By default `approver` is optional, and `reviewer` and `approver` accept any identifier. Two opt-in declarations tighten this:

- `policy NAME { require approver }` makes `approver` mandatory on a reevaluation that satisfies a `sensitive` memory. `sensitive` exists only on `memory`, so a reevaluation of a rationale never needs an approver.
- Declaring any `role` restricts `reviewer` and `approver` to declared roles. With no roles declared, the checker does not check review identities.

```shape
role EditorTeam

role Security

policy ReviewPolicy {
  require approver
}

memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  sensitive
  summary "The sync library sends autosaves out of order, so keep the sort."
  who {
    owner EditorTeam
  }
  guards {
    on_change require ReEvaluation<Self>
  }
}

reevaluation MergeRechecked {
  satisfies memory MergeRefactorConstraint
  outcome Confirmed
  summary "Refactor keeps the sort the sync library needs."
  reviewer EditorTeam
  approver Security
  decided_on "2026-06-02"
  evidence test("editor/out-of-order-autosaves.test.ts")
}
```

In the model from [A guarded change](#a-guarded-change), with its memory replaced by this `sensitive` version and the other declarations added, the check passes. Without the `approver` line, the reevaluation is invalid and the guard stays unsatisfied (excerpt):

```text
error: invalid reevaluation

reevaluation editor::MergeRechecked is invalid: missing approver required by policy.
```

A `reviewer` or `approver` that is not a declared role gives `unknown reviewer role NAME` or `unknown approver role NAME`, with the same effect on the guard.

### Narrowing a guard with protects

By default an `on_change` guard fires on any `modify` or `remove` of its target. A `protects` block narrows it to the removal of listed properties. The example below uses the function from [Rationale and memory](#rationale-and-memory), which carries `PreserveInline, RefactorSensitive`, and gives `MergeInline` a property guard:

```shape
rationale MergeInline : InlineRationale<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  why CognitiveLocality
  summary "Merge steps stay inline so reviewers can read the conflict rules in one place."
  who {
    owner EditorTeam
  }
  protects {
    shape PreserveInline
  }
  guards {
    on_change require ReEvaluation<Self>
  }
}

change RefactorMerge {
  modify fn Editor.mergeAutosaves : RefactorSensitive
    effects complete {
      Read<Autosave>
    }
}
```

The `modify fn` omits `PreserveInline`, which counts as removing it, so `shp check` exits 1:

```text
error: guarded shape changed

fn Editor.mergeAutosaves is protected by rationale MergeInline.
Decision (rationale MergeInline, why CognitiveLocality, owner EditorTeam): "Merge steps stay inline so reviewers can read the conflict rules in one place."
This change removes shape trait PreserveInline from the guarded target.

Required:
  keep the protected shape;
  if the change keeps the decision, add a reevaluation satisfying rationale MergeInline, written for this change, whose summary says how;
  if it drops the decision, stop and ask EditorTeam.

caused by:
  - shape/editor.shape: change RefactorMerge modify fn Editor.mergeAutosaves
  - shape/editor.shape: rationale MergeInline guards on_change require ReEvaluation<Self>

Errors from recorded decisions: guarded shape changed. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

A `modify fn` that keeps `PreserveInline` in its trait list does not trigger this guard, whatever else it changes.

Narrowing applies only when every entry in `protects` is detectable:

- `shape NAME` is detectable when `NAME` is one of the six built-in shape traits, `AppendOnly`, or a `trait` declared in the Shape model. The other prelude traits, such as `Persistent`, and names that are not traits are not detectable.
- `description` is detectable on `fn` targets only.

If any entry is not detectable, the guard falls back to firing on any change to the target. Entries in a `protects` block are comma-separated. A `protects` block affects only `on_change` guards: without an `on_change` action it does nothing, and it never changes when a `forbid transform` guard fires.

### Forbidding named transforms

A `forbid transform` guard reacts to a declared refactor intent instead of to any change. A `modify fn` entry declares its intent with `transform`, followed by one or more comma-separated labels. Here `MergeInline` forbids extracting a helper:

```shape
rationale MergeInline : InlineRationale<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  why CognitiveLocality
  summary "Merge steps stay inline so reviewers can read the conflict rules in one place."
  who {
    owner EditorTeam
  }
  guards {
    forbid transform ExtractHelper
  }
}

change RefactorMerge {
  modify fn Editor.mergeAutosaves : PreserveInline, RefactorSensitive
    transform ExtractHelper
    effects complete {
      Read<Autosave>
    }
}
```

`shp check` exits 1:

```text
error: guarded shape changed

fn Editor.mergeAutosaves is protected by rationale MergeInline.
Decision (rationale MergeInline, why CognitiveLocality, owner EditorTeam): "Merge steps stay inline so reviewers can read the conflict rules in one place."
This change applies the ExtractHelper transform to the guarded target.

Required:
  keep the protected shape;
  if the change keeps the decision, add a reevaluation satisfying rationale MergeInline, written for this change, whose summary says how;
  if it drops the decision, stop and ask EditorTeam.

caused by:
  - shape/editor.shape: change RefactorMerge modify fn Editor.mergeAutosaves
  - shape/editor.shape: rationale MergeInline guards forbid transform ExtractHelper

Errors from recorded decisions: guarded shape changed. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

Labels such as `ExtractHelper` have no built-in meaning. The guard fires only when a `modify fn` for the guarded function declares exactly that label. A change that declares a different label, or none, does not trigger it, and the checker does not detect an extraction that the change does not declare. Only `modify fn` entries carry `transform`, so transform guards apply only to functions. A reevaluation that satisfies `MergeInline` clears the guard.

### Guarding relations

A context can target a `relation`, so that a `change` that rewires or removes a load-bearing dependency needs a reevaluation. A relation carries no shape traits, so a context on a relation satisfies no required context; it exists to carry a guard and, optionally, a `review_by` date. This fragment assumes the model also contains the declarations from [A minimal example](#a-minimal-example), including its memory, and all of [Components and resources](#components-and-resources). It adds a `calls` relation from `Editor` to `RevisionLog`:

```shape
relation EditorCallsLog {
  kind calls
  connects Editor -> RevisionLog
}

memory EditorLogCoupling : RefactorConstraint<relation EditorCallsLog> {
  applies_to relation EditorCallsLog
  status Unexplained
  confidence High
  summary "Rerouting Editor log calls has dropped revisions before."
  who {
    owner EditorTeam
  }
  guards {
    on_change require ReEvaluation<Self>
  }
}

change RerouteLogCalls {
  modify relation EditorCallsLog {
    kind callbacks
    connects Editor -> RevisionLog
  }
}
```

`shp check` exits 1:

```text
error: guarded shape changed

relation EditorCallsLog is protected by memory EditorLogCoupling.
Decision (memory EditorLogCoupling, owner EditorTeam): "Rerouting Editor log calls has dropped revisions before."
This change modifies the guarded target.

Required:
  keep the protected shape;
  if the change keeps the decision, add a reevaluation satisfying memory EditorLogCoupling, written for this change, whose summary says how;
  if it drops the decision, stop and ask EditorTeam.

caused by:
  - shape/editor.shape: change RerouteLogCalls modify relation EditorCallsLog
  - shape/editor.shape: memory EditorLogCoupling guards on_change require ReEvaluation<Self>

Errors from recorded decisions: guarded shape changed. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

`shp explain EditorCallsLog` lists `memory editor::EditorLogCoupling` under `memory guards:`. [Relations and Graph Rules](/shapelang/concepts/relations/) covers relation kinds.

## Give a rule its reason

A `rule` states what the architecture forbids but not why. A `rationale` or `memory` can target the rule, and every diagnostic the rule produces then quotes it on a `Decision` line, so whoever meets the error reads the reason before deciding what to change. The pinned release accepts a context on a rule but does not print the `Decision` line yet. This model forbids the public feed from reaching private drafts:

```shape
module feed

resource PrivateDraft

component Feed {
}

component Recommender {
}

relation FeedCallsRecommender {
  kind calls
  connects Feed -> Recommender
}

relation RecommenderProvidesDrafts {
  kind provides
  connects Recommender -> PrivateDraft
}

rule no_feed_to_drafts {
  forbid path Feed -> PrivateDraft over calls or provides
}

rationale DraftsStayPrivate : DesignRationale<rule no_feed_to_drafts> {
  applies_to rule no_feed_to_drafts
  why DraftsArePrivate
  summary "Unpublished drafts belong to their writer, so the public feed must never reach them."
  who {
    owner EditorTeam
  }
}
```

`shp check feed.shape` exits 1:

```text
error: forbidden path

rule no_feed_to_drafts rejects this dependency path:
  calls FeedCallsRecommender: Feed -> Recommender
  provides RecommenderProvidesDrafts: Recommender -> PrivateDraft
witness: Feed -> Recommender -> PrivateDraft
Decision (rationale DraftsStayPrivate, why DraftsArePrivate, owner EditorTeam): "Unpublished drafts belong to their writer, so the public feed must never reach them."

caused by:
  - feed.shape: rule no_feed_to_drafts forbids path Feed -> PrivateDraft over calls or provides
  - feed.shape: relation FeedCallsRecommender
  - feed.shape: relation RecommenderProvidesDrafts

Errors from recorded decisions: forbidden path. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

A context on a `resource` does the same for `forbidden effect`: the final forbids of the resource's traits quote it. A context on a rule satisfies no required context and needs no guard; the rule itself already fails the check. Write the summary for the person who meets the error: what would break, and for whom.

## Review freshness

A `memory` or `rationale` can carry a `review_by` date inside a `when` block. The examples in this section use the model from [A minimal example](#a-minimal-example), with its memory replaced by this one:

```shape
memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "The sync library sends autosaves out of order, so keep the sort."
  who {
    owner EditorTeam
  }
  when {
    review_by "2026-08-18"
  }
}
```

A `review_by` value must be a real ISO `YYYY-MM-DD` calendar date. Any other value, such as `"next quarter"`, `"2026-8-18"`, or the impossible `"2026-02-30"`, fails every run with `invalid review_by`, so a review date can never be written in a form that is silently skipped. `invalid review_by` is not in the pinned release yet.

Freshness checking is off by default, and a valid `review_by` is then informational. A reference date turns it on:

- `--as-of YYYY-MM-DD` sets the reference date explicitly.
- `--strict-freshness` uses today's date in UTC. When both flags are given, `--as-of` wins. The CLI reads the clock; the checker only compares the date it receives.

A context is stale when its `review_by` is strictly before the reference date, so a review due on the reference date is still fresh. A context without `review_by` is never stale. An invalid `--as-of` value is a usage error with exit 2.

With a reference date, `shp check` fails on a stale context. `shp check --as-of 2026-09-01 shape/editor.shape` exits 1:

```text
error: stale design memory

memory MergeRefactorConstraint protects fn Editor.mergeAutosaves.
Its review_by date 2026-08-18 is before 2026-09-01.

Required:
  review the design memory and update review_by, or replace it with a reevaluation.

caused by:
  - shape/editor.shape: memory MergeRefactorConstraint
```

To clear the failure, review the context and move its `review_by` forward. The diagnostic's other suggestion does not work: a `reevaluation` does not affect freshness, and the context stays stale until its `review_by` is on or after the reference date. "protects" in the message names the context's target, not a `protects` block.

`shp obligations --as-of 2026-09-01` lists the same entry and exits 0:

```text
Open Shape Obligations

stale design memory:
  memory MergeRefactorConstraint review_by 2026-08-18 is before 2026-09-01
```

Prefer `--as-of` in CI, because a fixed date makes the result reproducible, and turn freshness enforcement on only when the team will act on the failures. [CLI Reference](/shapelang/reference/cli/) lists the flags for `shp check` and `shp obligations`.

## Inspecting design memory

Four commands report design memory for review. Each exits 0 whenever its input parses, so `shp check` remains the gate.

`shp decisions PATH` starts from a file instead of a declaration. It lists the functions and implementations that name the path, the memories, rationales, rules, and final forbids on them, their components and resources, each with its `Decision` line, and says for each memory and rationale whether `shp check --changed-files` will require a reevaluation when the file changes. Run it before editing a file, or with `--changed-files changed.txt` for a whole change. A path the model does not name is reported as model silence, which is not evidence either way. The command is not in the pinned release yet; use it once `shp --help` lists it. The [CLI Reference](/shapelang/reference/cli/#shp-decisions) shows its output.

`shp obligations` lists open obligations in groups: `missing context:`, `missing description:`, `guarded changes:`, `invalid reevaluations:`, and, with a reference date (`--as-of` or `--strict-freshness`), `stale design memory:`. `guarded changes:` lists only guards that a `change` entry fires: `shp obligations` takes no changed-file list, so a guard fired by an edit to `src/editor/merge.ts` or to an enforcing test is reported as an error only by `shp check --changed-files changed.txt`; `shp decisions` (above) says beforehand whether a file edit will fire it. For the model in [A minimal example](#a-minimal-example) before the memory was added:

```text
Open Shape Obligations

missing context:
  fn editor::Editor.mergeAutosaves requires RefactorConstraint<fn Editor.mergeAutosaves>
```

`shp memory` lists every `memory` and `rationale` grouped by target, with its type, `status`, `confidence`, `protects` entries, owner, `review_by`, `why`, and `summary`. It does not print guard clauses. It also lists every rule with its clauses, and marks a rule with no rationale or memory `no memory or rationale`. The rule listing, `why`, `summary`, and the single heading per target are not in the pinned release yet; the pinned release gives each context its own heading. For the model in [Rationale and memory](#rationale-and-memory):

```text
Memory Guards

fn Editor.mergeAutosaves
  memory MergeRefactorConstraint
  type: RefactorConstraint
  status: Explained
  confidence: High
  owner: EditorTeam
  summary: "The sync library sends autosaves out of order, so keep the sort."

  rationale MergeInline
  type: InlineRationale
  owner: EditorTeam
  why: CognitiveLocality
  summary: "Merge steps stay inline so reviewers can read the conflict rules in one place."
```

A `protects` entry `shape NAME` that the checker cannot detect is marked, because it does not narrow the guard (see [Narrowing a guard with protects](#narrowing-a-guard-with-protects)). With `protects { shape Persistent }` on `MergeRefactorConstraint`, its entry reads as follows; on a context with no reevaluation guard it reads `(label only; not checked)` instead:

```text
  protects: shape Persistent (label only; guard fires on any change)
```

`shp explain SYMBOL` shows one declaration. For a function, component, or resource it lists the shape traits (under `classifiers:` on a component and `traits:` on a resource), the required context, and, once a guard exists, the contexts that guard it under `memory guards:`. On a component it also lists, under `decisions on functions:`, the `Decision` line of each memory or rationale on one of its functions, and under `rules:` the rule clauses that bind the component (both not in the pinned release yet). Under `satisfied by:` it lists every rationale or memory that targets the declaration, whether or not its type and kind match; `shp check` and `shp obligations` decide whether the obligation is met. For the same model:

```text
editor::Editor.mergeAutosaves
  kind: function

  shape traits:
    PreserveInline
    RefactorSensitive

  required context:
    InlineRationale<fn Editor.mergeAutosaves>
    RefactorConstraint<fn Editor.mergeAutosaves>

  satisfied by:
    memory editor::MergeRefactorConstraint
    rationale editor::MergeInline
  effects:
    Read<Autosave>
```

When contexts guard the function, `memory guards:` quotes each one's summary (not in the pinned release yet; there, it lists the contexts without their summaries). With an `on_change` guard on both contexts:

```text
  memory guards:
    memory editor::MergeRefactorConstraint
      "The sync library sends autosaves out of order, so keep the sort."
    rationale editor::MergeInline
      "Merge steps stay inline so reviewers can read the conflict rules in one place."
```

`shp explain` on a `rationale` or `memory` prints its members, its guards, and the reevaluations that satisfy it, newest first. Its `why`, its `summary`, and the reevaluations are not in the pinned release yet. With the reevaluation `MergeRechecked` from [A guarded change](#a-guarded-change), `shp explain MergeRefactorConstraint` prints:

```text
editor::MergeRefactorConstraint
  kind: memory
  type: RefactorConstraint
  target: fn Editor.mergeAutosaves
  status: Explained
  confidence: High
  owner: EditorTeam
  summary: "The sync library sends autosaves out of order, so keep the sort."
  guards:
    on_change require ReEvaluation<Self>
  reevaluations:
    2026-06-02 Confirmed by EditorTeam (MergeRechecked): "Refactor keeps the sort the sync library needs."
```

A reevaluation, a rule, and a trait can be explained by name too; [CLI Reference](/shapelang/reference/cli/#shp-explain) shows each form. These lookups are not in the pinned release yet; there, `shp explain MergeRechecked` prints `No shape facts found for MergeRechecked.`
