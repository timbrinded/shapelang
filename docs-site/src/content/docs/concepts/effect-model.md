---
title: Effect Model
description: How resources, traits, components, and function summaries fit together, and the order in which shp check judges each declared effect.
video:
  name: shape-effect-model
  caption: "The effect model in 55 seconds: in a writing app, a coding agent's job that deletes old revisions breaks an append-only rule, and no grant can override it. Narrated, with captions."
---

The effect model is the part of the Shape model that `shp check` judges function by function. Resources name the data the architecture protects, and traits attach final forbids to them. Components own resources, grant effects, and contain function summaries. Each summary declares the effects its function emits and can cite the code behind each claim.

![AppendOnly, applied to Revision, forbids final HardDelete, Truncate, and DropStorage; RevisionLog owns Revision (name-checked only), grants Append on Revision, and contains appendRevision, which declares an Append effect targeting Revision and cites ts("src/history/log.ts#appendRevision") as source and evidence; EditorCallsLog is a top-level calls relation from Editor to RevisionLog.](../../../assets/diagrams/model-map.svg)

The examples on this page build on this model, which passes `shp check`:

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

## Resources

A resource is an architectural target that the model protects: a table, stream, bucket, ledger, queue, secret, endpoint, or domain object. It need not be a single runtime type. Traits follow the name after `:`, separated by commas, and an optional body holds metadata:

```shape
module history

resource Revision : AppendOnly {
  storage postgres.table("revisions")
}
```

- `storage provider("value")` records where the resource lives. Plain `shp check` does not read it; `shp analyze --shape-files` uses the value as an alias when it matches source operations to resources. See [Analyzer Hints](/shapelang/guides/analyzer/). Not in the pinned release yet: `shp check --check-source-effects` matches a delete, truncate, or drop in changed code to a resource by its `storage` value, or else by its name ignoring case, so a delete from `revisions` matches `Revision` only through `postgres.table("revisions")`. Give each resource with a final forbid the table name its code uses. `--check-loosening` also reads `storage`: together with `--check-source-effects`, it reports an edit to the value that hides such a delete as a rule loosening, and on its own it reports a new resource on the storage of a protected resource as a decision edit.
- `fingerprint provider("value")` records a content hash, usually of a generated AST anchor, that relation `expects` pins and `effect candidate` pins compare against. A resource declares each provider at most once. See [Generate Drafts from Source](/shapelang/guides/ast-drafts/).

## Traits and final forbids

A `trait` declares members that apply to whatever carries it. Two kinds of member are enforced, and a plain `forbid` is rejected:

| Member | Effect on `shp check` |
| --- | --- |
| `forbid final Effect<T>` | Enforced. A declared effect that matches the pattern on a resource carrying the trait fails with `forbidden effect`, whether or not the component grants it. |
| `require_context Context<T>` | Enforced. Creates a design-context obligation; see [Design Memory](/shapelang/concepts/design-memory/). |
| `allow Effect<T>` | Parsed and formatted, not enforced. |
| `require Effect<T>` | Parsed and formatted, not enforced. Nothing checks that any function emits the effect. |
| `forbid Effect<T>` | Rejected with `invalid trait`. Only `forbid final` blocks an effect, so a plain `forbid` would read as a protection and reject nothing. The pinned release accepts it and enforces nothing; the rejection is not in it yet. |

### Declaring a trait

```shape
module history

trait Immutable<T: Resource> {
  forbid final Update<T>
}

resource Revision : AppendOnly, Immutable
```

A trait application names the trait without type arguments. `resource Revision : AppendOnly, Immutable` binds each trait's type parameter, whatever its name, to `Revision`. A pattern written without a target, such as `forbid final Update`, also binds to the resource that carries the trait, so it forbids `Update<Revision>`. `shp explain Revision` lists the final forbids that result, the first three from the prelude `AppendOnly`:

```text
Revision
  kind: resource
  traits:
    AppendOnly
    history::Immutable

  final forbidden effects:
    HardDelete<Revision>
    Truncate<Revision>
    DropStorage<Revision>
    Update<Revision>
```

### Prelude traits

The standard prelude supplies these traits without a declaration:

- `AppendOnly<T: Resource>` has three final forbids: `HardDelete<T>`, `Truncate<T>`, and `DropStorage<T>`.
- `Persistent`, `Ephemeral`, `PII`, `Secret`, `Public`, `External`, and `Internal` are markers. They forbid nothing, but a rule can test for them with `when T has Trait`.
- Shape traits such as `PreserveInline`, `RequiresDescription`, and `RefactorSensitive` derive no effect policy. They require design context instead; see [Design Memory](/shapelang/concepts/design-memory/).

A trait declared in a module under a prelude name replaces the prelude trait for that module. Other modules still resolve the bare name to the prelude trait, with one exception: a prelude-named trait declared in a file with no `module` line replaces the prelude trait for every module in the Shape model. Either way, the replacement must restate every final forbid of the prelude trait. A replacement `trait AppendOnly` whose only member is `forbid final HardDelete<T>` fails with [`weakened prelude trait`](/shapelang/reference/diagnostics/#error-weakened-prelude-trait), and `Truncate` and `DropStorage` stay forbidden. A `change` entry cannot remove or modify a prelude trait either ([`invalid change`](/shapelang/reference/diagnostics/#error-invalid-change)). Both errors are not in the pinned release yet; there, the replacement applies without a diagnostic. A prelude name should not be redeclared.

### Rule-derived final forbids

A `rule` can derive a final forbid from a condition instead of a trait member. This model marks `Revision` with an empty trait, and the rule forbids hard deletes on every resource that carries it:

```shape
module history

trait Protected<T: Resource> {
}

resource Revision : Protected

component RevisionLog {
  owns Revision
  grants Read<Revision>
  fn listRevisions
    effects complete {
      Read<Revision>
    }
}

rule protected_revisions_are_not_deleted {
  forbid final HardDelete<T>
  when T has Protected
}
```

- `when T has Protected` binds the rule-local subject `T` to each resource that carries `Protected`, and `T` in `HardDelete<T>` refers to that subject.
- A rule with `forbid final` binds exactly one subject. With no `when` clause it is reported as `invalid rule` with the reason `final effect forbids require exactly one when subject`; with two subjects, the reason is `final effect forbids may bind only one subject, but found T, U`.
- Several `when` clauses on the same subject must all hold.
- The condition trait declares no type parameters, or exactly one `Resource`-bound parameter. Any other shape makes the rule an `invalid rule`.
- A plain `forbid` in a rule, like one in a trait, is rejected: the rule is an `invalid rule` with the reason `plain forbid Effect<T> is not enforced; write forbid final, or remove it if the decision's owner agrees`. This rejection is not in the pinned release yet.

A function in this model that emits `HardDelete<Revision>` fails with `forbidden effect`. The message names the condition trait (`Revision has trait Protected. Protected forbids final HardDelete<Revision>.`), and the last `caused by:` line names the rule: `rule protected_revisions_are_not_deleted forbids final HardDelete<T>`.

### Nothing waives a final forbid

A final forbid, whether it comes from a trait or a rule, stays in force whatever else the model declares. A matching `grants` line, a `rationale` or `memory`, a `reevaluation`, an attestation, and an import all leave it in force. Permitting the effect takes a change to a claim: removing the trait from the resource, removing the forbid from the trait or rule, or shadowing a trait that is not from the prelude with a same-named declaration (see [Prelude traits](#prelude-traits) and [Domain Packs](/shapelang/guides/domain-packs/)). An effect entry rewritten so that it no longer matches, by renaming the effect or dropping its `<Resource>` target, also passes; see [Check order](#check-order). Each of these changes appears in the `.shape` diff. [`--check-loosening`](/shapelang/reference/cli/#rule-loosening-and-decision-edits) compares the first three with the base. In the pinned release it fails, with `rule loosening`, only when removing the trait or the forbid is what lets a function pass; it does not see a shadowing trait. Not in the pinned release yet: it also fails, with `decision edit`, when the trait or the forbid is removed and nothing depends on it, and on a shadowing trait whether or not anything depends on it; a second resource declared on the `revisions` table to take the delete is a `decision edit` too. The rewritten effect entry describes the code, so it is false while the code still deletes; `--check-source-effects` catches that for an obvious delete, and only review catches the rest.

A `rationale` or `memory` on the resource does not waive the forbid, but it gives the error its reason: `forbidden effect` quotes it on a `Decision` line with its owner, as for a rule in [Give a rule its reason](/shapelang/concepts/design-memory/#give-a-rule-its-reason). The `Decision` line is not in the pinned release yet.

## Components, ownership, and grants

A component is the authority boundary. It owns resources, grants effects, and contains function summaries, and its body holds only `owns`, `grants`, and `fn` members, in any order. Traits after the component name are shape traits (see [Design Memory](/shapelang/concepts/design-memory/)). A trait with final forbids, such as `AppendOnly`, protects only the resource that carries it, so naming it on a component or a function fails with `invalid trait application` (not in the pinned release yet). A structural link such as a call between components is a top-level `relation`, never a component member; see [Relations and Graph Rules](/shapelang/concepts/relations/).

- `owns Revision` claims ownership, and the checker only checks that `Revision` is a declared resource (`unknown resource` otherwise). Ownership does not gate grants or effects, several components may own the same resource, and `owns` adds no edge to the relation graph. It says nothing about runtime allocation.
- `grants Append<Revision>` permits every function in the component to emit that effect. A grant matches on the exact effect name and the resolved resource, and it covers only its own component.

## Function summaries

A `fn` member summarizes one function. Its members appear in this fixed order, and any other order is a parse error:

| Position | Member | Notes |
| --- | --- | --- |
| 1 | `: Trait, ...` | Optional shape traits; see [Design Memory](/shapelang/concepts/design-memory/). |
| 2 | `source tag("path#symbol")` | Optional, at most one; see [Source and evidence](#source-and-evidence). |
| 3 | `description "..."` or `description required "..."` | Optional. With `required`, an empty description gives `missing required description`. |
| 4 | `unsafe` | Optional; see [Unsafe functions](#unsafe-functions). |
| 5 | `effects unknown` or `effects complete { ... }` | Required. |
| 6 | `requires Capability`, `reason "..."`, `expires "..."` | Optional, in any order. |

### Unknown and complete effects

| Summary | Claim | Result |
| --- | --- | --- |
| `effects unknown` | The function's effects are not yet known. | In an authored module, `error: unknown effects` (exit 1). |
| `effects complete { }` | The function emits no effects. | Passes, because there is nothing to check. |
| `effects complete { Append<Revision> ... }` | The function emits exactly these effects. | Each entry goes through the [check order](#check-order). |

An empty `effects complete { }` is a claim, not a placeholder: it asserts that the function has no effects. While the effects are not known, `effects unknown` is the accurate summary, and `shp check` keeps the gap visible by rejecting it. Two exceptions apply:

- `shp check --allow-unknown-effects` downgrades only unknown effects to warnings. It is for local drafting, never for CI; see [CLI Reference](/shapelang/reference/cli/).
- A module whose file is under `shape/generated/ast/` may keep `effects unknown` with no diagnostic. The path decides, whatever the module name; see [Generate Drafts from Source](/shapelang/guides/ast-drafts/). The pinned release also requires the module to be `shape.generated.ast` or a child; the path rule is not in it yet.

A constraint that the team knows about but cannot fully explain yet belongs in design memory, not in `effects unknown`; see [Design Memory](/shapelang/concepts/design-memory/).

### Unsafe functions

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
  grants Update<Revision>
  fn backfillRevisions
    source ts("src/history/backfill.ts#backfillRevisions")
    unsafe effects complete {
      Update<Revision>
    }
    expires "2026-12-31"
    reason "One-off backfill for the revision schema migration."
    requires MigrationWindow
}
```

A function marked `unsafe` must also declare a non-empty `reason`, a non-empty `expires`, and at least one `requires` term. When any is missing, `shp check` reports `unsafe effects missing policy metadata` and lists what is missing (`Missing: reason, expires, required capability.`). `unsafe` changes nothing else: the forbid and grant checks still apply, `expires` is not read as a date, and `requires` terms are recorded but not resolved.

## Source and evidence

A function's `source` names the code that implements the function, and each effect entry's `evidence` names the code that performs that effect. Both are optional and written `tag("path#symbol")`:

- The tag is any identifier, such as `ts`, `rust`, `test`, or `md`, and is never validated.
- `shp check` never opens a ref to check the claim and does not validate the anchor; `--check-source-effects` (not in the pinned release yet) scans changed files whatever the refs say.
- A function has at most one `source`, and each effect entry at most one `evidence`.
- The `forbidden effect` diagnostic prints the offending entry's `evidence:` line.

A `#symbol` anchor survives unrelated line movement, so it is the preferred form. A file-only reference suits code with no stable named symbol. Line numbers go stale and should be avoided.

Coverage reads these references. It drops the `#anchor` and any `:line` or `:line-line` suffix, compares the path with the changed-file list, and counts a reference only when its own `.shape` file is also in that list; see [Keep the Model Current](/shapelang/guides/keep-model-current/). Coverage verifies that the model changed alongside the code, not that the reference describes it, so evidence pointed at an unrelated file satisfies coverage while misleading reviewers.

`shp analyze` can compare obvious destructive operations in source with the declared effects. Its warnings are advisory; see [Analyzer Hints](/shapelang/guides/analyzer/).

## Check order

For each function, `shp check` applies these checks in order:

1. `effects unknown` in an authored module gives `error: unknown effects`.
2. A targeted effect that matches a final forbid on its target resource gives `error: forbidden effect`. The grant check is skipped for that entry, so no `missing grant` is reported.
3. Any other targeted effect that the component does not grant gives `error: missing grant`.

An effect without a `<Resource>` target skips both the forbid check and the grant check, so `HardDelete` written without a target passes even when every resource is `AppendOnly`. This includes a trait pattern written without a target: `forbid final Update` forbids `Update<Revision>`, not a bare `Update`. A named target must be a declared resource; otherwise `unknown resource` is reported, alongside `missing grant` when the effect is not granted. Effect names are free identifiers matched literally against grants and forbids. The prelude names (`Read`, `Append`, `Update`, `Redact`, `LogicalDelete`, `HardDelete`, `Truncate`, `DropStorage`, `Export`, `Import`) are editor completions, not a closed set.

This model exercises each step:

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
  grants Append<Revision>
  fn importLegacyRevisions
    source ts("src/history/import.ts#importLegacyRevisions")
    effects unknown
  fn purgeOldRevisions
    source ts("src/history/purge.ts#purgeOldRevisions")
    effects complete {
      HardDelete<Revision>
        evidence ts("src/history/purge.ts#purgeOldRevisions")
    }
  fn redactRevision
    source ts("src/history/redact.ts#redactRevision")
    effects complete {
      Notify
      Redact<Revision>
    }
}
```

`shp check` exits 1:

```text
error: forbidden effect

RevisionLog.purgeOldRevisions emits HardDelete<Revision>.
Revision has trait AppendOnly.
AppendOnly forbids final HardDelete<Revision>.
evidence: ts("src/history/purge.ts#purgeOldRevisions")

caused by:
  - shape/history.shape: effect RevisionLog.purgeOldRevisions emits HardDelete<Revision>
  - shape/history.shape: resource Revision : AppendOnly
  - standard prelude: trait AppendOnly forbids final HardDelete<T>

error: missing grant

RevisionLog.redactRevision emits Redact<Revision>.
RevisionLog does not grant Redact<Revision>.

caused by:
  - shape/history.shape: effect RevisionLog.redactRevision emits Redact<Revision>
  - shape/history.shape: component RevisionLog

error: unknown effects

RevisionLog.importLegacyRevisions declares effects unknown.

caused by:
  - shape/history.shape: fn RevisionLog.importLegacyRevisions

Errors from recorded decisions: forbidden effect. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

`HardDelete<Revision>` is not granted, yet only `forbidden effect` appears for it. Adding `grants HardDelete<Revision>` to `RevisionLog` leaves this output unchanged. `Notify` has no target, so neither check applies to it. The diagnostics are sorted by kind and then by text, not by check order; see [Diagnostics](/shapelang/reference/diagnostics/).
