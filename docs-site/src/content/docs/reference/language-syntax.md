---
title: Language Syntax
description: Lookup for every Shape declaration form, with a minimal parseable example, its members, and the constraints the checker enforces.
---

Each entry gives a minimal example that parses and passes `shp check` (the `effect candidate` example only under `shape/generated/ast/`), a table of its members, and the constraints that the parser or the checker enforces, linked to the diagnostic each one produces. What the declarations mean is explained on the concept pages that the entries link to. The examples are in the canonical form that `shp fmt` writes.

## Files and names

### File layout

```shape
module history.log

import shared.resources

resource Revision : AppendOnly
```

A file holds an optional `module` line, then any number of `import` lines, then declarations. An `import` after a declaration is a parse error. `shp fmt` sorts imports, and sorts declarations by kind and then by name. Every `.shape` file the checker loads belongs to one Shape model; which files those are is set by [file discovery](/shapelang/reference/cli/#file-discovery).

### Modules and references

A module name is a dotted path of identifiers, such as `history.log`. Every declaration belongs to its file's module, so two modules can both declare `Store`. Files without a `module` line share one unnamed module.

References are resolved in this order:

1. A qualified reference, `history.log::Revision`, names that module's declaration directly. The module need not be imported.
2. An unqualified reference resolves to a declaration in the referencing module first.
3. Otherwise it resolves to the one imported module that declares the name. Two or more matches are [`ambiguous <kind>`](/shapelang/reference/diagnostics/#error-ambiguous-kind), and none is [`unknown <kind>`](/shapelang/reference/diagnostics/#error-unknown-kind).

An unqualified prelude trait name, such as `AppendOnly`, resolves to the prelude unless the referencing module, or a file with no `module` line, declares a trait with that name, which then shadows the prelude trait. An `import` only enables unqualified references; importing a module that no file declares is not an error. A function is referenced as `Component.fn` or `module::Component.fn`.

### Lexical rules

- **Identifiers** match `[_a-zA-Z][\w_]*`: a letter or underscore, then letters, digits, or underscores. They are case-sensitive.
- **Strings** are single- or double-quoted, and a backslash escapes the next character. `shp fmt` rewrites them with double quotes.
- **Comments** are `// …` to the end of the line, or `/* … */`. `shp fmt` drops both.
- **Whitespace**, including newlines, only separates tokens.

### Reserved keywords

Every keyword of the grammar is reserved and cannot be used as an identifier, including as a module path segment: `module experiment.evidence` is a parse error. Keywords are lowercase, so capitalized forms such as `Summary` are ordinary identifiers. The 84 keywords are:

`add`, `allow`, `applies_to`, `approver`, `as`, `attest`, `binding`, `callbacks`, `calls`, `candidate`, `change`, `complete`, `component`, `confidence`, `conforms_to`, `connects`, `coordinated_call`, `decided_on`, `description`, `effect`, `effects`, `enforced_by`, `evidence`, `except`, `expects`, `expires`, `final`, `fingerprint`, `fn`, `forbid`, `grants`, `guards`, `has`, `hypercycle`, `implementation`, `import`, `kind`, `memory`, `modify`, `module`, `observed`, `on_change`, `or`, `outcome`, `over`, `owner`, `owns`, `path`, `paths`, `pin`, `policy`, `protects`, `provides`, `rationale`, `reason`, `reevaluation`, `relation`, `remove`, `require`, `require_changed`, `require_context`, `required`, `requires`, `resource`, `review_by`, `reviewer`, `role`, `roles`, `rule`, `satisfied_by`, `satisfies`, `sensitive`, `source`, `status`, `storage`, `summary`, `trait`, `transform`, `unknown`, `unsafe`, `when`, `when_changed`, `who`, `why`.

A few positions accept specific keywords as values: `kind` and `over` accept `calls`, `callbacks`, `provides`, and `coordinated_call`; a `protects` entry accepts `description`; `satisfies` and `satisfied_by` accept `memory` and `rationale`; and a declaration target accepts its kind keyword.

## Shared forms

### Effect terms

An effect term is `Name` or `Name<Target>`. It appears in effect entries, `grants`, `requires`, trait `allow`, `forbid`, and `require` members, rule `forbid` members, and an `effect candidate`'s `effect`.

- `Name` is any identifier and is matched literally; the checker gives no effect name a built-in meaning. The editor completes the prelude names `Read`, `Append`, `Update`, `Redact`, `LogicalDelete`, `HardDelete`, `Truncate`, `DropStorage`, `Export`, and `Import`, and the prelude `AppendOnly` trait forbids three of them.
- `Target` is a resource reference; inside a trait it may be a type parameter, and inside a rule the `when` subject. In an effect entry it must name a declared resource, otherwise [`unknown resource`](/shapelang/reference/diagnostics/#error-unknown-kind).
- An effect entry without a target skips both the final-forbid check and the grant check.

The check order is explained in [Effect Model](/shapelang/concepts/effect-model/).

### Source references

A source reference is `tag("path#symbol")`. It follows `source` (in functions, attestations, and effect candidates), `evidence`, `observed`, and `enforced_by`.

- The tag, such as `ts`, `rust`, `md`, or `test`, is any identifier and is never validated.
- The checker neither opens the path nor validates the anchor.
- For coverage matching it drops the `#anchor` and any `:line` or `:line-line` suffix.
- Prefer a `#symbol` anchor, use a file-only reference when no stable symbol exists, and avoid line numbers.

### Declaration targets

A target is `KIND Name`, where `KIND` is `fn`, `component`, `resource`, `implementation`, `rule`, or `relation`. Targets appear in context types (`RefactorConstraint<fn Editor.mergeAutosaves>`) and in `applies_to`.

### Type parameters and bounds

A trait may declare type parameters: `<T>` or `<T: Bound>`, separated by commas.

- `require_context` uses the bound to choose the target kind: `Fn` or `Function` for functions, `Component`, or `Resource`. An unbound parameter targets functions.
- A rule's `when … has` trait must have no type parameter, or exactly one bounded by `Resource`.
- Bounds are compared case-insensitively, but `fn`, `component`, and `resource` are keywords, so write `Fn`, `Component`, and `Resource`.
- Any other bound parses and is rejected only where one of these uses applies ([`invalid require_context`](/shapelang/reference/diagnostics/#error-invalid-require_context), [`invalid rule`](/shapelang/reference/diagnostics/#error-invalid-rule)).

### Dates and value types

`review_by` and `decided_on` are strings. `review_by` must be a real ISO `YYYY-MM-DD` calendar date on every run; any other value, such as `"next quarter"` or `"2026-02-30"`, fails with [`invalid review_by`](/shapelang/reference/diagnostics/#error-invalid-review_by) (not in the pinned release yet). It is compared with today's date only when freshness is on ([Freshness](/shapelang/reference/cli/#freshness)). `decided_on` (required on `reevaluation`) and `expires` (required on `unsafe` functions) are never parsed as dates.

`why`, `status`, `confidence`, `outcome`, `owner`, `reviewer`, and `approver` take a single identifier, so `status "Unexplained"` is a parse error. `summary`, `description`, `reason`, `expires`, `review_by`, and `decided_on` take a string.

### Path globs

The `paths` blocks of `implementation` and `binding` hold quoted globs, matched against repository-relative paths:

- `**/` matches zero or more directories, and `**` elsewhere matches any characters, including `/`.
- `*` matches any characters except `/`.
- `?` matches any single character.
- Braces and character classes are not supported.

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

| Member | Required | Form | Notes |
| --- | --- | --- | --- |
| Name | Yes | `resource Name` | Unique per module ([`duplicate resource`](/shapelang/reference/diagnostics/#error-duplicate-kind)). |
| Traits | No | `: Trait, Trait` | Each must resolve ([`unknown trait`](/shapelang/reference/diagnostics/#error-unknown-kind)). |
| Body | No | `{ … }` | Holds the two members below. |
| `storage` | No | `storage provider.name("value")` | Repeatable. Names the table or route that holds the resource, such as `postgres.table("revisions")`. Plain `shp check` does not read it; `shp analyze` compares source table names with it. `shp check --check-source-effects` matches a delete, truncate, or drop in changed code to a resource by this value, or failing that by the resource's name ignoring case, with no plural forms, so give a protected resource a `storage` value that names the table its code uses. Under `--check-loosening`, removing or changing a value is a [`rule loosening`](/shapelang/reference/diagnostics/#error-rule-loosening) when that silences an error, and a new resource on the storage of a resource that a rule names or a final forbid protects is a [`decision edit`](/shapelang/reference/diagnostics/#error-decision-edit). `--check-source-effects` and these two `--check-loosening` reports are not in the pinned release yet. |
| `fingerprint` | No | `fingerprint provider.name("value")` | One per provider ([`duplicate fingerprint`](/shapelang/reference/diagnostics/#error-duplicate-fingerprint)). Read by `expects` and `pin`. |

The prelude supplies the resource traits `AppendOnly`, whose only members are final forbids of `HardDelete<T>`, `Truncate<T>`, and `DropStorage<T>`, and the markers `Persistent`, `Ephemeral`, `PII`, `Secret`, `Public`, `External`, and `Internal`, which have no members. See [Effect Model](/shapelang/concepts/effect-model/).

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

| Member | Checked | Form | Notes |
| --- | --- | --- | --- |
| Name and type parameters | — | `trait Name<T: Bound, …>` | Required name; parameters optional. Unique per module. |
| `forbid final` | Yes | `forbid final Effect<T>` | A final forbid on every resource that bears the trait. A target of `<T>` or no target applies to the bearing resource; a concrete resource target takes effect only when that resource itself bears the trait, and must be declared. |
| `require_context` | Yes | `require_context Type<T> [satisfied_by rationale or memory]` | A context obligation on every bearer of the parameter's target kind. `T` must be a declared parameter ([`invalid require_context`](/shapelang/reference/diagnostics/#error-invalid-require_context)). Without `satisfied_by`, either kind satisfies it. |
| `allow`, `require` | No | `allow Effect<T>` | Parsed and formatted, but not enforced. |
| `forbid` | Rejected | `forbid Effect<T>` | A plain `forbid` fails with [`invalid trait`](/shapelang/reference/diagnostics/#error-invalid-trait); write `forbid final`, or remove it if the decision's owner agrees. |

Only `forbid final` and `require_context` affect checking. A plain `forbid` reads as a protection but would reject nothing, so the checker rejects it; `require` does not demand an effect, and `allow` grants nothing; grants come only from a component's `grants`. A trait with final forbids is a resource trait: naming it as a component's or a function's shape trait fails with [`invalid trait application`](/shapelang/reference/diagnostics/#error-invalid-trait-application), because the forbids apply only to a resource that bears the trait, and so does a trait with a `Resource`-bound parameter. A trait declared with a prelude trait's name shadows the prelude trait within its module, or, in a file with no `module` line, in every module that does not declare its own, and must restate each of its final forbids ([`weakened prelude trait`](/shapelang/reference/diagnostics/#error-weakened-prelude-trait)). `invalid trait`, `invalid trait application`, and `weakened prelude trait` are not in the pinned release yet; there, a plain `forbid` and a resource trait on a component or function are accepted and do nothing. Final forbids are explained in [Effect Model](/shapelang/concepts/effect-model/), and context obligations in [Design Memory](/shapelang/concepts/design-memory/).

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

| Member | Required | Form | Notes |
| --- | --- | --- | --- |
| Name | Yes | `component Name` | Unique per module. |
| Shape traits | No | `: Trait, Trait` | Each must resolve. The prelude shape traits that apply to components are `RefactorSensitive`, `NonIdiomatic`, and `TestOnly`. A resource trait, one with final forbids or a `Resource`-bound parameter, fails with [`invalid trait application`](/shapelang/reference/diagnostics/#error-invalid-trait-application) (not in the pinned release yet). |
| `owns` | No | `owns Resource` | Repeatable. The resource must be declared; `owns` has no other effect on checking. |
| `grants` | No | `grants Effect<Resource>` | Repeatable. Matches an effect entry only with the same name and target. The target is not name-checked. |
| `fn` | No | See [`fn`](#fn) | Repeatable. |

A component body holds only these members. Structural links between components and resources are top-level [`relation`](#relation) declarations; see [Relations and Graph Rules](/shapelang/concepts/relations/).

### `fn`

A function summary lives inside a component, and its members come in this fixed order:

```text
fn NAME [: Trait, …]
  [source REF]
  [description [required] "TEXT"]
  [unsafe] effects complete { EFFECT [evidence REF] … } | effects unknown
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

| Member | Required | Form | Notes |
| --- | --- | --- | --- |
| Name | Yes | `fn name` | Unique within its component; a second `fn` with the same name fails with [`duplicate fn`](/shapelang/reference/diagnostics/#error-duplicate-kind), and the first is kept (not in the pinned release yet). |
| Shape traits | No | `: Trait, Trait` | Each must resolve. A resource trait fails with [`invalid trait application`](/shapelang/reference/diagnostics/#error-invalid-trait-application), as on a component (not in the pinned release yet). |
| `source` | No | `source REF` | At most one. Counts toward coverage. When an implementation that conforms to the component lists paths, the source file must match one of them ([`function outside its implementation`](/shapelang/reference/diagnostics/#error-function-outside-its-implementation), not in the pinned release yet), so a function cannot borrow another component's grants. Required on a function that a `rationale` or `memory` guards with `on_change require ReEvaluation`, unless its `protects` block lists only `description` or `shape` entries that name a trait the model has, built-in or declared; without it, editing the function's code could never fire the guard ([`guarded function has no source`](/shapelang/reference/diagnostics/#error-guarded-function-has-no-source), not in the pinned release yet). |
| `description` | No | `description "TEXT"` or `description required "TEXT"` | `description required ""` and a `RequiresDescription` trait without text fail ([`missing required description`](/shapelang/reference/diagnostics/#error-missing-required-description)). |
| `unsafe` | No | `unsafe` before `effects` | Requires `reason`, `expires`, and at least one `requires` ([`unsafe effects missing policy metadata`](/shapelang/reference/diagnostics/#error-unsafe-effects-missing-policy-metadata)). |
| Effects | Yes | `effects complete { … }` or `effects unknown` | Exactly one. Strict checking rejects `effects unknown` in authored modules ([`unknown effects`](/shapelang/reference/diagnostics/#error-unknown-effects)). `effects complete {}` claims no effects. |
| Effect entry | No | `Effect<Resource>` then optional `evidence REF` | At most one `evidence` per entry, which counts toward coverage. |
| `requires` | Only with `unsafe` | `requires Capability` | Repeatable. The capability is any effect term and is not name-checked. |
| `reason` | Only with `unsafe` | `reason "TEXT"` | |
| `expires` | Only with `unsafe` | `expires "TEXT"` | Not parsed as a date. |

Out-of-order members, a missing effects block, and two effects blocks are parse errors. `shp fmt` prints `unsafe` on the effects line, sorts effect entries, and sorts the trailing members by their text. What complete and unknown summaries claim is explained in [Effect Model](/shapelang/concepts/effect-model/).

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

| Member | Required | Form | Notes |
| --- | --- | --- | --- |
| Name | Yes | `relation Name` | Unique per module. |
| `kind` | Yes | `kind KIND` | Once. |
| `connects` | Yes | `connects A -> B [-> …]` (ordered) or `connects { A, B, … }` (unordered) | Once. At least two endpoints, enforced by the parser. Endpoints are distinct components or resources. |
| `roles` | No | `roles { A as role, … }` | Once. Each name is a `connects` endpoint with at most one role. |
| `expects` | No | `expects Endpoint fingerprint provider.name("value")` | Repeatable. Pins a resource endpoint's fingerprint. |
| `summary` | No | `summary "TEXT"` | Once. Printed by `shp graph` and `shp explain`. |

The prelude kinds constrain `connects`:

| Kind | Endpoints |
| --- | --- |
| `calls`, `callbacks` | Exactly two, ordered `A -> B`. |
| `provides` | Exactly two, ordered, from a component to a resource. |
| `coordinated_call` | Two or more, ordered. |
| Any other identifier | Any number, in either form. |

An `expects` endpoint must be one of the relation's `connects` endpoints and must be a resource, otherwise [`invalid relation`](/shapelang/reference/diagnostics/#error-invalid-relation). When that resource lacks the provider's fingerprint, or its value differs, the result is [`stale fingerprint expectation`](/shapelang/reference/diagnostics/#error-stale-fingerprint-expectation). Every malformed relation is reported as `invalid relation`, with the reasons listed in its entry. How kinds become traversal steps is explained in [Relations and Graph Rules](/shapelang/concepts/relations/).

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

A rule header takes no type parameters. Every member is optional and repeatable:

| Member | Form | Notes |
| --- | --- | --- |
| `when` | `when T has Trait` | Binds the subject `T` for final forbids. Repeated clauses on one subject are a conjunction. The trait must resolve. In rules with `forbid final`, it must also have no type parameter or one `Resource`-bound parameter, and only one subject may be bound. |
| `forbid final` | `forbid final Effect<T>` | A final forbid on every resource that has all the `when` traits. Needs exactly one subject. |
| `forbid` | `forbid Effect<T>` | Rejected as [`invalid rule`](/shapelang/reference/diagnostics/#error-invalid-rule): a plain `forbid` would reject nothing. Write `forbid final`. Not in the pinned release yet; there, a plain `forbid` is accepted and does nothing. |
| `forbid provides` | `forbid provides Resource [except Component]` | Rejects every `provides` relation for the resource from a provider other than the `except` component, or from any provider without `except`. |
| `forbid hypercycle` | `forbid hypercycle [over KIND or KIND …]` | Rejects a directed cycle among relations of the listed kinds, or of every kind without `over`. Only the four prelude kinds contribute steps, so `over` must list only `calls`, `callbacks`, `provides`, or `coordinated_call` (not in the pinned release yet; there, another kind is accepted and adds no steps). |
| `forbid path` | `forbid path Source -> Target over KIND [or KIND …]` | `over` is required. The endpoints are distinct and the kinds must be `calls`, `callbacks`, `provides`, or `coordinated_call`. Over `provides`, a component's declared complete effect on a resource is also a step (not in the pinned release yet; there, the path follows relations only). |

A rule that breaks these constraints is reported as [`invalid rule`](/shapelang/reference/diagnostics/#error-invalid-rule). Only the offending part goes inert: an invalid final-forbid set derives no forbid and an invalid `forbid path` or `forbid hypercycle` clause is not evaluated; the rule's other clauses still run. What each clause rejects is explained in [Relations and Graph Rules](/shapelang/concepts/relations/) and, for final forbids, [Effect Model](/shapelang/concepts/effect-model/).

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

| Member | Required | Form | Notes |
| --- | --- | --- | --- |
| Name | Yes | `implementation Name` | Not checked for duplicates. |
| `paths` | No | `paths { "glob" … }` | Repeatable. See [path globs](#path-globs). |
| `conforms_to` | No | `conforms_to Component` | The component must be declared. Coverage never reads it. With `paths`, every non-generated function of the component whose `source` names a file must name one under these paths, or under another conforming implementation's ([`function outside its implementation`](/shapelang/reference/diagnostics/#error-function-outside-its-implementation), not in the pinned release yet). |
| `on_change` | No | `on_change require shape_update` | `shape_update` is the only supported requirement; any other identifier is rejected with `invalid implementation`, so a typo cannot silently ungovern the paths. |

An implementation with `on_change require shape_update` makes its paths governed. How a changed governed path is covered is described in [Keep the Model Current](/shapelang/guides/keep-model-current/).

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

| Member | Required | Form | Notes |
| --- | --- | --- | --- |
| Name | Yes | `binding Name` | Unique per module. |
| `when_changed` | No | `when_changed paths { "glob" … }` | Repeatable. Without it the binding never triggers. |
| `require_changed` | No | `require_changed paths { "glob" … }` | Repeatable. |
| `allow attest` | No | `allow attest KIND` | Repeatable. Without it, an attestation cannot satisfy the binding. |

Only `shp check --changed-files` enforces bindings. The rule for a satisfied binding is in [Keep the Model Current](/shapelang/guides/keep-model-current/).

### `attest`

```shape
module repo

attest docs_not_needed {
  source ts("packages/shp-checker/src/checker/rules.ts")
  reason "Internal extraction only; no documented behaviour changed."
}

attest no_shape_change {
  source ts("src/history/log.ts")
  reason "Renamed a local variable; the architecture is unchanged."
}
```

An attestation is `attest KIND { source REF reason "TEXT" }`. Both members are required, in that order, and the declaration has no name. `KIND` is any identifier: coverage accepts only `no_shape_change`, and a binding accepts the kinds its `allow attest` lists. An attestation counts only when its `source` path equals the changed path, ignoring anchor and line suffixes, its `reason` is not empty, and it is current: with a base model (`--base-ref` or `--base-model`), its kind, path, and reason are new relative to the base; without one, its own `.shape` file is in the changed-file list. An attestation never satisfies a guard. See [Keep the Model Current](/shapelang/guides/keep-model-current/).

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

A `change` block holds any number of entries:

| Entry | Form | Notes |
| --- | --- | --- |
| `add fn` | `add fn Component.fn …` | The full function members, as in [`fn`](#fn). The function must be new; for an existing one, use `modify fn` ([`invalid change`](/shapelang/reference/diagnostics/#error-invalid-change)). |
| `modify fn` | `modify fn Component.fn [: Trait, …] [transform Label, …] …` | Restates the complete function. Shape traits or a description it omits count as removed. `transform` goes after the shape traits and before `source`. |
| `remove fn` | `remove fn Component.fn` | |
| `add` | `add DECLARATION` | A `resource`, `trait`, `component`, `relation`, `implementation`, `binding`, `attest`, or `rule` declaration. |
| `modify` | `modify DECLARATION` | The same kinds. Replaces the declaration with the same name; `modify attest` adds the attestation, as `add` does. |
| `remove` | `remove KIND Name` | `resource`, `trait`, `component`, `relation`, `implementation`, `binding`, or `rule`. A prelude trait cannot be removed or modified ([`invalid change`](/shapelang/reference/diagnostics/#error-invalid-change)). |

A `modify` or `remove` entry, including `modify fn` and `remove fn`, must name a declaration that exists; a misspelled or missing target fails with [`invalid change`](/shapelang/reference/diagnostics/#error-invalid-change) and the entry is not applied, so a typo in `remove rule` leaves the rule in force and says so. Use `add` for a new declaration. The missing-target check is not in the pinned release yet; there, check `modify` and `remove` names by hand.

The checker applies `change` blocks after every ordinary declaration, entry by entry, and checks the resulting model. A function target is `Component.fn` or `module::Component.fn`; for `add fn` and `modify fn`, the component must be declared ([`unknown component`](/shapelang/reference/diagnostics/#error-unknown-kind)). `modify` and `remove` entries on a `fn`, `component`, `resource`, `relation`, `rule`, or `implementation` are the change entries that trigger guards ([`guarded shape changed`](/shapelang/reference/diagnostics/#error-guarded-shape-changed)); with a base model, an entry new in this change is cleared only by a reevaluation written for this change, one whose `summary` no base reevaluation has (not in the pinned release yet; there, any valid reevaluation clears every `change` entry). A change entry is one of three guard triggers: with `--changed-files`, an edit to a guarded function's `source` file, at the head or the base, and an edit to a test the guarding context lists in `enforced_by` fire guards too ([`guarded source changed`](/shapelang/reference/diagnostics/#error-guarded-source-changed); the base `source` and `enforced_by` triggers are not in the pinned release yet). Editing a guarded declaration itself in place, with no `change` entry, fires nothing. A `modify component` or `remove component` entry also triggers the guards of each function of the component that it rewrites or drops; a function it restates unchanged triggers nothing. Give each target at most one entry across all `change` blocks: two entries for one target fail with [`conflicting change`](/shapelang/reference/diagnostics/#error-conflicting-change), and none is applied. A component entry counts as an entry for each of its functions, so it also conflicts with an `add fn`, `modify fn`, or `remove fn` entry on that component. The result therefore never depends on file order or on how [`shp fmt`](/shapelang/reference/cli/#shp-fmt) sorts entries. The component-entry guards, `conflicting change`, and `invalid change` are not in the pinned release yet; there, give each target at most one entry yourself, since the entry applied last wins. Guards and reevaluation are explained in [Design Memory](/shapelang/concepts/design-memory/).

## Design memory

`rationale` and `memory` attach typed context to a declaration target. Their headers name a context type and its target, and both accept the grouped guard blocks described below. What they mean is explained in [Design Memory](/shapelang/concepts/design-memory/).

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

| Member | Required | Form | Notes |
| --- | --- | --- | --- |
| Header | Yes | `rationale Name : ContextType<KIND Target>` | Unique per module. The target must exist ([`invalid context target`](/shapelang/reference/diagnostics/#error-invalid-context-target)). Any context type name parses. |
| `applies_to` | No | `applies_to KIND Target` | Defaults to the header's target; when present, it must be identical ([`context target mismatch`](/shapelang/reference/diagnostics/#error-context-target-mismatch)). |
| `why` | No | `why Identifier` | Not interpreted. Not in the pinned release yet: `shp explain`, `shp memory`, and the `Decision` line of a forbid, guard, rule loosening, or decision edit error about the target quote it, and `--check-loosening` reports a changed value as a [`decision edit`](/shapelang/reference/diagnostics/#error-decision-edit). |
| `summary` | No | `summary "TEXT"` | Not interpreted. Quoted and reported like `why` (not in the pinned release yet). |
| `evidence` | No | `evidence REF` | Repeatable. |
| `enforced_by` | No | `enforced_by test("PATH[#title]")` | Repeatable; not in the pinned release yet, so use it once `shp check --help` mentions `enforced_by`. A test that enforces the decision, or a fixture or helper file it reads, with any source reference tag: with an `on_change require ReEvaluation` guard, editing it fires the guard like editing the guarded code. See [Tests that enforce a decision](/shapelang/concepts/design-memory/#tests-that-enforce-a-decision). |
| Guard blocks | No | `protects`, `guards`, `who`, `when` | See [guard blocks](#guard-blocks). |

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
  observed ts("src/editor/autosave.ts#mergeAutosaves")
}
```

`memory` accepts the `rationale` members except `why`, plus:

| Member | Required | Form | Notes |
| --- | --- | --- | --- |
| `status` | No | `status Identifier` | Not interpreted. |
| `confidence` | No | `confidence Identifier` | Not interpreted. |
| `sensitive` | No | `sensitive` | With a `policy { require approver }`, a reevaluation that satisfies this memory needs an `approver`. Only `memory` accepts it. |
| `observed` | No | `observed REF` | Repeatable. |

The checker requires none of these members.

### Guard blocks

Guard members are written only as grouped blocks. This is their canonical syntax:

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

| Block | Entries | Notes |
| --- | --- | --- |
| `protects { … }` | Comma-separated: `description`, `shape Trait`, or any `label [Value]` | Which entries are detectable, and how that narrows when the guard fires, is in [Design Memory](/shapelang/concepts/design-memory/). |
| `guards { … }` | One action per line: `on_change require ReEvaluation<Self>` or `forbid transform Label` | `ReEvaluation<Self>` and `ReEvaluation` are the only requirements that act; any other parses and is inert. `forbid transform Label` fires only on a `modify fn` that declares `transform Label`. |
| `who { … }` | At most one `owner Identifier` | Shown by `shp memory` and `shp explain`, and named on the `Decision` line of a diagnostic about the target (not in the pinned release yet). |
| `when { … }` | At most one `review_by "YYYY-MM-DD"` | A value that is not a real calendar date fails with [`invalid review_by`](/shapelang/reference/diagnostics/#error-invalid-review_by) on every run (not in the pinned release yet). The date is compared with today only under [freshness](/shapelang/reference/cli/#freshness). |

A block may be empty. `shp fmt` writes context members in this order: `applies_to`; then `why` (rationale) or `status`, `confidence`, and `sensitive` (memory); then `summary`, `who`, `when`, `protects`, `guards`, `enforced_by`, `observed` (memory only), and `evidence`. It sorts the entries within a block and merges repeated blocks of the same kind. When a guard fires, and what satisfies it, is explained in [Design Memory](/shapelang/concepts/design-memory/).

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

| Member | Required | Form | Notes |
| --- | --- | --- | --- |
| Name | Yes | `reevaluation Name` | Unique per module. |
| `satisfies` | Yes | `satisfies memory Name` or `satisfies rationale Name` | The context must exist. The name may be module-qualified. |
| `outcome` | Yes | `outcome Identifier` | Not interpreted. |
| `summary` | Yes | `summary "TEXT"` | Not blank. |
| `evidence` | Yes | `evidence REF` | At least one; repeatable. |
| `reviewer` | Yes | `reviewer Identifier` | Must be a declared `role` once any role exists. |
| `approver` | When required by policy | `approver Identifier` | Required when a `policy { require approver }` exists and the satisfied memory is `sensitive`. Must be a declared `role` once any role exists. |
| `decided_on` | Yes | `decided_on "TEXT"` | Presence only; not parsed as a date. |

A reevaluation that misses a requirement is reported, one diagnostic per reason, as [`invalid reevaluation`](/shapelang/reference/diagnostics/#error-invalid-reevaluation), and satisfies nothing.

### `role` and `policy`

```shape
module editor

role EditorTeam

policy RequireApprover {
  require approver
}
```

`role Name` declares a reviewer or approver identity. Roles match by local name from any module, and declaring any role turns on role validation for every reevaluation. `policy Name { … }` holds zero or more `require approver` members; one policy with `require approver` anywhere in the Shape model makes approvers required for reevaluations of `sensitive` memory. Policies with the same name merge.

## Generated forms

Every `.shape` file under `shape/generated/ast/` counts as generated, whatever its `module` line. A declaration the generator never writes, such as a `change` block, `rule`, `memory`, or `attest`, fails there with [`invalid generated declaration`](/shapelang/reference/diagnostics/#error-invalid-generated-declaration) and is left out of the model. This check, and treating every file there as generated, are not in the pinned release yet; there, a file counts as generated only when its module is also `shape.generated.ast` or a child. [Generated modules](/shapelang/guides/ast-drafts/#generated-modules) lists what such a file may hold.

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

`shp ast` writes these declarations. This example passes `shp check` only at a path under `shape/generated/ast/`, where the generated-AST exemption allows `effects unknown`. An `effect candidate` is a hint, not a reviewed effect claim: it grants and forbids nothing.

| Member | Required | Form | Notes |
| --- | --- | --- | --- |
| Name | Yes | `effect candidate Name` | Unique per module. |
| `fn` | Yes, once | `fn Component.fn` | The function must be declared. |
| `effect` | Yes, once | `effect Effect<Resource>` | The target must be declared. |
| `source` | Yes, once | `source REF` | |
| `confidence` | Yes, once | `confidence Identifier` | |
| `pin` | Yes, once | `pin Resource fingerprint provider.name("value")` | Must match that resource's fingerprint ([`stale candidate effect pin`](/shapelang/reference/diagnostics/#error-stale-candidate-effect-pin)). |

A missing or repeated member is reported as [`invalid candidate effect`](/shapelang/reference/diagnostics/#error-invalid-candidate-effect). How drafts are generated and promoted is described in [Generate Drafts from Source](/shapelang/guides/ast-drafts/).
