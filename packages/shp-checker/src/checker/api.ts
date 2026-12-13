// Public checker orchestration: the two entrypoints callers use to check Shape
// modules or files. checkShapeModules lowers the model, runs the ordered
// semantic checks, and runs binding enforcement unless `enforceBindings` is
// false; checkShapeFiles parses files first. Rule logic lives under
// checker/rules/, and checker/rules.ts fixes the order the rules run in.
import { resolve } from "node:path";
import type { ShapeModule } from "../language/generated/ast.ts";
import { parseShapeModule, type ParseDiagnostic } from "../parser.ts";
import type {
  BasePath,
  CheckModuleInput,
  CheckOptions,
  CheckResult,
  Fact,
  FunctionInfo,
  Model,
  NormalizedCheckOptions,
  SemanticDiagnostic,
  ShapeDiagnostic,
  SourceRefInfo
} from "./model.ts";
import { compareCodepointStrings, normalizeShapeSourcePath } from "../shape-strings.ts";
import { functionKey } from "./display.ts";
import { compareShapeDiagnostics } from "./diagnostics.ts";
import { lowerShapeModules, normalizeModuleInputs } from "./lowerer.ts";
import { checkCustomKindRelations, checkRuleLoosening } from "./loosening.ts";
import { findDecisionEdits, findEndpointRenames } from "./decision-edits.ts";
import { attachDecisions } from "./decisions.ts";
import { requireIsoCalendarDate } from "./iso-date.ts";
import { withSourceRelations } from "./rules/source-relations.ts";
import { checkBindings, runSemanticChecks } from "./rules.ts";
import { attestationKey } from "./rules/coverage.ts";
import { contextKey, reevaluationSummaryKey } from "./rules/guards.ts";
import { allContexts } from "./rules/context.ts";
import { normalizeRepoPath } from "./globs.ts";
import { removeAttestations, type AttestationRemoval } from "./attestation-text.ts";
import { moduleOriginForShapeFile } from "./symbols.ts";

export function checkShapeModules(
  modules: ShapeModule[] | CheckModuleInput[],
  options: CheckOptions = {}
): CheckResult {
  const inputs = normalizeModuleInputs(modules);
  return checkEffectiveShapeModel(inputs, lowerShapeModules(inputs), options);
}

/** Shared by the full and incremental checkers, including rule and decision comparisons. */
export function checkEffectiveShapeModel(
  inputs: CheckModuleInput[],
  headModel: Model,
  options: CheckOptions
): CheckResult {
  const baseInputs =
    options.baseModules === undefined ? undefined : normalizeModuleInputs(options.baseModules);
  const baseModel = baseInputs === undefined ? undefined : lowerShapeModules(baseInputs);
  const normalizedOptions = normalizeCheckOptions(options, baseModel);
  const result = checkLoweredShapeModel(headModel, normalizedOptions);
  if (!options.checkLoosening) {
    return result;
  }
  if (baseInputs === undefined || baseModel === undefined) {
    throw new Error("CheckOptions.checkLoosening requires CheckOptions.baseModules");
  }
  const composedOptions = { ...normalizedOptions, includeFacts: false };
  const loosening = checkRuleLoosening({
    head: inputs,
    base: baseInputs,
    headModel,
    baseModel,
    headDiagnostics: result.diagnostics.filter(isSemantic),
    check: (composed) =>
      checkLoweredShapeModel(composed, composedOptions).diagnostics.filter(isSemantic),
    repoRoot: normalizedOptions.repoRoot,
    repositoryFiles: normalizedOptions.repositoryFiles
  });
  const decisionEdits = findDecisionEdits(
    options.compareHeadFilesOnly
      ? lowerShapeModules(headFiles(baseInputs, inputs, normalizedOptions.repoRoot))
      : baseModel,
    headModel,
    normalizedOptions.repoRoot,
    { changed: normalizedOptions.changedFiles, deleted: normalizedOptions.deletedFiles }
  );
  const customKinds = checkCustomKindRelations(
    withSourceRelations(
      headModel,
      normalizedOptions.sourceRelationHints,
      normalizedOptions.repoRoot
    ),
    baseModel,
    findEndpointRenames(baseModel, headModel)
  );
  const looseningEdits = loosening.flatMap((diagnostic) =>
    diagnostic.kind === "rule_loosening" ? looseningEditParts(diagnostic.edit) : []
  );
  const edits = decisionEdits.edits
    .filter(
      ({ declaration }) => !looseningEdits.some((edit) => editNamesDeclaration(edit, declaration))
    )
    .map(({ diagnostic }) => diagnostic);
  const diagnostics = [
    ...result.diagnostics,
    ...quoteBaseDecisions([...loosening, ...customKinds], baseModel),
    ...edits
  ];
  const ok = diagnostics.every(isWarning);
  return {
    ...result,
    ok,
    exitCode: ok ? 0 : 1,
    diagnostics: diagnostics.toSorted(compareShapeDiagnostics),
    decisionChanges: decisionEdits.notes
  };
}

/** The edits a rule loosening report names: one, or several for a joint report. */
function looseningEditParts(edit: string): string[] {
  return edit.replace(/^makes these rule changes together: /, "").split("; ");
}

/** Whether a rule loosening edit is about `declaration`, given as `kind Name`. */
function editNamesDeclaration(edit: string, declaration: string): boolean {
  return edit.endsWith(` ${declaration}`) || edit.includes(` ${declaration} (renamed `);
}

/** The base inputs at the paths of the head inputs. */
function headFiles(
  baseInputs: CheckModuleInput[],
  headInputs: CheckModuleInput[],
  repoRoot: string
): CheckModuleInput[] {
  const paths = new Set(
    headInputs.flatMap((input) =>
      input.filePath === undefined ? [] : [normalizeRepoPath(input.filePath, repoRoot)]
    )
  );
  return baseInputs.filter(
    (input) =>
      input.filePath !== undefined && paths.has(normalizeRepoPath(input.filePath, repoRoot))
  );
}

/**
 * A loosening report quotes the decisions as the base recorded them. The
 * silenced errors come from the head model with one edit restored, so their
 * Decision lines would otherwise show a summary the same change rewrote, or
 * none when it deleted the rationale too.
 */
function quoteBaseDecisions(
  loosening: SemanticDiagnostic[],
  baseModel: Model
): SemanticDiagnostic[] {
  return loosening.map((diagnostic) =>
    diagnostic.kind === "rule_loosening"
      ? {
          ...diagnostic,
          silenced: diagnostic.silenced.map((silenced) => attachDecisions(baseModel, silenced))
        }
      : diagnostic
  );
}

function isSemantic(diagnostic: ShapeDiagnostic): diagnostic is SemanticDiagnostic {
  return diagnostic.kind !== "parse";
}

/**
 * Runs the authoritative semantic and binding pipeline over an already lowered
 * model. This is an internal reuse boundary for the incremental checker; public
 * callers should normally use {@link checkShapeModules}.
 */
export function checkLoweredShapeModel(
  model: Model,
  normalizedOptions: NormalizedCheckOptions
): CheckResult {
  const diagnostics: SemanticDiagnostic[] = [
    ...model.diagnostics,
    ...runSemanticChecks(model, normalizedOptions),
    ...(normalizedOptions.enforceBindings === false
      ? []
      : checkBindings(
          model,
          normalizedOptions.changedFiles ?? [],
          normalizedOptions.repoRoot,
          normalizedOptions.base
        ))
  ].map((diagnostic) =>
    normalizedOptions.allowUnknownEffects && diagnostic.kind === "unknown_effects"
      ? { ...diagnostic, severity: "warning" }
      : diagnostic
  );
  const ok = diagnostics.every(isWarning);

  return {
    ok,
    exitCode: ok ? 0 : 1,
    diagnostics: diagnostics.toSorted(compareShapeDiagnostics),
    facts: normalizedOptions.includeFacts ? model.facts.toSorted(compareFacts) : undefined
  };
}

function isWarning(diagnostic: ShapeDiagnostic): boolean {
  return (
    diagnostic.kind === "stale_attestation" ||
    diagnostic.kind === "ungoverned_changed_files" ||
    (diagnostic.kind === "unknown_effects" && diagnostic.severity === "warning")
  );
}

function compareFacts(left: Fact, right: Fact): number {
  return compareCodepointStrings(JSON.stringify(left), JSON.stringify(right));
}

/**
 * @internal Base inputs to guards, coverage and bindings. Decision comparisons
 * also need the full model and original declarations.
 */
export function summarizeBaseModel(
  baseModules: ShapeModule[] | CheckModuleInput[] | Model,
  repoRoot: string
): {
  attestationKeys: string[];
  attestationFreeTexts: [string, string][];
  reevaluationSummaries: string[];
  contextKeys: string[];
  functionSources: [string, BasePath][];
  traitNames: string[];
  changeEntryKeys: string[];
  enforcedBy: [string, BasePath[]][];
} {
  const model = Array.isArray(baseModules) ? lowerShapeModules(baseModules) : baseModules;
  const basePath = (path: string, filePath: string | undefined): BasePath => ({
    path: normalizeRepoPath(normalizeShapeSourcePath(path), repoRoot),
    declaredIn: filePath === undefined ? "" : normalizeRepoPath(filePath, repoRoot)
  });
  return {
    attestationKeys: model.attestations.map(attestationKey).toSorted(),
    functionSources: authoredFunctions(model).map((fn): [string, BasePath] => [
      functionKey(fn.component, fn.name),
      basePath(fn.source.path, fn.provenance.filePath)
    ]),
    traitNames: [...model.traits.keys()].toSorted(compareCodepointStrings),
    changeEntryKeys: [...new Set(model.changeEvents.map((event) => event.entryKey))].toSorted(
      compareCodepointStrings
    ),
    enforcedBy: allContexts(model)
      .filter(({ info }) => info.enforcedBy.length > 0)
      .map(({ kind, info }): [string, BasePath[]] => [
        contextKey(kind, info.name),
        info.enforcedBy.map((ref) => basePath(ref.path, info.provenance.filePath))
      ])
      .toSorted(([left], [right]) => compareCodepointStrings(left, right)),
    reevaluationSummaries: [
      ...new Set([...model.reevaluations.values()].map(reevaluationSummaryKey))
    ].toSorted(compareCodepointStrings),
    contextKeys: [
      ...[...model.rationales.keys()].map((name) => contextKey("rationale", name)),
      ...[...model.memories.keys()].map((name) => contextKey("memory", name))
    ].toSorted(),
    attestationFreeTexts: [...model.attestationFreeTexts]
      .map(([filePath, text]): [string, string] => [normalizeRepoPath(filePath, repoRoot), text])
      .toSorted(([left], [right]) => compareCodepointStrings(left, right))
  };
}

/** Each authored function that names a `source`, sorted by `Component.fn`. */
function authoredFunctions(model: Model): (FunctionInfo & { source: SourceRefInfo })[] {
  return [...model.components.values()]
    .flatMap((component) => [...component.functions.values()])
    .flatMap((fn) =>
      fn.source === undefined || fn.generatedAstCandidate ? [] : [{ ...fn, source: fn.source }]
    )
    .toSorted((left, right) =>
      compareCodepointStrings(
        functionKey(left.component, left.name),
        functionKey(right.component, right.name)
      )
    );
}

/**
 * Returns a function that deletes, from a module's source, each attestation
 * whose kind, path, and reason already exist in the base model.
 * Backs `shp attest prune`; the checker reports the same attestations as stale.
 */
export function staleAttestationPruner(
  baseModules: ShapeModule[] | CheckModuleInput[]
): (module: ShapeModule) => AttestationRemoval {
  const keys = new Set(lowerShapeModules(baseModules).attestations.map(attestationKey));
  return (module) => removeAttestations(module, (key) => keys.has(key));
}

/** @internal Shared by the full and incremental checker entrypoints. */
export function normalizeCheckOptions(
  options: CheckOptions,
  baseModel?: Model
): NormalizedCheckOptions {
  const repoRoot = resolve(options.repoRoot ?? process.cwd());
  const base =
    options.baseModules === undefined
      ? undefined
      : summarizeBaseModel(baseModel ?? options.baseModules, repoRoot);
  return {
    ...options,
    repoRoot,
    base:
      base === undefined
        ? undefined
        : {
            attestationKeys: new Set(base.attestationKeys),
            attestationFreeTexts: new Map(base.attestationFreeTexts),
            reevaluationSummaries: new Set(base.reevaluationSummaries),
            contextKeys: new Set(base.contextKeys),
            functionSources: new Map(base.functionSources),
            traitNames: new Set(base.traitNames),
            changeEntryKeys: new Set(base.changeEntryKeys),
            enforcedBy: new Map(base.enforcedBy)
          },
    freshnessDate:
      options.freshnessDate === undefined
        ? undefined
        : requireIsoCalendarDate(options.freshnessDate, "CheckOptions.freshnessDate")
  };
}

export async function checkShapeFiles(
  paths: string[],
  options: CheckOptions = {}
): Promise<CheckResult> {
  const parsedModules: { module: ShapeModule; filePath: string }[] = [];
  const parseDiagnostics: ParseDiagnostic[] = [];

  for (const filePath of paths) {
    try {
      const source = await Bun.file(filePath).text();
      const parsed = parseShapeModule(source, filePath);
      if (parsed.ok) {
        parsedModules.push({
          module: parsed.module,
          filePath
        });
      } else {
        parseDiagnostics.push(...parsed.diagnostics);
      }
    } catch (error) {
      parseDiagnostics.push({
        kind: "parse",
        filePath,
        message: error instanceof Error ? error.message : String(error)
      });
    }
  }

  if (parseDiagnostics.length > 0) {
    return {
      ok: false,
      exitCode: 2,
      diagnostics: parseDiagnostics
    };
  }

  const repoRoot = resolve(options.repoRoot ?? process.cwd());
  return checkShapeModules(
    parsedModules.map(({ module, filePath }) => ({
      module,
      filePath,
      origin: moduleOriginForShapeFile(filePath, repoRoot)
    })),
    options
  );
}
