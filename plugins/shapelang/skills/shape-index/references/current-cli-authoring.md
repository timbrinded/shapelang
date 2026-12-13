# Current CLI Authoring

Use these patterns when building an authored whole-repository model. Prefer the repository's checked authored files when local conventions differ.

## Claim Mapping

| Source evidence | Shape representation |
| --- | --- |
| Owned persistent or sensitive data | `resource`, `owns`, storage when known; the real table as `storage` on every resource a final forbid protects |
| Data that must never be deleted, truncated, or dropped | a resource trait with final forbids, such as `AppendOnly`, or a `forbid final` rule with one `when` subject; never a plain `forbid` |
| A dependency that must not exist | `rule` with `forbid path` |
| The reason for a rule or protected resource | `rationale` applied to the rule or resource, with `why`, `summary`, and `who { owner ... }` |
| Function reads, appends, updates, or deletes a resource | component grant plus function effect with matching evidence |
| One component invokes another | `relation` with `kind calls` |
| A component exposes a resource/capability | `relation` with `kind provides` |
| Order across two or more endpoints matters | `relation` with `kind coordinated_call` |
| Source paths implement a component | `implementation` with `on_change require shape_update` |
| Source/model changes require docs review | `binding` |
| Important source-supported behavior is not checker-enforceable | typed `rationale` or `memory`; do not call it an enforced invariant |

Apart from the reason for a rule or protected resource (see Protections And Their Reasons), use typed review context only for a concrete behavior that source inspection supports and the current checker cannot represent as an effect, relation, rule, implementation, or binding. Non-enforceable does not mean unimportant or omitted.

## Stable Evidence

Use a stable symbol whenever one exists:

```shape no-verify
source ts("src/history/log.ts#appendRevision")
```

Use the same stable anchor for an effect it supports:

```shape no-verify
effects complete {
  Append<Revision>
    evidence ts("src/history/log.ts#appendRevision")
}
```

Use a file-only reference only when the source has no stable symbol. Never use line numbers or ranges.

## Resources, Ownership, Grants, And Effects

```shape
module history

resource Revision : AppendOnly {
  storage postgres.table("revisions")
}

component RevisionLog {
  owns Revision
  grants Append<Revision>
  fn appendRevision
    source ts("src/history/log.ts#appendRevision")
    effects complete {
      Append<Revision>
        evidence ts("src/history/log.ts#appendRevision")
    }
}
```

Use `effects unknown` while material effects remain unresolved. Do not use an empty `effects complete` as a substitute for inspection.

`storage` names the table that holds the resource. Give every resource that a final forbid protects its real table as `storage`: `shp check --check-source-effects` (not in the pinned release yet) recognises a delete, truncate, or drop in changed code by a static table name that matches a resource's `storage` or, ignoring case, its name. Without `storage`, it misses `db.deleteFrom("revisions", ...)` for `Revision`.

## Protections And Their Reasons

A resource trait with final forbids keeps data from being deleted: the prelude's `AppendOnly` forbids `HardDelete`, `Truncate`, and `DropStorage` on every resource that bears it. To protect every resource that bears a trait, write a `forbid final` rule with exactly one `when` subject:

```shape
rule persistent_data_is_never_deleted {
  forbid final HardDelete<T>
  when T has Persistent
}
```

Never write a plain `forbid`, in a rule or a trait. The pinned release accepts it and enforces nothing; later releases reject it as `invalid rule` or `invalid trait` and say to write `forbid final`. A `forbid final` rule without a `when` subject is an `invalid rule` in both.

A `forbid path` rule rules out a dependency:

```shape
module feed

resource PrivateDraft

component Feed {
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

Give each rule and each protected resource a `rationale` with `why`, a `summary` written for whoever meets the error (what would break, and for whom), and `who { owner ... }` when the source or docs state the reason and the owner; otherwise record the missing reason as an explicit gap. Attach one to a resource with `applies_to`:

```shape
rationale RevisionsAreRecoverable : DesignRationale<resource Revision> {
  applies_to resource Revision
  why Recoverability
  summary "Writers must always be able to recover an earlier revision, so revisions are never deleted."
  who {
    owner HistoryTeam
  }
}
```

Errors from the rule, or from the resource's final forbids, then quote the rationale on a `Decision` line that names the owner (not in the pinned release yet; there the rationale is still valid and records the owner). It needs no guard: the rule or final forbid already fails the check.

## Relations And Coordination

Relations are top-level declarations:

```shape
component CheckoutApi {
}

component InventoryService {
}

resource StockRecord

relation CheckoutCallsInventory {
  kind calls
  connects CheckoutApi -> InventoryService
}

relation InventoryProvidesStock {
  kind provides
  connects InventoryService -> StockRecord
}

relation StockReadPath {
  kind coordinated_call
  connects CheckoutApi -> InventoryService -> StockRecord
  summary "Checkout stock reads are coordinated through InventoryService."
}
```

Use `calls`, `callbacks`, and `provides` only for binary directed relations. Use `coordinated_call` for a meaningful ordered path with two or more endpoints.

## Implementation Coverage

```shape
implementation RevisionLogImpl {
  paths {
    "src/history/**/*.ts"
  }
  conforms_to RevisionLog
  on_change require shape_update
}
```

Architecture-significant governed source should not be left with bare path evidence when an implementation declaration can express coverage.

## Documentation Binding

```shape
binding HistoryDocs {
  when_changed paths {
    "src/history/**/*.ts"
    "shape/history.shape"
  }
  require_changed paths {
    "docs/architecture/history.md"
  }
  allow attest docs_not_needed
}
```

Use a binding when source or model changes require review of a named documentation surface. Do not add one merely because documentation exists.

## Typed Review Context

Attach source-supported but non-enforceable behavior to the narrowest relevant target:

```shape
resource Autosave

component Editor {
  grants Read<Autosave>
  fn mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    description "Applies a draft's pending autosaves in sequence order."
    effects complete {
      Read<Autosave>
        evidence ts("src/editor/merge.ts#mergeAutosaves")
    }
}

memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "The sync library sends autosaves out of order, so keep the sort."
  who { owner EditorTeam }
  guards { on_change require ReEvaluation<Self> }
  enforced_by test("tests/editor/out-of-order-autosaves.test.ts")
}
```

`enforced_by` links the focused test that checks the memory (not in the pinned release yet; use it once `<SHAPE_CMD> check --help` mentions `enforced_by`, and leave the line out otherwise, because the pinned release does not parse it). With the guard, a change to that test fires `guarded source changed` as a change to the function's source does. Link a small, focused test file: every edit to a linked file fires the guard.

Keep enforceable resource effects and coordination facts separate from typed review context. Memory makes the supported behavior reviewable; it does not prove runtime correctness.

## Validation

Run validation from the git checkout. Format authored files, use draft validation only for explicit unknown effects, then check strictly with every cited path resolved:

```bash
<SHAPE_CMD> fmt shape/index.shape
<SHAPE_CMD> check --allow-unknown-effects
<SHAPE_CMD> check --check-cited-paths
```

`--check-cited-paths` fails when a `source` or `evidence` path is not a file in the repository. Later releases also check `enforced_by` paths and fail an implementation or binding glob that matches no file, such as `"src/histroy/**/*.ts"` (not in the pinned release yet).

Finish by comparing the model with the baseline SHA:

```bash
<SHAPE_CMD> check --base-ref <BASELINE_SHA> --check-cited-paths --check-loosening
```

When an exact changed-file list exists, finish with:

```bash
<SHAPE_CMD> check --changed-files changed.txt --base-ref <BASELINE_SHA> --check-cited-paths --check-loosening
```

A fresh model has nothing at the baseline to loosen; later releases list its additions under `Decisions changed in this change:` without failing. On a refresh, `error: rule loosening` or `error: decision edit` means the refresh weakened, removed, or reworded a recorded decision: restore it and record the contradiction with the source as a gap for the decision's owner. The pinned release reports only rule loosening; there, also read the authored diff for a removed or reworded rule, trait, memory, rationale, guard, binding, or implementation `on_change`.
