---
title: Keep the Model Current
description: Decide when to change a claim, update documentation, record a move or explain why an edit leaves the model intact.
---

A change to `src/history/export.ts` adds a way to read revisions.
Changing the file's indentation tomorrow should require much less work.
Shape uses the changed paths and the base model to distinguish the
evidence you supply for each review.

## Find the decisions a change touches

Before editing, run these commands from the repository root.

```bash
shp decisions src/history/export.ts
shp explain RevisionLog
shp graph show RevisionLog
```

`decisions` lists the rules, owners, protected resources, guards,
implementations and bindings it can connect to the path. It can match
an implementation glob before the file exists. Include tests you plan
to change. For a long list, run `shp decisions --changed-files changed.txt`.

When the model has no entry for a path, inspect the source, its callers
and any applicable rules. A missing link leaves the question open.

## Three checks

| Check | Question | Command |
| --- | --- | --- |
| Conformance | Do the claims agree? | `shp check` |
| Coverage | Does each changed governed file have a current model update or explanation? | `shp coverage --changed-files changed.txt` |
| Bindings | Did related files, such as required docs, change too? | `shp check --changed-files changed.txt` |

For a whole change use **`shp check --since origin/main`**. It runs all
three checks, compares the decisions with the merge base and checks
selected source operations. Substitute your actual target branch.
`coverage` runs conformance but omits bindings. An empty path list
cannot establish that real source edits were reviewed.

## Governed paths

Add an implementation to the [quickstart model](/shapelang/learn/quickstart/)
if you do not already have one.

```shape
implementation RevisionLogImpl {
  paths { "src/history/**/*.ts" }
  conforms_to RevisionLog
  on_change require shape_update
}
```

`paths` matches whole repository-relative paths. A single `*` stays in
one segment, `**` crosses directories and `?` matches one character.
Write separate globs for different extensions. Brace and bracket expansion
are unavailable.

`conforms_to` names the implementing component. When a component has
implementations with paths, each of its authored function sources must
lie in at least one of them. If a function lies elsewhere, check its actual
owner and path before changing a mapping. Adding a second mapping over
another component's file can hide a permission problem.

`on_change require shape_update` turns on coverage. An implementation
without it does not require an update. Changed `.shape` files never count
as governed source. If no implementation requires updates, a change with
non-Shape paths produces a warning. Other unmatched files can still pass
without a warning.

## Update the model when code changes

### The architecture changed

A new exporter reads revisions. Verify its implementation. Add the read
grant to `RevisionLog` if the component has permission, then describe the
function in that same component.

```shape no-verify
grants Read<Revision>
fn exportRevisions
  source ts("src/history/export.ts#exportRevisions")
  effects complete {
    Read<Revision>
      evidence ts("src/history/export.ts#exportRevisions")
  }
```

Update any new dependencies as [relations](/shapelang/concepts/relations/).
A reference can satisfy coverage while the effect itself still violates
a rule. Run the full check and inspect the behaviour behind each claim.

### The architecture is unchanged

If only the heading of a report changed, a current attestation can
explain why the existing claim is still accurate.

```shape
attest no_shape_change {
  source ts("src/history/reporting.ts")
  reason "Only the heading changed. The query and returned fields are identical."
}
```

Name one exact path and give one nonblank reason per attestation.
A directory, a copied reason or “approved” cannot explain a new effect.
An attestation can satisfy coverage. It cannot waive a rule or a guard.

### The effects are not known yet

Use `effects unknown` while investigating. A function with a source can
satisfy coverage even then. `shp check --allow-unknown-effects` helps
you find other problems while drafting. A strict check still fails until
you can list every material effect. An empty complete block is a claim
of no effects.

### Moved files

A move changes two paths. With a base, update the same function's
`source` to the new changed path in a changed model file. Coverage can
then account for the deleted path too. If the old path still exists, the
change is a copy and the old file needs its own evidence if edited.

Without a base, Shape cannot connect the old path to its replacement.
For a genuine deletion, remove the old claims and stale evidence. Explain
the deleted path with a current attestation if it remains governed and
no recorded move covers it. Cited-path checking allows attestation
sources to name deleted files.

## What counts as covered and current

![A governed file needs a current authored reference, a recorded move or a specific no-change attestation.](../../../assets/diagrams/coverage-decision.svg)

For ordinary coverage, a changed authored `.shape` file must name the
changed path in a function's `source` or a complete effect's `evidence`.
Shape compares the exact file after removing the anchor or line suffix.
A reference to a directory covers none of its children. Prefer a stable
`file#symbol` over line numbers.

Coverage works at file granularity. An existing reference can count again
when its model file changes for another reason. A reference in an unchanged
model file cannot. The reference can come from any component. Implementation
ownership is checked separately. Memory evidence, review evidence, candidate
effects and generated AST functions cannot cover the change.

With a base, an attestation counts only if its **kind, path and reason**
together are new. Moving an old attestation does not refresh it. Without
a base the declaring model file must be in the changed list.

## Bindings

A binding requires another file to change alongside a trigger.

```shape
binding HistoryDocs {
  when_changed paths { "src/history/**/*.ts" }
  require_changed paths { "docs/history.md" }
  allow attest docs_not_needed
}
```

One changed file matching any required glob satisfies the whole binding.
Otherwise every trigger path needs an attestation of an allowed kind.
Without `allow attest`, change the required file.

```shape
attest docs_not_needed {
  source ts("src/history/export.ts")
  reason "The export runs only in an internal tool. The public history API is unchanged."
}
```

`docs_not_needed` is a convention. Coverage accepts only `no_shape_change`.
A docs update cannot satisfy coverage on its own. When comparing with a
base, adding or removing only attestations in a model file does not
trigger a binding if the remaining text is unchanged. Reviewers still
need to verify that a documentation edit addresses the change.

## The changed-file list

Prefer `--since` for local work. If CI supplies a list, include every
changed model file, both ends of moves and the test and documentation paths.
Use one path per line from the repository root. The CLI decodes Git's
quoted paths.

```bash
shp check --changed-files changed.txt --base-ref origin/main \
  --check-cited-paths --check-loosening \
  --check-source-effects --check-source-relations
```

An exported baseline can use `--base-model DIR` in place of `--base-ref`.
Preserve repository paths below that directory. [See the CI job](/shapelang/guides/ci/).

## When coverage fails

Read `Changed file`, `Governed by` and `Matched path`. Check that your
path list includes the model edit and that the reference names this
exact file. For a missing binding, check the trigger and required paths
instead. Do not broaden a glob or add a grant just to clear a diagnostic.

## Prune stale attestations

```bash
shp attest prune --base-ref origin/main
```

This command **rewrites files**. It removes attestations already present
in the base, including ones in change blocks, and keeps new ones. Inspect
the diff and rerun the full check. Previous explanations remain in Git.

## Guarded targets

A memory can require a fresh review when a function's source or the test
named by `enforced_by` changes. Shape checks the base paths too. Repointing
a reference cannot hide the edit. Read the summary and verify the property
before recording a [reevaluation](/shapelang/concepts/design-memory/#guards-and-reevaluation).
If the property no longer holds, change the implementation or ask its owner.
