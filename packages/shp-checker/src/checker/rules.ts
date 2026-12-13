// Semantic rule engine orchestration. Domain checks live under checker/rules/*
// and this file owns only the deterministic ordering registry plus the public
// binding-rule re-export used by the checker API.
import type { Model, NormalizedCheckOptions, SemanticDiagnostic } from "./model.ts";
import { attachDecisions } from "./decisions.ts";
import { checkRules, checkTraitApplications, checkTraits } from "./rules/declarations.ts";
import {
  checkContextTargets,
  checkReevaluations,
  checkRequiredContext,
  checkRequiredDescriptions
} from "./rules/context.ts";
import { checkCoverage, checkStaleAttestations } from "./rules/coverage.ts";
import {
  checkCitedPaths,
  checkFunctionImplementations,
  checkUnmatchedPathGlobs
} from "./rules/paths.ts";
import { checkCandidateEffectFingerprints, checkFunctions } from "./rules/functions.ts";
import { withSourceRelations } from "./rules/source-relations.ts";
import { checkSourceEffects } from "./rules/source-effects.ts";
import {
  checkFreshness,
  checkGuardedChanges,
  checkGuardedFunctionSources,
  checkGuardedSources
} from "./rules/guards.ts";
import { checkResolvedNames } from "./rules/names.ts";
import {
  checkFingerprintExpectations,
  checkForbiddenPaths,
  checkHypercycles,
  checkProvidesRules
} from "./rules/relations.ts";

export { checkBindings } from "./rules/coverage.ts";

/**
 * The deterministic order semantic checks run in. runSemanticChecks flattens
 * this list and the checker API appends binding enforcement (which CheckOptions
 * gates) after it, so the order here is the single source of truth and is
 * covered by tests. Each diagnostic then gets the text of the decisions behind
 * it (checker/decisions.ts). Guarded-change, guarded-source, freshness,
 * source-effect, source-relation, coverage, stale-attestation, and cited-path checks read
 * CheckOptions; every other check ignores its second argument.
 */
export const SEMANTIC_CHECKS: ReadonlyArray<
  (model: Model, options: NormalizedCheckOptions) => SemanticDiagnostic[]
> = [
  (model) => checkResolvedNames(model),
  (model) => checkRules(model),
  (model) => checkTraits(model),
  (model) => checkTraitApplications(model),
  (model) => checkFingerprintExpectations(model),
  (model) => checkCandidateEffectFingerprints(model),
  (model) => checkContextTargets(model),
  (model) => checkRequiredContext(model),
  (model) => checkRequiredDescriptions(model),
  (model) => checkReevaluations(model),
  (model, options) => checkGuardedChanges(model, options.base),
  (model) => checkGuardedFunctionSources(model),
  (model, options) =>
    checkGuardedSources(model, options.changedFiles ?? [], options.repoRoot, options.base),
  (model, options) => (options.freshnessDate ? checkFreshness(model, options.freshnessDate) : []),
  (model) => checkFunctions(model),
  (model, options) => checkFunctionImplementations(model, options.repoRoot),
  (model, options) =>
    options.sourceEffectHints
      ? checkSourceEffects(model, options.sourceEffectHints, options.repoRoot)
      : [],
  (model, options) => {
    const graph = withSourceRelations(model, options.sourceRelationHints, options.repoRoot);
    return [
      ...checkProvidesRules(graph),
      ...checkForbiddenPaths(graph),
      ...checkHypercycles(graph)
    ];
  },
  (model, options) =>
    checkCoverage(
      model,
      options.changedFiles ?? [],
      options.repoRoot,
      options.base,
      options.deletedFiles
    ),
  (model, options) => (options.base ? checkStaleAttestations(model, options.base) : []),
  (model, options) =>
    options.repositoryFiles
      ? checkCitedPaths(model, options.repositoryFiles, options.repoRoot)
      : [],
  (model, options) =>
    options.repositoryFiles
      ? checkUnmatchedPathGlobs(model, options.repositoryFiles, options.repoRoot)
      : []
];

export function runSemanticChecks(
  model: Model,
  options: NormalizedCheckOptions
): SemanticDiagnostic[] {
  return SEMANTIC_CHECKS.flatMap((check) => check(model, options)).map((diagnostic) =>
    attachDecisions(model, diagnostic)
  );
}
