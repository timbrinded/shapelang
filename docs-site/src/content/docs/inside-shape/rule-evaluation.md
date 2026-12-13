---
title: Rule Evaluation
description: Follow a decision through the rule registry, source checks, base comparison and graph search.
---

Suppose a cleanup function declares `HardDelete<Revision>` on an
append-only resource. The component also lacks the grant. Shape reports
the final forbid. A second error suggesting a missing grant would point
the developer towards a fix that cannot work.

That choice is local to the effect check. Other rules still run. A
missing review or an unrelated bad path can appear in the same result.

## Inputs

Paths on this page start at `packages/shp-checker/src/checker/`.
A rule receives the [effective model](/shapelang/inside-shape/fact-lowering/)
and the options it needs. It reads typed indexes and shared queries in
`derivations.ts`. It returns `SemanticDiagnostic[]` with enough provenance
to explain the failure.

The caller supplies changed paths, source observations, repository files,
a base and any reference date. Rules do no file, Git, network or clock
work. The same inputs must give the same [result](/shapelang/inside-shape/checker-pipeline/).

## Registry

`runSemanticChecks` calls `SEMANTIC_CHECKS` in `rules.ts` in order. Use
this map to find the check that owns a diagnostic.

| Phase | Checks in order | Source under `rules/` |
| --- | --- | --- |
| Names | Resolve names, validate rules, traits and trait applications | `names.ts`, `declarations.ts` |
| Syntax pins | Check relation expectations and effect candidate fingerprints | `relations.ts`, `functions.ts` |
| Context | Resolve targets, check required context and descriptions, validate reevaluations | `context.ts` |
| Guards | Check model events, missing function sources and edits to code or enforcing tests | `guards.ts` |
| Dates | Compare `review_by` with the supplied reference date | `guards.ts` |
| Functions | Check effects, grants and implementation membership | `functions.ts`, `paths.ts` |
| Source effects | Compare changed-source operations with final forbids | `source-effects.ts` |
| Graph | Add observed dependencies to a temporary graph, then check providers, paths and cycles | `source-relations.ts`, `relations.ts` |
| Coverage | Check governed files and stale attestations | `coverage.ts` |
| Repository | Check cited files and path globs | `paths.ts` |

Lowering diagnostics such as duplicate declarations already exist when
the registry starts. Afterwards `attachDecisions` adds the relevant
reasons and owners to errors. `checkLoweredShapeModel` also runs
`checkBindings` unless disabled. It combines the results and sorts them
by kind and text. Their printed order tells you nothing about execution
order.

## Interactions

### Effect checks

`checkFunctions` skips unknown summaries after reporting them for
authored functions. The draft option changes only the severity of those
unknowns. It leaves all other failures intact.

For a targeted effect, `findFinalForbidden` checks the actual resource.
A matching trait or conditional rule produces `final_forbidden_effect`
and skips the grant lookup for that entry. Otherwise Shape requires an
exact grant. An unresolved target can produce both a name error and a
missing grant. A targetless effect skips both permission checks.

`deriveFinalForbidsForResource` uses a rule's single `when` subject.
Every condition must hold. A marker trait or one parameter explicitly
bound to `Resource` is eligible. Generic targets bind to the resource.
Concrete targets keep their resolved identity. A rule-derived error
records the rule as well as the trait so it can cite the right reasons.

### Source evidence

`checkSourceEffects` uses static targets, preferring a storage match to a
resource name. It skips a duplicate when a declared effect in the file
already reports the same forbidden operation. A stale or missing model
claim cannot cancel a source violation.

`withSourceRelations` builds a temporary graph for the three graph
checks. An observed call needs one authored source owner or unambiguous
implementation and a unique imported symbol. An HTTP registration can
match a route resource. The edges carry the source path, line and
operation. An existing edge between the same pair with the same kind
takes precedence.

The original model, its facts and its grants remain unchanged. Run the
same change check to reproduce an observed edge. `shp graph` only sees
the modeled relations. The [analyzer guide](/shapelang/guides/analyzer/)
lists recognised forms, exclusions and limitations.

### Guards and coverage

`checkGuardedChanges` consumes events from `change` entries. Their
identities include context, change name, resolved target and entry tokens
without comments or layout. A carried-over entry can keep its earlier
review. A new entry requires a current review when a base exists.

`checkGuardedSources` checks the changed-file list against source paths
at both revisions and enforcing tests linked at the base. It avoids
reporting a second guard failure already covered by a model event.
A review is current when its whitespace-normalised summary is new to
the base. Without a base, file-triggered reviews must appear in changed
Shape files. See [Design Memory](/shapelang/concepts/design-memory/).

Coverage counts a source or effect reference only when its declaring
Shape file also changed. Deleting an old path can count as a move if
the same function now cites another changed path. An unchanged
attestation cannot cover a new edit. Bindings compare Shape text with
attestations removed, so editing an attestation alone cannot pretend
the bound content changed.

When `repositoryFiles` is present, the path checks can also report
missing cited files and globs that match nothing. These checks need
the repository list even when the changed-file list is empty.

## Comparing decisions

The comparison runs after ordinary checks. It asks two different
questions about a proposed edit.

**Did this edit hide a violation?** `checkRuleLoosening` restores an
edited or removed decision in a copy of the head. It also restores
trait lists, storage and the previous implementation mappings. It
compares mappings after applying `change` blocks so that reverting a
mapping leaves other edits in the same block intact. The comparison
keeps the head's functions, effects, relations
and source observations. Rechecking one edit at a time and then together
can reveal an error that individual reversions miss.

For example, adding a second implementation over another component's
file could make a function appear to have the right permissions. If
removing the added mapping reveals that ownership conflict, the error
names the mapping and the violation it concealed.

A renamed relation kind can also hide a dependency. `checkCustomKindRelations`
tries its previous built-in kind. For a new custom link it tries `calls`
between components and `provides` from component to resource in written
order. It reports a new violation only when the witness uses the
reinterpreted link.

**Did we lose a protection?** `findDecisionEdits` compares the effective
models, including applied changes. A disappeared protection matters even
if the code happens to obey it today. The comparison follows evidence for
moves and renames, including function and resource membership, storage,
fingerprints, equivalent clauses and unchanged text. It pairs declarations
only when the match is unambiguous.

The result separates blocking edits from notes such as added permissions
and changed reviews. A rule loosening already naming the edit takes
precedence over a duplicate decision edit. The original decision text
comes from the base. See the [CLI comparison guide](/shapelang/reference/cli/#rule-loosening-and-decision-edits).

## Graph witnesses

A witness is an example a reviewer can follow. The search must find one
quickly and choose the same one on every run.

**Steps.** `buildRelationTraversalGraph` expands `calls`, `callbacks`
and `provides` into one step each. `coordinated_call` supplies one per
consecutive pair. Custom kinds contribute none. Each outgoing list sorts
by target, relation kind and name, with declared effects following
relations between the same endpoints.

**Paths.** `findShortestPath` uses breadth-first search with a visited
set. It skips unresolved endpoints and invalid providers. A kind list
containing `provides` also follows complete authored effects from
components to resources. A grant alone contributes no step. Queries on
the same model and kind list share a graph. The first route to the
destination is a shortest witness.

**Cycles.** `findHypercycle` uses Tarjan's algorithm to find strongly
connected components. Within each cyclic component it searches from
each vertex for the shortest return path. Candidates compare by length,
then vertex sequence, then relation kind and name in codepoint order.
The report lists each relation once even when several steps came from it.

See [Relations and Graph Rules](/shapelang/concepts/relations/) for
worked examples.

## Adding a rule

1. Identify the contradiction and write a passing and failing case.
   Make sure a test loads each fixture.
2. Add any missing input to `model.ts` and the relevant lowerer. Give
   the diagnostic a source path, cause chain and text in `diagnostics.ts`.
3. Implement the check under `rules/`. Register it in `SEMANTIC_CHECKS`.
   Test precedence, stable ordering and equivalent full and cached checks.
4. Update `shape/checker.shape` and the
   [diagnostic reference](/shapelang/reference/diagnostics/). Check
   `RuleEngineDocs` in `shape/delivery.shape` and update any affected
   skills and review prompts.
5. Run the [contributor checks](https://github.com/timbrinded/shapelang/blob/master/CONTRIBUTING.md).

## Why rules are direct TypeScript checks

[Decision #39](https://github.com/timbrinded/shapelang/issues/39) kept
direct checks over typed indexes. A Datalog experiment reproduced a
missing-grant join and its evidence, but it did not reproduce final-forbid
precedence. Model indexes also carry details absent from the exported
facts, including rule clauses, guard transitions and accepted kinds of
context.

Revisit that decision if repeated joins dominate maintenance, profiling
identifies rule evaluation as a bottleneck or incremental checks need
tracked derivations. A replacement must preserve diagnostics, causes,
ordering, graph witnesses and packaging across supported targets.
