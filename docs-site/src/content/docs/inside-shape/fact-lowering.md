---
title: Fact Lowering
description: Follow a Shape declaration into the indexes the rules read and the facts a library caller can request.
---

A `change` can replace a function in another file. By the time the checker
looks for a missing grant, it needs to know which function is in force.
**Lowering** is the step that answers that question for the whole model.

Start at `packages/shp-checker/src/checker/lowerer.ts`. In the examples
below, paths start at `packages/shp-checker/src/`.

## The Model

`lowerShapeModules` builds one `Model`. The typed indexes answer questions
for rules and queries. The optional `Fact[]` output lets a library caller
inspect selected claims and where they came from.

| To find | Read |
| --- | --- |
| Names, imports and origin | `modules` and `declarations` |
| Effect targets and protections | `resources` and `traits` |
| Authority, sources and function summaries | `components` |
| Relations by name or by endpoint | `hypergraph.edges` and `hypergraph.incidence` |
| Policy and reasons | `rules`, `rationales`, `memories` |
| Review evidence | `roles`, `policies`, `reevaluations` |
| File obligations | `implementations`, `bindings`, `attestations`, `shapeUpdatePaths` |
| Applied edits and guard triggers | `changeEntries` and `changeEvents` |
| Generated suggestions | `candidateEffects` |

The model also carries diagnostics from lowering. Provenance pairs a
file path, where available, with a label explaining the claim. Both
indexes and facts retain it. Production rules use the indexes directly.
A `rule` fact, for instance, records the name but omits the clauses.

## Lowering order

1. Seed the prelude traits. Build a context for each module. Filter
   invalid generated declarations **before** indexing their names.
   Record the text without attestations for binding comparisons.
2. Index declarations across all modules. Now one file can reference a
   declaration in a file read later.
3. Lower ordinary declarations into the indexes. Resolve local names,
   qualified references and imports. Retain diagnostics for ambiguous
   references.
4. Identify conflicting `change` entries across modules. Stage and apply
   the remaining changes.
5. Rebuild coverage paths from the resulting functions. Emit derived
   facts for final forbids and context requirements.

`checker/lowering/` contains the lowerers for individual forms.
`checker/symbols.ts` and `module-resolution.ts` implement name lookup.

## Worked example

```shape
module history

resource Revision : AppendOnly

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

The component key is `history::RevisionLog`. Its function map uses the
local name `appendRevision`. The effect and grant refer to the resolved
resource `history::Revision`. This distinction keeps another module's
`Revision` from satisfying the grant accidentally.

With `includeFacts: true`, look for these records.

| Kind | What survives |
| --- | --- |
| `resource` and `resource_trait` | The qualified name and its `AppendOnly` trait |
| `component`, `owns` and `grants` | The owner and the exact permitted operation |
| `function` and `effect` | The function and its declared append |
| `shape_update_for` | One entry for the source and one for the evidence, both naming `src/history/log.ts` |
| `trait_final_forbid` | Three generic prelude patterns |

Two references to the same path produce two facts. Their provenance
distinguishes the function source from the evidence for an effect.

## Traits

`lowerTrait` records type parameters, effect patterns and context
requirements. `lowerResource` records which traits a resource carries.
`emitDerivedFacts` emits only final patterns as `trait_final_forbid`.
A rejected plain `forbid` cannot appear as a final protection.

The generic pattern still contains `T`. At check time
`deriveFinalForbidsForResource` in `checker/derivations.ts` substitutes the
actual resource and includes matching rule-derived forbids. The fact
list does not enumerate every resource and rule combination.

## Relations

A valid `relation` becomes one hyperedge, even when it has only two
endpoints. An ordered edge keeps member positions. The incidence index
records which edges touch each endpoint.

`lowering/relations.ts` emits `hyperedge`, one `hyperedge_member` per
participant and a `hyperedge_fingerprint_expectation` for each pin.
It rejects missing members, duplicate endpoints and unsupported counts
or ordering before traversal. [Rule evaluation](/shapelang/inside-shape/rule-evaluation/#graph-witnesses)
turns eligible members into directed steps.

Observed source calls and routes enter later. They never alter the
lowered graph, incidence index or facts.

## Context

`lowering/context.ts` records rationale and memory targets. It flattens
`protects` and `guards` entries and stores owners, review dates and
enforcing tests. The context type's target and any explicit `applies_to`
remain available for comparison. Later checks report a mismatch.

A `context_required` fact identifies the bearer, required context type
and trait behind the obligation. The trait index also records which
kinds of context can satisfy it. A `reevaluation` fact requires a
`satisfies` reference. Its presence alone says nothing about whether
the review is valid.

## Changes

Suppose a `modify component` entry replaces `RevisionLog`. The update must
affect its methods, the facts an inspector sees and the paths that can
count towards coverage.

- `findConflictingChangeEntries` resolves all entry targets. Two entries
  for one target are skipped and reported. A component change overlaps
  an entry for one of its functions.
- `stageModelForChange` creates a working copy. It copies relation state
  only for relation changes. A function edit copies the affected
  component's function map before writing.
- `lowerChange` applies entries to the copy. A replacement discards the
  facts owned by the old declaration before emitting the new ones.
  Removing a resource leaves references made by other components intact.
  The checker can still report those dangling references.
- `commitPlannedChange` publishes the staged result after all entries
  have been processed. Guard events record what changed, which traits
  or descriptions disappeared and any declared transforms.

A component replacement produces function events for altered and dropped
functions. Restating an identical function inside the component keeps
its guard quiet. A direct `modify fn` always describes a modification.

## Coverage

`rebuildShapeUpdatePaths` clears the earlier path facts. It visits each
remaining authored function's source and complete effect evidence. Paths
lose anchors and line suffixes. Generated functions are skipped. A removed
function cannot continue covering a source file.

At check time the changed-file list determines which references count.
An implementation defines the governed paths, a binding relates changes
across files and a current attestation can explain an unchanged claim.
See [Keep the Model Current](/shapelang/guides/keep-model-current/).

## Lowering invariant

Every fact must be traceable to the loaded declarations, their origin or
the prelude. Changing source hints, a branch comparison or the review
date can change diagnostics without changing those facts. A document
change or a change of origin requires a [global rebuild](/shapelang/inside-shape/checker-pipeline/#incremental-checking).
