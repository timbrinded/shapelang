---
title: Rule Evaluation
description: The ordered SEMANTIC_CHECKS registry and binding enforcement, how checks interact, how graph witnesses are chosen, how to add a rule, and why rules are direct TypeScript checks.
---

Rule evaluation runs after lowering. `runSemanticChecks` in `packages/shp-checker/src/checker/rules.ts` calls each entry of `SEMANTIC_CHECKS` in order, and `checkLoweredShapeModel` then runs `checkBindings` unless `enforceBindings` is `false`. Every check is a TypeScript function that reads the typed indexes of the lowered `Model` and returns `SemanticDiagnostic[]`. No check stops a later one, and no rule module reads `model.facts`. After the checks, `attachDecisions` in `decisions.ts` adds to each forbid and guard diagnostic the `rationale` and `memory` text behind it (summary, `why`, and owner), which `formatDiagnostics` prints as `Decision` lines. The checks themselves never read that text, so editing a summary cannot change which diagnostics a model produces. [Checker Pipeline](/shapelang/inside-shape/checker-pipeline/) covers the phases around this one and how the combined result is sorted. Checker module paths below are relative to `packages/shp-checker/src/checker/`; other paths are relative to the repository root.

## Inputs

Each check receives the `Model` and the `NormalizedCheckOptions`:

- The typed indexes described in [Fact Lowering](/shapelang/inside-shape/fact-lowering/#the-model): `resources`, `traits`, `components`, `hypergraph`, `candidateEffects`, `implementations`, `bindings`, `rules`, `rationales`, `memories`, `reevaluations`, `roles`, `policies`, `attestations`, `shapeUpdatePaths`, and `changeEvents`.
- The options. Only seven checks read them: `checkFreshness` reads `freshnessDate`; `checkGuardedSources`, `checkCoverage`, and `checkBindings` read `changedFiles`, `repoRoot`, and the base model derived from `baseModules`; `checkStaleAttestations` reads its attestation keys; `checkSourceEffects` reads `sourceEffectHints` and `repoRoot`; and `checkCitedPaths` reads `repositoryFiles` and `repoRoot`. `allowUnknownEffects` and `includeFacts` apply after the rules, in `checkLoweredShapeModel`.

Shared queries that more than one layer needs, such as `deriveFinalForbidsForResource`, `requirementsForTarget`, and `reevaluationValidationReasons`, live in `derivations.ts`.

## Registry

| Order | Function | Module | Diagnostic kinds | Reads options |
| --- | --- | --- | --- | --- |
| 1 | `checkResolvedNames` | `rules/names.ts` | `unknown_name`, `invalid_relation`, `invalid_rule` | no |
| 2 | `checkRules` | `rules/declarations.ts` | `invalid_rule` | no |
| 3 | `checkTraits` | `rules/declarations.ts` | `invalid_trait` | no |
| 4 | `checkTraitApplications` | `rules/declarations.ts` | `invalid_trait_application` | no |
| 5 | `checkFingerprintExpectations` | `rules/relations.ts` | `invalid_relation`, `fingerprint_mismatch` | no |
| 6 | `checkCandidateEffectFingerprints` | `rules/functions.ts` | `candidate_pin_fingerprint_mismatch` | no |
| 7 | `checkContextTargets` | `rules/context.ts` | `invalid_context_target`, `context_target_mismatch` | no |
| 8 | `checkRequiredContext` | `rules/context.ts` | `missing_required_context` | no |
| 9 | `checkRequiredDescriptions` | `rules/context.ts` | `missing_required_description` | no |
| 10 | `checkReevaluations` | `rules/context.ts` | `invalid_reevaluation` | no |
| 11 | `checkGuardedChanges` | `rules/guards.ts` | `guarded_shape_changed` | `baseModules` |
| 12 | `checkGuardedFunctionSources` | `rules/guards.ts` | `guarded_function_without_source` | no |
| 13 | `checkGuardedSources` | `rules/guards.ts` | `guarded_source_changed` | `changedFiles`, `repoRoot`, `baseModules` |
| 14 | `checkFreshness` | `rules/guards.ts` | `stale_memory` | `freshnessDate`; runs only when it is set |
| 15 | `checkFunctions` | `rules/functions.ts` | `unsafe_effects`, `unknown_effects`, `final_forbidden_effect`, `missing_grant` | no |
| 16 | `checkFunctionImplementations` | `rules/paths.ts` | `function_outside_implementation` | `repoRoot` |
| 17 | `checkSourceEffects` | `rules/source-effects.ts` | `forbidden_effect_in_source` | `sourceEffectHints`, `repoRoot`; runs only when `sourceEffectHints` is set |
| 18 | `checkProvidesRules` | `rules/relations.ts` | `forbidden_provides` | no |
| 19 | `checkForbiddenPaths` | `rules/relations.ts` | `invalid_rule`, `forbidden_path` | no |
| 20 | `checkHypercycles` | `rules/relations.ts` | `invalid_rule`, `forbidden_hypercycle` | no |
| 21 | `checkCoverage` | `rules/coverage.ts` | `missing_shape_update`, `ungoverned_changed_files` (a warning) | `changedFiles`, `repoRoot`, `baseModules` |
| 22 | `checkStaleAttestations` | `rules/coverage.ts` | `stale_attestation` (a warning) | `baseModules`; runs only when it is set |
| 23 | `checkCitedPaths` | `rules/paths.ts` | `missing_cited_path` | `repositoryFiles`, `repoRoot`; runs only when `repositoryFiles` is set |
| 24 | `checkUnmatchedPathGlobs` | `rules/paths.ts` | `unmatched_path_glob` | `repositoryFiles`, `repoRoot`; runs only when `repositoryFiles` is set |
| after the registry | `checkBindings` | `rules/coverage.ts` | `missing_bound_docs_change` | `changedFiles`, `repoRoot`, `baseModules`; skipped when `enforceBindings` is `false` |

With `checkLoosening` and `baseModules` set (`shp check --check-loosening`), `checkShapeModules` then calls `checkRuleLoosening` in `loosening.ts`, outside the registry, which reports `rule_loosening`. It compares the rule-layer declarations, trait lists, and resource `storage` values of the authored modules with the base by module, declaration kind, and name, ignoring layout and comments. For each one the change removed or edited, it builds a copy of the input modules with that declaration, trait list, or storage value put back, lowers and checks the copy with the same options, and keeps the rule-violation diagnostics absent from the first result. It never mutates the parsed modules; the copies share their unchanged declarations. It then reads relations of a custom kind (`checkCustomKindRelations`): each relation of a non-prelude kind that is new in the change, or whose kind changed from a prelude kind, is relabelled in one more copy, as `provides` when it connects a component to a resource, as `calls` otherwise, or with its base kind. One check of that copy finds the new `forbidden_provides`, `forbidden_path`, and `forbidden_hypercycle` diagnostics, and each is attributed to the relabelled relations its witness names. [Rule loosening and decision edits](/shapelang/reference/cli/#rule-loosening-and-decision-edits) lists which diagnostic kinds count.

In the same call, `checkShapeModules` lowers the base modules and passes both lowered models to `findDecisionEdits` in `decision-edits.ts`, so `change` blocks are already applied and names already resolved. It first follows renames and moves by what each declaration holds:

- a component follows its functions and owned resources to the one component that gained the most of them, when it is gone or kept its name but lost all of them; a component that left nothing to follow is paired with a new one when each is the only one in its module;
- a resource follows its `storage` or `fingerprint` to the one resource that now has it, or its base owner to the one new resource it owns instead; when the old name still exists, it moves only when its storage moved, or when nothing owns it any more and the new resource keeps its local name;
- a rule clause is kept when any rule with no extra `when` condition still forbids it, so a rule moved to another module, renamed, merged into another rule, or split into several rules passes; a rule's subject name, such as `T`, does not matter; a rule follows its local name into another module, or else the one new rule that keeps the most of its clauses, so a rule with no `forbid` can move too;
- a trait follows its local name into another module, or else its unchanged forbids; a memory or rationale its local name, or else its unchanged text and target; an implementation its paths, component and `on_change`, or else its local name, or else its component and `on_change`; and a binding its local name.

Each kind is paired by one signature after another, and a pair is made only when no other declaration on either side has the same signature. So an empty declaration left under an old name does not keep a rule or trait away from the code it protected: a resource that moved keeps its forbids under both names. It then reports `decision_edit` for each rule or trait removed or narrowed, final forbid lost from a resource, rationale or memory removed or rewritten, `enforced_by` test dropped from a rationale or memory, governed implementation removed, and binding removed. A reevaluation the change adds or rewrites gets a note in `CheckResult.decisionChanges`, a rewrite listing the fields that changed, and a second note when its `evidence` names a path some context lists in `enforced_by` and the changed-file list holds. An `enforced_by` path the change deletes (in `deletedFiles`) while the context now lists a new changed path is paired with it as a move, noted rather than reported. A `decision_edit` about a declaration that a `rule_loosening` already names is dropped. Its other findings, such as added grants and new reevaluations, go to `CheckResult.decisionChanges` and do not fail the check.

Lowering, not the registry, reports `duplicate_declaration`, `duplicate_fingerprint`, `ambiguous_name`, `invalid_candidate_effect`, `invalid_require_context`, `invalid_implementation`, `invalid_change`, and `invalid_review_by`, as well as some `invalid_relation` and `unknown_name` diagnostics.

Diagnostic order does not depend on the `SEMANTIC_CHECKS` order: `checkLoweredShapeModel` sorts every result by kind, then by rendered text. The printed form of each kind, and how to fix it, is in [Diagnostics](/shapelang/reference/diagnostics/).

## Interactions

These behaviours span more than one check, or a check and the result assembly. The user-facing rules are taught in [Effect Model](/shapelang/concepts/effect-model/), [Design Memory](/shapelang/concepts/design-memory/), and [Keep the Model Current](/shapelang/guides/keep-model-current/).

- **Final-forbid precedence.** For each entry of a complete effect summary, `checkFunctions` first looks at the target. When the target is a declared resource, it checks final forbids with `findFinalForbidden`. A match emits `final_forbidden_effect` and skips the grant check for that entry, so no `missing_grant` is reported for it. When the target is not a declared resource, the final-forbid check is skipped, the grant check still runs, and `checkResolvedNames` also reports `unknown_name`. An entry with no `<Resource>` target skips both checks. Rationale, memory, reevaluations, and attestations never suppress either diagnostic, and a grant never suppresses `final_forbidden_effect`.
- **Memory is not a waiver.** Memory can satisfy required design context and create review obligations, but it does not suppress final forbids, missing grants, or other hard model failures. `checkFunctions`, the relation checks, and coverage never read `rationales`, `memories`, or `reevaluations`, and attestations are read only by `checkCoverage`, `checkBindings`, and `checkStaleAttestations`.
- **Unknown-effects severity.** `checkFunctions` reports each function with `effects unknown` as `unknown_effects` with severity `error`, and skips that function's final-forbid and grant checks. It skips functions from generated-AST modules (`shouldIgnoreUnknownEffectsDiagnostic`, which reads `FunctionInfo.generatedAstCandidate`). Under `allowUnknownEffects`, `checkLoweredShapeModel` downgrades every `unknown_effects` diagnostic to `warning`; no other kind changes, and a result that holds only these warnings passes.
- **The current-file filter.** With an empty changed-file list, `checkCoverage` and `checkBindings` report nothing. Otherwise `changedFileContext` normalizes the list against `repoRoot`, and a Shape-update ref counts only when `provenanceFileChanged` finds its declaring `.shape` file in that list. An attestation follows the same rule unless `baseModules` is set; then `isCurrentAttestation` counts it only when its `attestationKey` (kind, path, and reason) is absent from the lowered base model. With a base, `checkBindings` also skips a triggering `.shape` file whose text without attestations (`model.attestationFreeTexts`, kept per file and absent for a module built in code) equals the base version's, so a change that only adds or deletes attestations, such as `shp attest prune`, never demands a bound docs change. The incremental checker keys cached results on the base model's attestation keys and attestation-free texts, so a different base re-runs the checks. The attestation, governed-path, and binding rules applied after this filter are in [Keep the Model Current](/shapelang/guides/keep-model-current/).
- **Cited paths.** When the caller passes `repositoryFiles` (`shp check --check-cited-paths`), `checkCitedPaths` collects every function's `source` path and complete-effect `evidence` paths, reading `model.components` directly because `shapeUpdatePaths` leaves out generated AST functions, every candidate effect's `source`, every `evidence` and `enforced_by` path of rationale, memory, and reevaluation, and every memory `observed` path, and reports each one missing from the list once, with every citing declaration as its cause. Attestation sources are exempt, since attesting a deletion names a removed file. With the same list, `checkUnmatchedPathGlobs` reports `unmatched_path_glob` for each implementation `paths` glob and binding `when_changed` or `require_changed` glob that matches no listed file, since such a pattern governs nothing; a binding is satisfied by any one of its `require_changed` paths, so a typo there would otherwise hide. The checker reads no files; the list is part of the incremental checker's cache key.
- **Source effects.** When the caller passes `sourceEffectHints` (`shp check --check-source-effects`, not in the pinned release yet), the CLI has already run the lexical analyzer over the changed source files; the checker reads no files. `checkSourceEffects` skips hints without a static target, hints in test code (files named `*.test.*` or `*.spec.*`, or under a `test/`, `tests/`, or `__tests__/` directory), and hints in the rollback of a migration file (under a `migration/` or `migrations/` directory). It matches each remaining target to resources, by `storage` value first and by resource name, ignoring case, only when no storage matches, and asks `findFinalForbidden` whether a final forbid covers the effect on each one. It never consults the function declarations or attestations for the file, except that a function citing the file by `source` or effect `evidence` and declaring the same effect on the same resource suppresses the hint, because `checkFunctions` already reports it as `final_forbidden_effect`. `attachDecisions` treats `forbidden_effect_in_source` like `final_forbidden_effect`, and the loosening check counts it as a rule violation. The hints are part of the incremental checker's cache key.
- **Moved files.** With `baseModules` set, `checkCoverage` also covers a changed path that no function cites any more when the caller lists it in `deletedFiles` (`shp check` lists every changed path that no longer exists) and a function whose `source` named it in the base model (`BaseModel.functionSources`) now names another changed path from a changed `.shape` file. That is the record of a move under `git diff --no-renames`, which lists the old path as a deletion. A path that still exists is never covered this way. `deletedFiles` is part of the incremental checker's cache key.
- **Guards read change events and changed files.** `checkGuardedChanges` passes the contexts from `buildGuardContexts` and `model.changeEvents` to `evaluateGuards` in `packages/shp-checker/src/memory-guards.ts`. Change events come only from `change` declarations, including one per function that a `modify component` or `remove component` entry rewrites or drops, so editing a guarded declaration in place never raises `guarded_shape_changed`. Each event carries the key of the change entry that raised it (`changeEntryKey`: the context, the change name, the target the entry resolved to, and the entry's tokens without comments or layout). Without a base model, any valid reevaluation (`hasValidReevaluationForGuard`) satisfies every guard of the context it names. With one, an event whose entry key is in `BaseModel.changeEntryKeys` keeps that rule, and any other event is cleared only by a current reevaluation, as defined below. `fn`, `component`, `resource`, `relation`, `rule`, and `implementation` targets raise events. With a base, for a context in `BaseModel.contextKeys`, `classifyProtectedProperty` treats `protects shape X` as a detectable trait only when `X` is in `BaseModel.traitNames`, so an empty trait added in the same change cannot narrow an existing guard; a context the change adds reads its traits from the head.
- **Guards on code and tests.** `checkGuardedFunctionSources` reports `guarded_function_without_source` for a function targeted by an `on_change require ReEvaluation` guard that has no `source`, with `restatedBy` naming the `change` entry when one restated the function. `checkGuardedSources` covers the code side: for each `on_change require ReEvaluation` guard on a function whose `protects` block is empty or has an opaque entry, it reports `guarded_source_changed` when the function's `source` path at the head or, from `BaseModel.functionSources`, at the base, without its `#` anchor, is in the normalized changed-file list. For a guard of any target, it also reports one when an `enforced_by` path is in the list: the paths the head context lists without a base, and the paths `BaseModel.enforcedBy` records for the context with one, whether or not the head still lists them. Each changed file is reported once, with `trigger` set to `source` or `enforcing_test`. Only a current reevaluation clears it: one whose `reevaluationSummaryKey` (the summary with whitespace collapsed) is absent from the base model's `reevaluationSummaries`, or, without a base, one declared in a changed `.shape` file. It skips a context absent from the base, and a guard `checkGuardedChanges` already reported, since `guarded_shape_changed` covers it. The base model's reevaluation summaries, function sources with their declaring files, trait names, change entry keys, and enforced_by paths are part of the incremental checker's cache key.
- **Rule-derived final forbids.** `deriveFinalForbidsForResource` adds forbids from `rule` declarations that contain a `forbid final` member:
  - The subject name from `when T has TraitName` is the rule's generic binder. `checkRules` reports `invalid_rule` when a rule with a `forbid final` member has no `when` subject or more than one distinct subject.
  - Every `when` clause for the subject must match: the resource must carry each listed trait.
  - Each condition trait must be a marker trait with no type parameters, or have exactly one parameter explicitly bound to `Resource`, such as `AppendOnly<T: Resource>`. `resourceRuleConditionCompatibility` rejects unbound, non-`Resource`, and multiple parameters as `invalid_rule`, because the rule syntax cannot bind them to the subject.
  - An invalid or unresolved condition contributes no forbids.
  - A generic target such as `HardDelete<T>` binds to the matching resource. A concrete target such as `HardDelete<history::Revision>` stays that exact resource after module and import resolution.
  - Plain `forbid` members in a rule derive nothing.
  - A `final_forbidden_effect` from a rule names the first `when` trait as its trait, and carries the rule's name so its `Decision` lines quote the contexts on the rule as well as those on the resource.

## Graph witnesses

`forbid path` and `forbid hypercycle` share one step-graph builder, `buildRelationTraversalGraph` in `rules/relations.ts`, and report one shortest, canonical witness each.

**Step graph.** Each hyperedge contributes directed steps according to the traversal its kind declares in `PRELUDE_RELATION_KINDS` (`packages/shp-checker/src/prelude.ts`). `directed_pairs` kinds (`calls`, `callbacks`, `provides`) give one step, `members[0] → members[1]`. The `ordered_path` kind (`coordinated_call`) gives one step per consecutive pair of members. Other kinds give no steps. Only hyperedges whose kind is in the rule's kind list contribute; a `forbid hypercycle` with no `over` clause uses every kind. Each vertex's outgoing steps are sorted by target, then relation kind, then relation name, and the vertex list is sorted; every comparison is by codepoint.

**Paths.** `checkForbiddenPaths` reports `invalid_rule` for a `forbid path` whose endpoints are equal or whose kinds include one without traversal; `checkHypercycles` shares the kind check (`untraversableKindsReason`). It skips a rule whose endpoints are unresolved or ambiguous, which `checkResolvedNames` reports. `findShortestPath` builds the step graph from `validPathHyperedges` only: it leaves out hyperedges with an unresolved or ambiguous endpoint, and `provides` hyperedges whose provider is not a component or whose target is not a resource. When the kinds include `provides`, `declaredEffectSteps` adds one step from a component to each resource that one of its authored functions names in a complete effect summary; the step cites the first such function and effect by name, and sorts after a relation step between the same vertices. A breadth-first search from the source, with a visited set, returns the first path that reaches the target. That path has the fewest hops, with ties broken by the sorted step order, and the visited set makes the search terminate on cyclic graphs. Each `forbid path` member with a witness produces one `forbidden_path` diagnostic that lists every step.

**Hypercycles.** `findHypercycle` builds the step graph from all hyperedges, without endpoint filtering. It finds strongly connected components with Tarjan's algorithm, visiting vertices in sorted order, and keeps the components that contain a cycle: more than one vertex, or a step from a vertex to itself. Within each such component, a breadth-first search from every vertex finds the shortest cycle back to that vertex. Candidates are compared by length, then by their vertex sequence, then by each step's relation kind and name, all by codepoint, and the smallest across all components wins. The walk therefore starts at the codepoint-smallest vertex that lies on a shortest cycle. The witness lists the vertices as a closed walk and the relations in walk order, each relation once. `checkHypercycles` reports at most one diagnostic per `forbid hypercycle` member, and drops a repeat of the same set of relations within one rule.

Examples of both witnesses, and how a reviewer reads them, are in [Relations and Graph Rules](/shapelang/concepts/relations/).

## Adding a rule

A rule belongs in Shape when it rejects an incoherent or incomplete claim and can explain itself through lowered model data and provenance. It must not adjudicate taste. Before writing one, identify which index it reads, which declaration creates that data, which diagnostic a reviewer should see, and whether a reviewer can fix the problem without knowing checker internals.

1. If the rule needs data the model lacks, add the field to `Model` in `model.ts` and fill it in the matching lowerer under `lowering/`. Add a `Fact` variant as well only if `includeFacts` consumers should see the data.
2. Add the diagnostic variant to `SemanticDiagnostic` in `model.ts`, with `filePath` and a `causedBy` list built with `describeProvenance`. Add its case to `formatDiagnostic` in `diagnostics.ts`; `bun run typecheck` fails until the switch covers the new kind.
3. Write the check in the matching module under `rules/`, as a function that takes the `Model` (plus any option values it needs) and returns `SemanticDiagnostic[]`. Read typed indexes and `derivations.ts` helpers, never `model.facts`.
4. Add an entry to `SEMANTIC_CHECKS` in `rules.ts` that passes it the model and those option values.
5. Add a passing model under `fixtures/pass/<name>/` and a failing one under `fixtures/fail/<name>/`, and cases in `packages/shp-checker/src/checker.test.ts` that load them. `checker.test.ts` loads each fixture by path, so a fixture that no test names is never checked. The formatter round-trip test and `bun run format:check` do scan every fixture, so run `bun run format:shape` on new fixtures.
6. Document the printed form, cause, and fix in `docs-site/src/content/docs/reference/diagnostics.md`. The `RuleEngineDocs` binding in `shape/delivery.shape` requires a docs change when `rules.ts`, `rules/**`, `diagnostics.ts`, or `shape/checker.shape` changes.
7. Model the new function on `ShapeRuleEngine` in `shape/checker.shape`, with its `source` and complete effects. `packages/shp-checker/src/checker/**/*.ts` is governed by the `CheckerSource` implementation, so coverage fails unless a current Shape update or attestation names the changed rule module.
8. Run the contributor checks listed in [`CONTRIBUTING.md`](https://github.com/timbrinded/shapelang/blob/master/CONTRIBUTING.md).

## Why rules are direct TypeScript checks

Rules are TypeScript functions over the typed indexes (decided 2026-07-26, [issue #39](https://github.com/timbrinded/shapelang/issues/39)). The credible alternative was a Datalog-style engine over `model.facts`. The unexported spike in `packages/shp-checker/src/experiments/datalog-rule-engine-spike.ts` reproduces the production `missing_grant` diagnostic and its provenance with one anti-join rule:

```text
missing_grant(Component, Function, Effect, Target) :-
  effect(Component, Function, Effect, Target),
  component(Component),
  not grants(Component, Effect, Target).
```

It consumes the real `Fact[]` stream, carries structured provenance through positive matches, and selects output deterministically. Its tests compare the result field for field with the direct checker for passing, failing, targetless-effect, exact-join, provenance, and input-fact-order cases. A separate test confirms that the spike does not apply final-forbid precedence: for a `HardDelete` on an `AppendOnly` resource it reports a `missing_grant` that production suppresses.

The prototype shows that provenance can survive a relational join, but it does not show a clear maintenance, correctness, or performance benefit over the current rule modules. Direct checks keep one authoritative semantic implementation instead of two semantic representations of the same model. Each rule uses the model index that naturally represents its domain, TypeScript exhaustiveness and the existing domain types keep invalid states visible, and diagnostic precedence and witness selection remain explicit. A full migration would also need a richer fact contract and engine extensions: the fact stream is not a complete rule database, and some rule semantics depend on more than tuple membership:

- A `rule` fact records the rule name, not its conditions or forbidden actions.
- A `context_required` fact omits `satisfiedBy` and `requiresDescription`.
- Rationale and memory facts omit effective `applies_to`, freshness dates, and policy metadata.
- Change events used by guarded-change evaluation are not facts.
- Diagnostic precedence, such as final forbids suppressing a missing-grant diagnostic for the same effect, lives in direct control flow.
- Path and hypercycle checks depend on canonical graph traversal and witness selection, not only tuple membership.
- A `trait_final_forbid` fact is emitted for plain `forbid` members too and carries no `final` flag, and per-resource and rule-derived forbids are not facts.
- Declaration-level `modify` and `remove` change entries leave the replaced declaration's facts in the stream.

An in-house engine would also make Shape own rule safety, stratification, indexing, proof selection, and debugging. An external engine would still need adapters for provenance, diagnostic ordering, graph witnesses, Bun packaging, and the browser boundary, and no current maintenance or performance result justifies another production dependency. The accepted cost is that new rules may repeat simple lookup and anti-join code.

Reopen the decision only when at least one primary trigger holds and every parity requirement is met.

Primary triggers:

- Several new rules duplicate the same multi-relation join or recursive derivation logic, and a shared relational form materially reduces the implementation.
- Representative profiling identifies semantic rule evaluation, rather than parsing or lowering, as a meaningful bottleneck.
- An incremental-checking design needs dependency-tracked derived facts that direct indexes cannot provide cleanly.

Parity requirements:

- The fact contract represents every input used by the candidate rules without consulting side indexes.
- Differential tests cover the complete fixture corpus and compare diagnostic kind, fields, ordering, and causal witnesses.
- Final-forbid precedence, required-context satisfaction modes, changed-file rules, and guarded changes retain their current semantics.
- Path and hypercycle rules either preserve canonical shortest witnesses through a documented extension or remain specialized direct checks.
- Any external dependency passes offline release, binary packaging, browser, and supported-platform checks.
- Benchmarks use representative large models and show a benefit large enough to justify the added concepts.

Until then, new rules extend the direct modules under `rules/`, and facts remain inspection output. CI compiles the spike and runs its differential tests through `bun run typecheck` and `bun test`. Code review confirms that `packages/shp-checker/src/index.ts` does not export the spike and that `SEMANTIC_CHECKS` does not call it.

`experiments/semantic-kernel/` is a separate, isolated Rust and browser-WASM prototype that evaluates one rule over projected facts. The Shape rule `ExperimentalSemanticKernelIsolation` in `shape/runtime.shape` forbids a modeled `calls` path from `ShapeChecker`, `ShapeEditorServices`, or `ShpCli` to `ExperimentalSemanticKernel`. Its protocol, measurements, and adoption criteria are in the README of [`experiments/semantic-kernel/`](https://github.com/timbrinded/shapelang/tree/master/experiments/semantic-kernel).
