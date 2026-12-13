---
title: Language syntax
description: Look up declaration forms, member order, names and constraints. Each example is a separate Shape file.
---

Each example stands alone. Save one as `shape/example.shape` and run
`shp check`. Save the [generated example](#effect-candidate) under
`shape/generated/ast/` instead. The file and test paths are illustrative.
Replace them before checking a change against your repository.

## Files and names

### File layout

```shape
module history.log

import shared.resources

resource Revision : AppendOnly
```

Put the optional `module` first, then imports, then declarations.
`shp fmt` sorts imports and groups declarations by kind and name.
All [loaded files](/shapelang/reference/cli/#file-discovery) form one model.

### Modules and references

Files without `module` share an unnamed module. Two modules can both
declare `Store`.

| Reference | How Shape resolves it |
| --- | --- |
| `history.log::Revision` | Directly in `history.log`, even without an import |
| `Revision` | In the current module first, then in imported modules |
| `Store.read` | A function in the named component |
| `history.log::Store.read` | A function in a specific module |

If two imports supply a name, qualify it. An import allows short names.
It neither loads files nor checks that its module exists. A local trait
or one declared in an unnamed module can shadow a prelude trait. It
must preserve the prelude's final forbids.

### Lexical rules

- Identifiers are case-sensitive. Start with an ASCII letter or `_`.
  Continue with letters, digits or `_`.
- Quote strings with single or double quotes. Backslash escapes the next
  character. Formatting uses double quotes.
- Whitespace separates tokens. End-of-line `//` and block `/* … */`
  comments are allowed. **Formatting removes comments.** Put lasting
  explanations in [design memory](#design-memory).

### Reserved keywords

Use these words only where the grammar expects them, including inside
module names. For example, `module history.evidence` fails to parse.
`module history.Evidence` is valid.

`add`, `allow`, `applies_to`, `approver`, `as`, `attest`, `binding`, `callbacks`, `calls`, `candidate`, `change`, `complete`, `component`, `confidence`, `conforms_to`, `connects`, `coordinated_call`, `decided_on`, `description`, `effect`, `effects`, `enforced_by`, `evidence`, `except`, `expects`, `expires`, `final`, `fingerprint`, `fn`, `forbid`, `grants`, `guards`, `has`, `hypercycle`, `implementation`, `import`, `kind`, `memory`, `modify`, `module`, `observed`, `on_change`, `or`, `outcome`, `over`, `owner`, `owns`, `path`, `paths`, `pin`, `policy`, `protects`, `provides`, `rationale`, `reason`, `reevaluation`, `relation`, `remove`, `require`, `require_changed`, `require_context`, `required`, `requires`, `resource`, `review_by`, `reviewer`, `role`, `roles`, `rule`, `satisfied_by`, `satisfies`, `sensitive`, `source`, `status`, `storage`, `summary`, `trait`, `transform`, `unknown`, `unsafe`, `when`, `when_changed`, `who`, `why`.

## Shared forms

### Effect terms

Write `Name` or `Name<Target>`. Effect names match literally. The target
is a resource, a trait parameter or the subject of a rule's `when`.
Only targeted entries in a complete summary require grants and undergo
final-forbid checks. See [the check order](/shapelang/concepts/effect-model/#check-order).

### Source references

Use `tag("path#symbol")`, for example `ts("src/log.ts#append")`.
Use the file alone when no stable symbol exists. `source`, `evidence`,
`observed` and `enforced_by` all take this form. Any identifier can be
a tag.

Coverage ignores the anchor and any line range. `--check-cited-paths`
checks that files exist. A valid citation alone tells you nothing
about what the code does. The [source checks](/shapelang/guides/analyzer/#gate)
use a limited set of operations and can use symbols to connect calls.

### Declaration targets

A context or `applies_to` target takes a kind and a name, such as
`fn Editor.merge`. The kinds are `fn`, `component`, `resource`,
`implementation`, `rule` and `relation`.

### Type parameters and bounds

Write `trait Name<T, U: Resource>`. For `require_context` use `Fn`,
`Component` or `Resource`. `Function` and an omitted bound mean `Fn`.
Bounds compare without regard to case. Use capitals to avoid reserved
words. A final-forbid rule accepts a condition trait with no parameter
or exactly one parameter bound to `Resource`.

### Dates and value types

| Value | Members |
| --- | --- |
| Identifier | `why`, `status`, `confidence`, `outcome`, `owner`, `reviewer`, `approver` |
| Quoted string | `summary`, `description`, `reason`, `expires`, `decided_on` |
| Quoted `YYYY-MM-DD` | `review_by` |

Shape always validates the calendar date in `review_by`.
[Freshness](/shapelang/reference/cli/#freshness) controls comparison
with a reference date. Shape treats `expires` and `decided_on` as text.

### Path globs

Use quoted repository-relative paths. `**/` matches zero or more
directories, `**` any characters including `/`, `*` any characters
except `/` and `?` one character. Braces and character classes have
no special meaning.

## Model declarations

### `resource`

```shape
module history

resource Revision : AppendOnly, Persistent {
  storage postgres.table("revisions")
}

resource RevisionLogAstAnchor {
  fingerprint ast.semantic_subtree_v1("sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
}
```

Both the comma-separated trait list and the body are optional.

- Repeat `storage provider.name("value")` for each location. Use the
  table name the code uses or a route such as `http.route("/stories/:id")`.
  Changing storage can affect source checks.
- Use one `fingerprint provider.name("value")` per provider. A relation
  can check it with `expects`, a candidate with `pin`.

`AppendOnly` forbids `HardDelete`, `Truncate` and `DropStorage`.
The prelude also supplies [marker traits](/shapelang/concepts/effect-model/#prelude-traits).

### `trait`

```shape
module history

trait NeedsBoundaryNote<T: Component> {
  require_context BoundaryNote<T> satisfied_by rationale
}

trait Sealed<T: Resource> {
  forbid final HardDelete<T>
  forbid final Truncate<T>
}

resource RevisionArchive : Sealed
```

A body is required and may be empty.

- `forbid final Effect<T>` protects each resource bearing the trait.
  Omitting the target also applies it to the bearer. A concrete target
  applies only when that resource bears the trait. Plain `forbid` fails.
- `require_context Type<T>` requires a matching rationale or memory.
  `T` must be a declared parameter. Add `satisfied_by rationale` or
  `satisfied_by memory` to restrict the kind. Join alternatives with `or`.
- `allow` and `require` accept effect patterns and carry no enforcement.

Put resource protections on the resource. Use a separate trait for a
component's review obligations.

### `component`

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
  grants Append<Revision>
  grants Read<Revision>
  fn appendRevision
    source ts("src/history/log.ts#appendRevision")
    effects complete {
      Append<Revision>
        evidence ts("src/history/log.ts#appendRevision")
    }
  fn listRevisions
    source ts("src/history/log.ts#listRevisions")
    effects complete {
      Read<Revision>
        evidence ts("src/history/log.ts#listRevisions")
    }
}
```

After `component Name` you can add `: Trait, Trait`. Inside the braces,
repeat `owns Resource`, `grants Effect<Resource>` and function summaries
as needed. Ownership is neither exclusive nor a grant. Each function name
must be unique in the component. Declare relations outside it.

### `fn`

Write the members in this order. Brackets mark optional parts.

```text
fn Name [: Trait, …]
  [source REF]
  [description [required] "TEXT"]
  [unsafe] effects complete { EFFECT [evidence REF] … }
  [requires EFFECT | reason "TEXT" | expires "TEXT"] …
```

```shape
module history

resource LegacyRevision

component RevisionLog {
  grants Import<LegacyRevision>
  fn importLegacyRevisions
    source ts("src/history/import.ts#importLegacyRevisions")
    description "Copies the legacy revision table into RevisionLog once."
    unsafe effects complete {
      Import<LegacyRevision>
        evidence ts("src/history/import.ts#importLegacyRevisions")
    }
    expires "2026-12-31"
    reason "One-off migration from the legacy store."
    requires MigrationWindow
}
```

Use one effects block. `effects complete {}` means no effects.
`effects unknown` takes the place of a complete block while drafting.
Strict checks reject unknowns in authored files. Each effect can carry
one `evidence` citation. Use `description required` to demand nonblank text.

`unsafe` requires a reason, expiry and at least one `requires` term.
It grants no permissions. If the component has implementations with
paths, a function's `source` must match at least one of them.

### `relation`

```shape
module editor

resource Revision

component Editor {
}

component RevisionLog {
}

relation EditorCallsLog {
  kind calls
  connects Editor -> RevisionLog
  roles { Editor as caller, RevisionLog as callee }
}

relation RevisionWritePath {
  kind coordinated_call
  connects Editor -> RevisionLog -> Revision
  summary "Editor writes revisions only through RevisionLog."
}
```

Give one `kind` and one `connects` with at least two distinct components
or resources. The kind determines the connection and traversal.

| Kind | Connection |
| --- | --- |
| `calls`, `callbacks` | Ordered pair `A -> B` |
| `provides` | `Component -> Resource` |
| `coordinated_call` | Ordered chain `A -> B -> …` |
| Custom identifier | Ordered chain or unordered `{ A, B, … }` |

Optionally add a `summary`, one `roles` block mapping each named endpoint
at most once, and expectations such as
`expects Revision fingerprint ast.semantic_subtree_v1("…")`.
Each expectation must refer to a connected resource. See
[which steps each kind produces](/shapelang/concepts/relations/#kinds-and-traversal).

### `rule`

```shape
module publishing

resource PrivateDraft

resource StoryEndpoint

component Feed {
}

component Publisher {
}

rule NoDraftPurge {
  forbid final HardDelete<T>
  when T has PII
  when T has Persistent
}

rule NoDraftRoute {
  forbid path Feed -> PrivateDraft over calls or provides
}

rule NoRuntimeCycle {
  forbid hypercycle over calls or callbacks
}

rule publisher_only_story_endpoint {
  forbid provides StoryEndpoint except Publisher
}
```

A rule has no type parameters. Its clauses may repeat.

- Pair `forbid final Effect<T>` with one or more `when T has Trait`
  clauses. All conditions must hold for the same subject.
- `forbid provides Resource` excludes every provider. Add `except Component`
  to permit one.
- `forbid path A -> B over Kind` requires distinct endpoints and at least
  one kind. Paths over `provides` can include declared effects.
- `forbid hypercycle` rejects directed cycles. Add `over Kind` to restrict it.

Join kinds with `or`. Only the four built-in kinds have directed steps.
[Source observations](/shapelang/guides/analyzer/#source-relations) can
add steps for a change check.

### `implementation`

```shape
module history

component RevisionLog {
}

implementation RevisionLogImpl {
  paths {
    "src/history/**/*.ts"
  }
  conforms_to RevisionLog
  on_change require shape_update
}
```

All three members are optional. `paths` contains quoted globs.
`conforms_to` maps the code to a declared component.
`on_change require shape_update` turns on [coverage](/shapelang/guides/keep-model-current/#governed-paths)
for those paths. No other requirement name is supported here.

## Change-set declarations

### `binding`

```shape
module repo

binding CheckerDocs {
  when_changed paths {
    "packages/shp-checker/src/checker/**/*.ts"
  }
  require_changed paths {
    "docs-site/src/content/docs/reference/diagnostics.md"
  }
  allow attest docs_not_needed
}
```

Repeat `when_changed paths`, `require_changed paths` and `allow attest` as
needed. A trigger requires at least one matching change or a permitted
attestation for each triggering file. Use `shp check --since` with a
target branch or `shp check --changed-files` with a list to
[check bindings](/shapelang/guides/keep-model-current/#bindings).

### `attest`

```shape
module repo

attest docs_not_needed {
  source ts("packages/shp-checker/src/checker/rules.ts")
  reason "Internal extraction only. Documented behaviour is unchanged."
}

attest no_shape_change {
  source ts("src/history/log.ts")
  reason "Renamed a local variable. The architecture is unchanged."
}
```

Use an identifier for the kind, then `source` and a nonblank `reason`
in that order. Coverage accepts `no_shape_change`. A binding chooses
its own kinds. Cite the exact file and give a [current reason](/shapelang/guides/keep-model-current/#what-counts-as-covered-and-current).
A guard requires a separate review.

### `change`

```shape
module editor

resource Autosave

component Editor {
  grants Read<Autosave>
  fn mergeAutosaves
    effects complete {
      Read<Autosave>
    }
}

change RefactorMerge {
  modify fn Editor.mergeAutosaves
    transform ExtractHelper
    source ts("src/editor/autosave.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
}
```

Shape applies these entries after loading ordinary declarations. They
remain active as long as the block is loaded.

| Entry | Form |
| --- | --- |
| New function | `add fn Component.name` followed by the rest of a function summary |
| Replacement function | `modify fn Component.name` with a full summary and optional `transform Label, Label` after traits and before source |
| Function removal | `remove fn Component.name` |
| New or replacement declaration | `add` or `modify` followed by a full declaration |
| Declaration removal | `remove Kind Name` |

Function targets can include a module, as in `editor::Editor.mergeAutosaves`.
The declaration forms accept resources, traits, components, relations,
implementations, bindings and rules. Attestations accept `add` and `modify`.

Use one entry per target. Replacing a component also replaces its
functions. Restate any trait, source or description you intend to keep.
Use `modify` for an existing function. A `modify` or `remove` must have a
target and cannot change a prelude trait. See [change errors](/shapelang/reference/diagnostics/#error-invalid-change).

## Design memory

### `rationale`

```shape
module editor

resource Autosave

component Editor {
  grants Read<Autosave>
  fn mergeAutosaves : PreserveInline
    effects complete {
      Read<Autosave>
    }
}

rationale AutosaveInline : InlineRationale<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  why CognitiveLocality
  summary "Branches stay inline so the merge order is reviewable."
  evidence test("editor/autosave.test.ts")
}
```

Write `rationale Name : Type<KIND Target>` and a body. `why` takes an
identifier. Use `summary` for the reason in the author's own words.
Both rationale and memory accept these optional members.

| Member | Purpose |
| --- | --- |
| `applies_to KIND Target` | Restates the same target as the type |
| `summary "TEXT"` | Explains the decision to a reader |
| `evidence REF` | Cites supporting material, repeatable |
| `enforced_by test("path#title")` | Links an enforcing test, fixture or helper to review, repeatable |
| `who`, `when`, `protects`, `guards` | Name an owner, set a review date or control when review is required |

### `memory`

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
  observed ts("src/editor/merge.ts#mergeAutosaves")
}
```

`memory Name : Type<KIND Target>` accepts the shared members above.
It also accepts `status`, `confidence`, a `sensitive` marker and
`observed REF` citations. Only a rationale takes `why`.
See [how to choose between them](/shapelang/concepts/design-memory/#rationale-and-memory).

### Guard blocks

```shape
module editor

component Editor {
  fn mergeAutosaves : PreserveInline
    description "Branches stay inline so the merge order is reviewable."
    effects complete {
    }
}

rationale AutosaveInline : InlineRationale<fn Editor.mergeAutosaves> {
  who {
    owner EditorTeam
  }
  when {
    review_by "2026-08-18"
  }
  protects {
    description,
    shape PreserveInline
  }
  guards {
    forbid transform ExtractHelper
    on_change require ReEvaluation<Self>
  }
}
```

- `who` takes one `owner` and `when` takes one `review_by`.
- In `protects`, separate properties with commas. A list confined to
  detectable properties narrows the guard to those losses.
- In `guards`, `on_change require ReEvaluation<Self>` requests review.
  `ReEvaluation` alone also works. Other requirement names have no effect.
- `forbid transform Label` fires on a `modify fn` with that transform.

A guard can apply to a change entry, a source file or an enforcing test.
See [when a guard fires](/shapelang/concepts/design-memory/#when-a-guard-fires).

### `reevaluation`

```shape
module editor

component Editor {
  fn mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
    }
}

role EditorTeam

role Security

policy RequireApprover {
  require approver
}

memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  sensitive
  guards {
    on_change require ReEvaluation<Self>
  }
}

reevaluation MergeRechecked {
  satisfies memory editor::MergeRefactorConstraint
  outcome Confirmed
  summary "Refactor keeps the sort the sync library needs."
  reviewer EditorTeam
  approver Security
  decided_on "2026-06-02"
  evidence test("editor/out-of-order-autosaves.test.ts")
}
```

Give `satisfies memory Name` or `satisfies rationale Name`, an `outcome`,
a nonblank `summary`, at least one `evidence` citation, a `reviewer`
and `decided_on`. Include an `approver` where policy requires one.
Reviewers need to verify the evidence and outcome. For a fresh review,
explain this change in a new summary.

### `role` and `policy`

```shape
module editor

role EditorTeam

policy RequireApprover {
  require approver
}
```

Once a role exists, reviewers and approvers must name declared roles.
Names match across modules by local name. A policy containing
`require approver` makes an approver mandatory for reviews of memories
marked `sensitive`.

## Generated forms

All files in `shape/generated/ast/` are generated regardless of module
name. They may contain resources, components, relations, effect candidates,
implementations without `on_change` and empty traits with non-prelude names.
Keep decisions in authored files.

### `effect candidate`

```shape
module shape.generated.ast.src.history.log

resource Revision

resource RevisionLogAppendRevisionAstAnchor {
  fingerprint ast.semantic_subtree_v1("sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
}

component RevisionLog {
  fn appendRevision
    source ts("src/history/log.ts#RevisionLog.appendRevision")
    effects unknown
}

effect candidate AppendRevisionCandidate {
  fn RevisionLog.appendRevision
  effect Append<Revision>
  source ts("src/history/log.ts#RevisionLog.appendRevision")
  confidence low
  pin RevisionLogAppendRevisionAstAnchor fingerprint ast.semantic_subtree_v1("sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
}
```

Supply exactly one `fn`, `effect`, `source`, `confidence` and `pin`.
The pin must match a resource fingerprint. A candidate is a suggestion.
[Review it](/shapelang/guides/ast-drafts/#promote-and-pin-reviewed-claims)
before adding it to a complete function summary.
