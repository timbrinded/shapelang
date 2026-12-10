// Changed source checked against final forbids (`shp check --check-source-effects`).
// The CLI runs the lexical analyzer over the changed files and passes its hints
// in CheckOptions; this rule never opens a file. A hint counts only when its
// static target names a protected resource, so the check reads what the code
// does, not what the model claims about it.
import type { AnalyzerHint, AnalyzerTargetIdentity } from "../../analyzer-types.ts";
import type { FunctionInfo, Model, ResourceInfo, SemanticDiagnostic } from "../model.ts";
import { findFinalForbidden } from "../derivations.ts";
import { localNameOf } from "../display.ts";
import { normalizeRepoPath } from "../globs.ts";
import { describeProvenance } from "../provenance.ts";
import { normalizeShapeSourcePath } from "../../shape-strings.ts";

/** Test files, whose teardown routinely empties protected tables. */
const TEST_PATH = /(?:^|\/)__tests__\/|\.(?:test|spec)\.[^/]+$/;

/** A migration's rollback, which undoes the migration that created the table. */
const ROLLBACK_ANCHOR = "down";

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
      hint.sourceAnchor === ROLLBACK_ANCHOR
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
          ? resource.storage.find((storage) => targetMatchesStorage(identity, storage.value))
              ?.provenance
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
    resource.storage.some((storage) => targetMatchesStorage(identity, storage.value))
  );
  if (byStorage.length > 0) {
    return byStorage.map((resource) => ({ resource, matchedBy: "storage" }));
  }
  const name = lastSegment(identity).toLowerCase();
  return resources
    .filter((resource) => localNameOf(resource.name).toLowerCase() === name)
    .map((resource) => ({ resource, matchedBy: "name" }));
}

/**
 * Matches the way `shp analyze` compares targets: SQL segment by segment,
 * unquoted segments ignoring case; library-call names ignoring case and
 * underscores. When one side names a schema and the other does not, only the
 * table names are compared, so `public.revisions` matches a `storage` value of
 * `revisions`, and `revisions` matches one of `public.revisions`.
 */
function targetMatchesStorage(identity: AnalyzerTargetIdentity, storage: string): boolean {
  const storageSegments = storage.split(".");
  const targetSegments =
    identity.kind === "sql"
      ? identity.segments
      : identity.value.split(".").map((value) => ({ value, quoted: false }));
  const length = Math.min(storageSegments.length, targetSegments.length);
  const declared = storageSegments.slice(-length);
  return targetSegments.slice(-length).every((segment, index) => {
    const name = declared[index] ?? "";
    if (segment.quoted) {
      return segment.value === name;
    }
    return identity.kind === "sql"
      ? segment.value.toLowerCase() === name.toLowerCase()
      : libraryNameKey(segment.value) === libraryNameKey(name);
  });
}

function lastSegment(identity: AnalyzerTargetIdentity): string {
  return identity.kind === "sql"
    ? (identity.segments.at(-1)?.value ?? "")
    : (identity.value.split(".").at(-1) ?? identity.value);
}

function libraryNameKey(name: string): string {
  return name.toLowerCase().replaceAll("_", "");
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
