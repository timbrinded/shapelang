# Map a workflow into Shape

Inspect source before reusing any pattern. Replace example paths, owners
and facts with verified project evidence. Prefer a typed claim to a paragraph
whenever the checker can enforce it.

## Data and effects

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

rationale KeepHistory : DesignRationale<resource Revision> {
  applies_to resource Revision
  why Recovery
  summary "Writers must be able to restore earlier revisions."
  who { owner HistoryTeam }
}
```

Ownership alone grants no permission. `AppendOnly` forbids `HardDelete`,
`Truncate` and `DropStorage`. Source checks match a static table name to
storage first, then to a resource name ignoring case. A real table mapping
prevents a plural or alias from hiding a violation. Protect resources with
`forbid final` in a trait or a rule with one `when` subject.
Keep `effects unknown` while a callee or error path remains unresolved.

## Direction and completion

```shape
component Checkout {}
component Inventory {}
resource Stock

relation CallsInventory {
  kind calls
  connects Checkout -> Inventory
}
relation ServesStock {
  kind provides
  connects Inventory -> Stock
}
relation StockLookup {
  kind coordinated_call
  connects Checkout -> Inventory -> Stock
  summary "Checkout needs the stock result before accepting the order."
}
```

Use `calls`, `callbacks` and `provides` for directed pairs. Record an ordered
coordination only when evidence establishes it. Use `forbid path` with the
actual traversal kinds for a forbidden dependency. Give rules an owned
reason when available. Confirm each endpoint with `shp graph show Checkout`.
Inspect the whole workflow before concluding a route is missing.

## Coverage and documentation

```shape
implementation RevisionLogImpl {
  paths { "src/history/**/*.ts" }
  conforms_to RevisionLog
  on_change require shape_update
}

binding HistoryDocs {
  when_changed paths { "src/history/**/*.ts" "shape/history.shape" }
  require_changed paths { "docs/architecture/history.md" }
  allow attest docs_not_needed
}
```

Extend the history module only when these files and review requirements
exist. Check all globs. A citation does not enforce a model update. A
binding does not assess the content of the documentation. Preserve the
project's actual attestation policy.

## Typed review context

A fragile function may warrant `RefactorSensitive` and a memory.

```shape
memory MergeOrder : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  summary "Apply older edits first because offline clients deliver edits out of order."
  who { owner EditorTeam }
  guards { on_change require ReEvaluation<Self> }
  enforced_by test("tests/editor/autosaves.test.ts")
}
```

State what the test checks in plain language. A guard asks for review when
its source or enforcing test changes. It does not run the test. If the current
code breaks the decision, keep the memory and record a gap for the owner.

## Validate

Use `shp fmt` on the files you edited, `shp fmt --check` and
`shp check --check-cited-paths`. Verify anchors in source. A path check
cannot establish symbol identity. Finish with `shp check --since BASELINE_SHA`
from the root. For a supplied path list run
`shp check --changed-files changed.txt --base-ref BASELINE_SHA --check-cited-paths --check-loosening --check-source-effects --check-source-relations`.
A fresh model has no prior decisions to compare. On refresh check the old
owner, guards and permissions even if no diagnostic appears.
