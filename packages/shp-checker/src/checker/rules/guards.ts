import type { TargetKind } from "../../language/generated/ast.ts";
import type {
  BaseModel,
  BasePath,
  ContextObjectInfo,
  FunctionInfo,
  Model,
  ProtectedProperty,
  ReevaluationInfo,
  SemanticDiagnostic,
  ShapeTarget
} from "../model.ts";
import type { ContextKind } from "../../prelude.ts";
import type { IsoDateString } from "../iso-date.ts";
import { isIsoCalendarDate } from "../iso-date.ts";
import {
  displaySymbol,
  formatSourceRefInfo,
  functionKey,
  splitFunctionTarget
} from "../display.ts";
import { describeProvenance } from "../provenance.ts";
import {
  hasGuardAction,
  hasValidReevaluationForGuard,
  reevaluationValidationReasons,
  requiresReevaluation
} from "../derivations.ts";
import { normalizeShapeSourcePath } from "../../shape-strings.ts";
import { changedFileContext, provenanceFileChanged } from "./coverage.ts";
import { normalizeRepoPath } from "../globs.ts";
import {
  evaluateGuards,
  type GuardContext,
  type GuardedProperty,
  type GuardViolation
} from "../../memory-guards.ts";
import { allContexts } from "./context.ts";

/**
 * Reports each `on_change require ReEvaluation` guard that a `change` entry
 * fires without a satisfying reevaluation. Without a base, any valid
 * reevaluation of the guard satisfies it. With a base, an entry carried over
 * unchanged from the base keeps that rule, so a committed change block does not
 * fire again on every later change, but an entry this change adds or rewrites
 * is satisfied only by a reevaluation written for this change.
 */
export function checkGuardedChanges(model: Model, base?: BaseModel): SemanticDiagnostic[] {
  const contexts = buildGuardContexts(model, base);
  if (base === undefined) {
    return evaluateGuards(contexts, model.changeEvents).map(guardViolationDiagnostic);
  }
  const carried = model.changeEvents.filter((event) => base.changeEntryKeys.has(event.entryKey));
  const fresh = model.changeEvents.filter((event) => !base.changeEntryKeys.has(event.entryKey));
  const current = contexts.map((context) => ({
    ...context,
    satisfied: hasCurrentReevaluation(model, context.guardKind, context.guardName, base)
  }));
  return [...evaluateGuards(contexts, carried), ...evaluateGuards(current, fresh)].map(
    guardViolationDiagnostic
  );
}

/**
 * One guard context per rationale or memory with a guard action. With a base,
 * a context that existed at the base reads its `protects shape` labels against
 * the base's traits, so an empty trait added in the same change cannot narrow
 * it; a context the change adds reads them against the head, like the rest of
 * its new declaration.
 */
export function buildGuardContexts(model: Model, base?: BaseModel): GuardContext[] {
  const contexts: GuardContext[] = [];
  for (const { kind, info } of allContexts(model)) {
    if (!hasGuardAction(info)) {
      continue;
    }
    const traitBase = base?.contextKeys.has(contextKey(kind, info.name)) ? base : undefined;
    const requireClauses = info.guards
      .filter((guard) => requiresReevaluation(guard))
      .map((guard) => ({ provenance: guard.provenance }));
    const target = info.appliesTo ?? info.target;
    contexts.push({
      guardKind: kind,
      guardName: info.name,
      target,
      satisfied: hasValidReevaluationForGuard(model, kind, info.name),
      requireClauses,
      protects: info.protects.map((property) =>
        classifyProtectedProperty(model, property, target.kind, traitBase)
      ),
      transformClauses: info.forbiddenTransforms.map((guard) => ({
        label: guard.label,
        provenance: guard.provenance
      }))
    });
  }
  return contexts;
}

/**
 * Identity used to compare a reevaluation against the base model. Every field
 * that records the review is part of it, so the decision report can tell a
 * reevaluation carried over unchanged from one the change adds or rewrites.
 */
export function reevaluationKey(reevaluation: ReevaluationInfo): string {
  return JSON.stringify([
    reevaluation.satisfiesKind ?? "",
    reevaluation.satisfiesName ?? "",
    reevaluation.name,
    reevaluation.outcome ?? "",
    reevaluation.summary ?? "",
    reevaluation.reviewer ?? "",
    reevaluation.approver ?? "",
    reevaluation.decidedOn ?? "",
    reevaluation.evidence.map((ref) => `${ref.language}:${ref.path}`)
  ]);
}

/**
 * A reevaluation's summary with whitespace collapsed. A reevaluation counts as
 * written for a change only if no base reevaluation has the same summary, so
 * redating, renaming or re-pointing an old review does not make it new.
 */
export function reevaluationSummaryKey(reevaluation: ReevaluationInfo): string {
  return (reevaluation.summary ?? "").replace(/\s+/g, " ").trim();
}

export function contextKey(kind: ContextKind, name: string): string {
  return `${kind}:${name}`;
}

/**
 * A valid reevaluation of the guard written for this change: with a base, one
 * whose summary no base reevaluation has; without one, one declared in a
 * changed `.shape` file.
 */
function hasCurrentReevaluation(
  model: Model,
  kind: ContextKind,
  name: string,
  base: BaseModel | undefined,
  changed?: { set: Set<string>; repoRoot: string }
): boolean {
  return [...model.reevaluations.values()].some(
    (reevaluation) =>
      reevaluation.satisfiesKind === kind &&
      reevaluation.satisfiesName === name &&
      reevaluationValidationReasons(reevaluation, model).length === 0 &&
      (base === undefined
        ? changed !== undefined &&
          provenanceFileChanged(reevaluation.provenance, changed.set, changed.repoRoot)
        : !base.reevaluationSummaries.has(reevaluationSummaryKey(reevaluation)))
  );
}

/** Whether a source edit can be matched against the guard: its `protects` is empty or has an opaque entry. */
function guardsSourceEdits(
  model: Model,
  info: ContextObjectInfo,
  targetKind: TargetKind,
  base?: BaseModel
): boolean {
  const protects = info.protects.map((property) =>
    classifyProtectedProperty(model, property, targetKind, base)
  );
  return protects.length === 0 || protects.some((property) => property.kind === "opaque");
}

/**
 * Reports a guarded function that declares no `source`: a function an
 * `on_change require ReEvaluation` rationale or memory protects, where a source
 * edit can be matched against the guard. Without a `source`, editing the code
 * would never fire the guard.
 */
export function checkGuardedFunctionSources(model: Model): SemanticDiagnostic[] {
  const diagnostics: SemanticDiagnostic[] = [];
  for (const { kind, info } of allContexts(model)) {
    const clause = info.guards.find(requiresReevaluation);
    const target = info.appliesTo ?? info.target;
    if (!clause || target.kind !== "fn" || !guardsSourceEdits(model, info, target.kind)) {
      continue;
    }
    const fn = findFunction(model, target.name);
    if (!fn || fn.source !== undefined) {
      continue;
    }
    const restatedBy = restatingChange(model, fn);
    diagnostics.push({
      kind: "guarded_function_without_source",
      guardKind: kind,
      guard: info.name,
      target: target.name,
      ...(restatedBy === undefined ? {} : { restatedBy }),
      filePath: fn.provenance.filePath,
      causedBy: [describeProvenance(fn.provenance), describeProvenance(clause.provenance)]
    });
  }
  return diagnostics;
}

/**
 * The change entry that restated the function, as `modify fn` or as a
 * component entry. A restated function keeps only what the entry writes, so
 * an entry without `source` drops it.
 */
function restatingChange(model: Model, fn: FunctionInfo): string | undefined {
  const event = model.changeEvents.find(
    ({ kind, target }) =>
      kind === "target_changed" &&
      ((target.kind === "fn" && target.name === functionKey(fn.component, fn.name)) ||
        (target.kind === "component" && target.name === fn.component))
  );
  return event === undefined ? undefined : describeProvenance(event.provenance);
}

/**
 * Reports a changed file tied to an `on_change require ReEvaluation` guard,
 * unless a reevaluation of that guard was written for this change (see
 * hasCurrentReevaluation). Two kinds of file are tied to a guard:
 *
 * - the `source` of a guarded function, at the head or, with a base, at the
 *   base, so deleting or repointing the `source` line while editing the code
 *   still fires. A guard whose `protects` lists only properties a source edit
 *   cannot be matched against is skipped.
 * - an `enforced_by` test of the guarding rationale or memory, for any target
 *   kind, changed or deleted. With a base, the paths the base context listed
 *   count, whether or not the head still lists them, so dropping or
 *   repointing the link while editing the test still fires, and adding a link
 *   and its test together does not.
 *
 * A guard that already fires on a declared `change` is left to
 * `guarded_shape_changed`. With a base, a guard whose context the change adds
 * is skipped too: writing the context is its review.
 */
export function checkGuardedSources(
  model: Model,
  changedFiles: string[],
  repoRoot: string,
  base?: BaseModel
): SemanticDiagnostic[] {
  if (changedFiles.length === 0) {
    return [];
  }
  const changed = changedFileContext(changedFiles, repoRoot);
  const firedOnChange = new Set(
    checkGuardedChanges(model, base).flatMap((diagnostic) =>
      diagnostic.kind === "guarded_shape_changed"
        ? [contextKey(diagnostic.guardKind, diagnostic.guard)]
        : []
    )
  );
  const diagnostics: SemanticDiagnostic[] = [];

  for (const { kind, info } of allContexts(model)) {
    const clause = info.guards.find(requiresReevaluation);
    const target = info.appliesTo ?? info.target;
    const key = contextKey(kind, info.name);
    if (!clause || (base !== undefined && !base.contextKeys.has(key)) || firedOnChange.has(key)) {
      continue;
    }
    const triggers = [
      ...sourceTriggers(model, info, target, repoRoot, base),
      ...enforcingTestTriggers(kind, info, repoRoot, base)
    ].filter((trigger) => changed.set.has(trigger.changedFile));
    if (
      triggers.length === 0 ||
      hasCurrentReevaluation(model, kind, info.name, base, { set: changed.set, repoRoot })
    ) {
      continue;
    }
    const seen = new Set<string>();
    for (const trigger of triggers) {
      if (seen.has(trigger.changedFile)) {
        continue;
      }
      seen.add(trigger.changedFile);
      diagnostics.push({
        kind: "guarded_source_changed",
        guardKind: kind,
        guard: info.name,
        targetKind: target.kind,
        target: target.name,
        changedFile: trigger.changedFile,
        trigger: trigger.kind,
        missingReevaluation: `reevaluation satisfying ${kind} ${displaySymbol(info.name)}`,
        filePath: info.provenance.filePath,
        causedBy: [trigger.cause, describeProvenance(clause.provenance)]
      });
    }
  }
  return diagnostics;
}

type GuardTrigger = {
  kind: "source" | "enforcing_test";
  changedFile: string;
  cause: string;
};

/** The guarded function's `source` path at the head and, with a base, at the base. */
function sourceTriggers(
  model: Model,
  info: ContextObjectInfo,
  target: ShapeTarget,
  repoRoot: string,
  base: BaseModel | undefined
): GuardTrigger[] {
  if (target.kind !== "fn" || !guardsSourceEdits(model, info, target.kind, base)) {
    return [];
  }
  const fn = findFunction(model, target.name);
  const [component, functionName] = splitFunctionTarget(target.name);
  const baseSource =
    component && functionName
      ? base?.functionSources.get(functionKey(component, functionName))
      : undefined;
  const headSource = fn?.source?.path;
  const triggers: GuardTrigger[] = [];
  if (headSource !== undefined && fn !== undefined) {
    triggers.push({
      kind: "source",
      changedFile: normalizeRepoPath(normalizeShapeSourcePath(headSource), repoRoot),
      cause: describeProvenance(fn.provenance)
    });
  }
  if (baseSource !== undefined) {
    triggers.push({
      kind: "source",
      changedFile: baseSource.path,
      cause: describeBasePath(baseSource, `fn ${displaySymbol(target.name)} source`)
    });
  }
  return triggers;
}

/**
 * The context's `enforced_by` paths: without a base, those the head lists;
 * with one, those the base context listed, cited from the head when it still
 * lists them.
 */
function enforcingTestTriggers(
  kind: ContextKind,
  info: ContextObjectInfo,
  repoRoot: string,
  base: BaseModel | undefined
): GuardTrigger[] {
  const head = new Map(
    info.enforcedBy.map((ref) => [
      normalizeRepoPath(normalizeShapeSourcePath(ref.path), repoRoot),
      describeProvenance({
        ...info.provenance,
        label: `${info.provenance.label} enforced_by ${formatSourceRefInfo(ref)}`
      })
    ])
  );
  const label = `${kind} ${displaySymbol(info.name)} enforced_by`;
  const paths =
    base === undefined
      ? [...head.keys()].map((path) => ({ path, cause: head.get(path) ?? "" }))
      : (base.enforcedBy.get(contextKey(kind, info.name)) ?? []).map((basePath) => ({
          path: basePath.path,
          cause: head.get(basePath.path) ?? describeBasePath(basePath, label)
        }));
  return paths.map(({ path, cause }) => ({ kind: "enforcing_test", changedFile: path, cause }));
}

/** A cause line for a path read from the base model, in the `file: declaration` form. */
function describeBasePath(basePath: BasePath, label: string): string {
  return `base ${basePath.declaredIn}: ${label} ${basePath.path}`;
}

function findFunction(model: Model, target: string): FunctionInfo | undefined {
  const [component, functionName] = splitFunctionTarget(target);
  return component && functionName
    ? model.components.get(component)?.functions.get(functionName)
    : undefined;
}

/**
 * Classify a stored protected property for guard matching. A description is
 * detectable only on a function target; a `shape` value is detectable when it
 * resolves to a real trait (built-in or declared) that, with a base, the base
 * also has. Everything else is opaque and forces coarse matching.
 */

export function classifyProtectedProperty(
  model: Model,
  property: ProtectedProperty,
  targetKind: TargetKind,
  base?: BaseModel
): GuardedProperty {
  if (property.kind === "description") {
    return targetKind === "fn" ? { kind: "description" } : { kind: "opaque" };
  }
  if (property.kind === "shape") {
    // Prelude shape traits are seeded into model.traits, so the effective model
    // alone decides whether the protected name is a real trait. With a base,
    // the trait must also exist there, so a trait added in the same change
    // cannot narrow the guard.
    const resolved = property.resolvedValue ?? property.value;
    if (model.traits.has(resolved) && (base === undefined || base.traitNames.has(resolved))) {
      return { kind: "shapeTrait", trait: resolved, display: property.value };
    }
  }
  return { kind: "opaque" };
}

export function guardViolationDiagnostic(
  violation: GuardViolation
): Extract<SemanticDiagnostic, { kind: "guarded_shape_changed" }> {
  return {
    kind: "guarded_shape_changed",
    guardKind: violation.guardKind,
    guard: violation.guardName,
    targetKind: violation.target.kind,
    target: violation.target.name,
    changedProperty: violation.change?.label,
    changeKind: violation.change?.kind,
    missingReevaluation: `reevaluation satisfying ${violation.guardKind} ${displaySymbol(violation.guardName)}`,
    filePath: violation.changeProvenance.filePath,
    causedBy: [
      describeProvenance(violation.changeProvenance),
      describeProvenance(violation.guardProvenance)
    ]
  };
}

/**
 * Reports design memory whose `review_by` date is strictly before `asOf`.
 * Only valid ISO `YYYY-MM-DD` calendar dates are enforced; any other or missing
 * `review_by` value is skipped rather than reported.
 */

export function checkFreshness(model: Model, asOf: IsoDateString): SemanticDiagnostic[] {
  const diagnostics: SemanticDiagnostic[] = [];

  for (const { kind, info } of allContexts(model)) {
    if (!info.reviewBy || !isIsoCalendarDate(info.reviewBy) || info.reviewBy >= asOf) {
      continue;
    }

    const target = info.appliesTo ?? info.target;
    diagnostics.push({
      kind: "stale_memory",
      guardKind: kind,
      guard: info.name,
      targetKind: target.kind,
      target: target.name,
      reviewBy: info.reviewBy,
      asOf,
      filePath: info.provenance.filePath,
      causedBy: [describeProvenance(info.provenance)]
    });
  }

  return diagnostics;
}
