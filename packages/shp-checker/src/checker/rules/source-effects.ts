// Changed source checked against final forbids (`shp check --check-source-effects`).
// The CLI runs the lexical analyzer over the changed files and passes its hints
// in CheckOptions; this rule never opens a file. A hint counts only when its
// static target names a protected resource, so the check reads what the code
// does, not what the model claims about it.
import { analyzerTargetMatchesName } from "../../analyzer-shape.ts";
import type { AnalyzerHint, AnalyzerTargetIdentity } from "../../analyzer-types.ts";
import type { FunctionInfo, Model, ResourceInfo, SemanticDiagnostic } from "../model.ts";
import { findFinalForbidden } from "../derivations.ts";
import { localNameOf } from "../display.ts";
import { normalizeRepoPath } from "../globs.ts";
import { describeProvenance } from "../provenance.ts";
import { normalizeShapeSourcePath } from "../../shape-strings.ts";

/**
 * Test code, whose setup and teardown routinely empty protected tables: files
 * named `*.test.*` or `*.spec.*`, and anything under a `test`, `tests` or
 * `__tests__` directory.
 */
export const TEST_PATH = /(?:^|\/)(?:__tests__|tests?)\/|\.(?:test|spec)\.[^/]+$/;

/** Migration files, whose rollback undoes the migration that created the table. */
const MIGRATION_PATH = /(?:^|\/)migrations?\//;

type ResourceMatch = {
  resource: ResourceInfo;
  matchedBy: "storage" | "name";
};

export function checkSourceEffects(
  model: Model,
  hints: readonly AnalyzerHint[],
  repoRoot: string
): SemanticDiagnostic[] {
  const diagnostics: SemanticDiagnostic[] = [];
  for (const hint of hints) {
    const sourcePath = normalizeRepoPath(hint.sourcePath, repoRoot);
    const target = hint.target;
    if (
      target === undefined ||
      TEST_PATH.test(sourcePath) ||
      (hint.rollback === true && MIGRATION_PATH.test(sourcePath))
    ) {
      continue;
    }
    const identity: AnalyzerTargetIdentity = hint.targetIdentity ?? { kind: "orm", value: target };
    for (const { resource, matchedBy } of matchResources(identity, model)) {
      const forbid = findFinalForbidden(hint.effect, resource, model);
      if (forbid === undefined || declaredInFile(model, sourcePath, hint.effect, resource.name)) {
        continue;
      }
      const matchedProvenance =
        matchedBy === "storage"
          ? resource.storage.find((storage) =>
              analyzerTargetMatchesName(identity, storage.value, true)
            )?.provenance
          : resource.provenance;
      diagnostics.push({
        kind: "forbidden_effect_in_source",
        sourcePath,
        line: hint.line,
        effect: hint.effect,
        target: resource.name,
        sourceTarget: target,
        matchedBy,
        trait: forbid.trait,
        rule: forbid.rule,
        evidence: hint.evidence,
        filePath: resource.provenance.filePath,
        causedBy: [
          `${sourcePath}:${hint.line}: ${hint.effect} on ${target}`,
          describeProvenance(matchedProvenance),
          describeProvenance(resource.traits.get(forbid.trait)),
          describeProvenance(forbid.provenance)
        ]
      });
    }
  }
  return diagnostics;
}

/**
 * The resources a hint's target names: those with a matching `storage` value,
 * or failing that, those whose name equals the target, ignoring case.
 */
function matchResources(identity: AnalyzerTargetIdentity, model: Model): ResourceMatch[] {
  const resources = [...model.resources.values()];
  const byStorage = resources.filter((resource) =>
    resource.storage.some((storage) => analyzerTargetMatchesName(identity, storage.value, true))
  );
  if (byStorage.length > 0) {
    return byStorage.map((resource) => ({ resource, matchedBy: "storage" }));
  }
  const name = lastSegment(identity).toLowerCase();
  return resources
    .filter((resource) => localNameOf(resource.name).toLowerCase() === name)
    .map((resource) => ({ resource, matchedBy: "name" }));
}

function lastSegment(identity: AnalyzerTargetIdentity): string {
  return identity.kind === "sql"
    ? (identity.segments.at(-1)?.value ?? "")
    : (identity.value.split(".").at(-1) ?? identity.value);
}

/**
 * Whether a function cites this file, by `source` or by the effect's own
 * `evidence`, and declares the effect on the resource. Its forbidden effect is
 * then already reported once, against the function.
 */
function declaredInFile(
  model: Model,
  sourcePath: string,
  effect: string,
  resource: string
): boolean {
  return [...model.components.values()].some((component) =>
    [...component.functions.values()].some((fn) =>
      declaresEffectInFile(fn, sourcePath, effect, resource)
    )
  );
}

function declaresEffectInFile(
  fn: FunctionInfo,
  sourcePath: string,
  effect: string,
  resource: string
): boolean {
  if (fn.effects.kind !== "complete") {
    return false;
  }
  const sourceCited =
    fn.source !== undefined && normalizeShapeSourcePath(fn.source.path) === sourcePath;
  return fn.effects.entries.some(
    (entry) =>
      entry.term.name === effect &&
      entry.term.target === resource &&
      (sourceCited ||
        (entry.evidence !== undefined &&
          normalizeShapeSourcePath(entry.evidence.path) === sourcePath))
  );
}
