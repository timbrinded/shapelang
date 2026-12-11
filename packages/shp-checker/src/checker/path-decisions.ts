// `shp decisions`: which recorded decisions apply to a file. A path reaches
// declarations through a function's `source` or effect `evidence`, an
// implementation's `paths`, a binding's `when_changed`, or a memory's or
// rationale's `enforced_by`. From those it collects the components in play,
// the resources they own or touch, and the memories, rationales, rules and
// final forbids on any of them. Only authored declarations count: generated
// AST modules mirror every source file and record no decision.
//
// Whether an edit to the path will require a reevaluation is not worked out
// here: it is what checkGuardedSources reports for a change to that path alone,
// so the answer cannot drift from what `shp check --changed-files` enforces.
import type { ShapeModule } from "../language/generated/ast.ts";
import type { ContextKind } from "../prelude.ts";
import type {
  CheckModuleInput,
  DecisionText,
  MemoryInfo,
  Model,
  RationaleInfo,
  RuleInfo,
  ShapeTarget
} from "./model.ts";
import { compareCodepointStrings, normalizeShapeSourcePath } from "../shape-strings.ts";
import {
  displaySymbol,
  formatDecisionLine,
  formatTarget,
  formatTerm,
  functionKey,
  splitFunctionTarget,
  splitQualifiedName
} from "./display.ts";
import { deriveFinalForbidsForResource, requiresReevaluation } from "./derivations.ts";
import { decisionText } from "./decisions.ts";
import { globMatches, normalizeRepoPath } from "./globs.ts";
import { lowerShapeModules, normalizeModuleInputs } from "./lowerer.ts";
import { ruleMemberLines } from "./query.ts";
import { allContexts } from "./rules/context.ts";
import { checkGuardedSources, classifyProtectedProperty, contextKey } from "./rules/guards.ts";
import { compareKindName } from "./sort.ts";
import { moduleOriginForShapeFile } from "./symbols.ts";

/** Whether editing the path will make `shp check --changed-files` require a reevaluation. */
export type ReevaluationRequirement =
  | { required: true; trigger: "source" | "enforcing_test" }
  | { required: false; reason: string };

export type PathDecisionContext = {
  decision: DecisionText;
  target: ShapeTarget;
  status?: string;
  reevaluation: ReevaluationRequirement;
};

export type PathFinalForbid = { resource: string; term: string; declaredBy: string };

export type PathDecisions = {
  /** The repository-relative path, without an `#anchor` or `:line` suffix. */
  path: string;
  functions: { name: string; source: boolean; evidence: boolean }[];
  implementations: { name: string; conformsTo?: string; onChange?: string }[];
  contexts: PathDecisionContext[];
  rules: { name: string; members: string[] }[];
  finalForbids: PathFinalForbid[];
  bindings: { name: string; requireChanged: string[]; allowAttestations: string[] }[];
};

export type DecisionsForPathsOptions = {
  /** Root that relative and absolute paths are resolved against. Defaults to the working directory. */
  repoRoot?: string;
};

/** The decisions report for each path, as `shp decisions` prints it. */
export function listDecisionsForPathsShapeModules(
  modules: ShapeModule[] | CheckModuleInput[],
  paths: readonly string[],
  options: DecisionsForPathsOptions = {}
): string {
  const repoRoot = options.repoRoot ?? process.cwd();
  // A module without an origin is generated when its file is under
  // shape/generated/ast, as in checkShapeFiles and inspect, so the CLI, which
  // parses files without one, never anchors a path in generated declarations.
  const inputs: CheckModuleInput[] = normalizeModuleInputs(modules).map((input) => ({
    ...input,
    origin:
      input.origin ??
      (input.filePath === undefined
        ? "authored"
        : moduleOriginForShapeFile(input.filePath, repoRoot))
  }));
  return formatDecisionsForPaths(decisionsForPaths(lowerShapeModules(inputs), paths, repoRoot));
}

/**
 * The authored declarations each path reaches and the decisions on them, one
 * entry per distinct path in codepoint order, so the result does not depend on
 * the order or repetition of the input paths.
 */
export function decisionsForPaths(
  model: Model,
  paths: readonly string[],
  repoRoot: string
): PathDecisions[] {
  const normalized = [
    ...new Set(
      paths
        .map((path) => normalizeRepoPath(normalizeShapeSourcePath(path.trim()), repoRoot))
        .filter((path) => path.length > 0)
    )
  ].sort(compareCodepointStrings);
  return normalized.map((path) => decisionsForPath(model, path, repoRoot));
}

function decisionsForPath(model: Model, path: string, repoRoot: string): PathDecisions {
  const cites = (refPath: string): boolean =>
    normalizeRepoPath(normalizeShapeSourcePath(refPath), repoRoot) === path;
  const functions = functionsCiting(model, cites);
  const implementations = model.implementations
    .filter(
      (implementation) =>
        !declaredInGeneratedModule(implementation.name, model) &&
        implementation.paths.some(({ glob }) => globMatches(glob, path))
    )
    .map((implementation) => ({
      name: implementation.name,
      conformsTo: implementation.conformsTo,
      onChange: implementation.onChangeRequirement
    }))
    .sort(compareNames);

  const components = new Set([
    ...functions.map((fn) => fn.component),
    ...implementations.flatMap((implementation) => implementation.conformsTo ?? [])
  ]);
  const resources = new Set([
    ...functions.flatMap((fn) => fn.resources),
    ...[...components].flatMap((component) => [
      ...(model.components.get(component)?.owns.keys() ?? [])
    ])
  ]);
  const finalForbids = finalForbidsOn(model, resources);
  const rules = rulesInPlay(
    model,
    new Set([...components, ...resources]),
    new Set(finalForbids.flatMap((forbid) => forbid.rule ?? []))
  );
  const targets = new Set([
    ...functions.map((fn) => targetKey({ kind: "fn", name: fn.name })),
    ...[...components].map((name) => targetKey({ kind: "component", name })),
    ...[...resources].map((name) => targetKey({ kind: "resource", name })),
    ...rules.map((rule) => targetKey({ kind: "rule", name: rule.name }))
  ]);

  return {
    path,
    functions: functions.map(({ name, source, evidence }) => ({ name, source, evidence })),
    implementations,
    contexts: contextsInPlay(model, path, repoRoot, targets, cites),
    rules,
    finalForbids: finalForbids.map(({ resource, term, declaredBy }) => ({
      resource,
      term,
      declaredBy
    })),
    bindings: [...model.bindings.values()]
      .filter(
        (binding) =>
          !declaredInGeneratedModule(binding.name, model) &&
          binding.whenChanged.some(({ glob }) => globMatches(glob, path))
      )
      .map((binding) => ({
        name: binding.name,
        requireChanged: binding.requireChanged.map(({ glob }) => glob),
        allowAttestations: binding.allowAttestations.map(({ kind }) => kind)
      }))
      .sort(compareNames)
  };
}

type CitingFunction = PathDecisions["functions"][number] & {
  component: string;
  /** Resources its effects target: every entry for a source match, the cited entries otherwise. */
  resources: string[];
};

/** Authored functions whose `source` or an effect `evidence` cites the path. */
function functionsCiting(model: Model, cites: (path: string) => boolean): CitingFunction[] {
  const functions: CitingFunction[] = [];
  for (const component of model.components.values()) {
    for (const fn of component.functions.values()) {
      if (component.generatedAstCandidate || fn.generatedAstCandidate) {
        continue;
      }
      const source = fn.source !== undefined && cites(fn.source.path);
      const entries = fn.effects.kind === "complete" ? fn.effects.entries : [];
      const evidenced = entries.filter(
        (entry) => entry.evidence !== undefined && cites(entry.evidence.path)
      );
      if (!source && evidenced.length === 0) {
        continue;
      }
      functions.push({
        name: functionKey(component.name, fn.name),
        component: component.name,
        source,
        evidence: evidenced.length > 0,
        resources: (source ? entries : evidenced).flatMap((entry) =>
          entry.term.target !== undefined && model.resources.has(entry.term.target)
            ? [entry.term.target]
            : []
        )
      });
    }
  }
  return functions.sort(compareNames);
}

/** The final forbids on the resources, with the trait or rule that declares each. */
function finalForbidsOn(
  model: Model,
  resources: ReadonlySet<string>
): (PathFinalForbid & { rule?: string })[] {
  const forbids = new Map<string, PathFinalForbid & { rule?: string }>();
  for (const resource of resources) {
    const info = model.resources.get(resource);
    for (const forbid of info === undefined ? [] : deriveFinalForbidsForResource(info, model)) {
      const entry = {
        resource,
        term: formatTerm(forbid.effect, forbid.target),
        declaredBy:
          forbid.rule === undefined
            ? `trait ${displaySymbol(forbid.trait ?? "")}`
            : `rule ${displaySymbol(forbid.rule)}`,
        ...(forbid.rule === undefined ? {} : { rule: forbid.rule })
      };
      forbids.set(JSON.stringify([entry.resource, entry.term, entry.declaredBy]), entry);
    }
  }
  return [...forbids.values()].sort(
    (left, right) =>
      compareCodepointStrings(left.resource, right.resource) ||
      compareCodepointStrings(left.term, right.term) ||
      compareCodepointStrings(left.declaredBy, right.declaredBy)
  );
}

/**
 * Rules that name a component or resource in play, with only the clauses that
 * name one, and rules that declare a final forbid on a resource in play, whole.
 */
function rulesInPlay(
  model: Model,
  vertices: ReadonlySet<string>,
  forbiddingRules: ReadonlySet<string>
): PathDecisions["rules"] {
  return model.rules
    .filter(
      (rule) =>
        !declaredInGeneratedModule(rule.name, model) &&
        (forbiddingRules.has(rule.name) || ruleNames(rule).some((name) => vertices.has(name)))
    )
    .map((rule) => ({
      name: rule.name,
      members: ruleMemberLines(
        forbiddingRules.has(rule.name) ? rule : clausesNaming(rule, vertices)
      )
    }))
    .sort(compareNames);
}

/** The components and resources a rule names in its path, provides and effect clauses. */
function ruleNames(rule: RuleInfo): string[] {
  return [
    ...rule.forbidPaths.flatMap(forbidPathNames),
    ...rule.forbidProvides.flatMap(forbidProvidesNames),
    ...rule.forbidEffects.flatMap(forbidEffectNames)
  ];
}

/**
 * The rule with only the clauses that name a declaration in play, so a rule
 * that lists many components prints the lines that concern this path.
 */
function clausesNaming(rule: RuleInfo, names: ReadonlySet<string>): RuleInfo {
  const named = (clauseNames: string[]): boolean => clauseNames.some((name) => names.has(name));
  return {
    ...rule,
    whenHas: [],
    forbidEffects: rule.forbidEffects.filter((forbid) => named(forbidEffectNames(forbid))),
    forbidProvides: rule.forbidProvides.filter((forbid) => named(forbidProvidesNames(forbid))),
    forbidHypercycles: [],
    forbidPaths: rule.forbidPaths.filter((forbid) => named(forbidPathNames(forbid)))
  };
}

function forbidPathNames(forbid: RuleInfo["forbidPaths"][number]): string[] {
  return [forbid.source, forbid.target];
}

function forbidProvidesNames(forbid: RuleInfo["forbidProvides"][number]): string[] {
  return forbid.except === undefined ? [forbid.target] : [forbid.target, forbid.except];
}

function forbidEffectNames(forbid: RuleInfo["forbidEffects"][number]): string[] {
  return forbid.targetBinding === "concrete" && forbid.target !== undefined ? [forbid.target] : [];
}

/**
 * Memories and rationales on a target in play or with an `enforced_by` test at
 * the path. Whether one requires a reevaluation is what checkGuardedSources
 * reports for a change to this path alone.
 */
function contextsInPlay(
  model: Model,
  path: string,
  repoRoot: string,
  targets: ReadonlySet<string>,
  cites: (path: string) => boolean
): PathDecisionContext[] {
  const fired = new Map(
    checkGuardedSources(model, [path], repoRoot).flatMap((diagnostic) =>
      diagnostic.kind === "guarded_source_changed"
        ? [[contextKey(diagnostic.guardKind, diagnostic.guard), diagnostic.trigger] as const]
        : []
    )
  );
  return allContexts(model)
    .filter(
      ({ kind, info }) =>
        !declaredInGeneratedModule(info.name, model) &&
        (targets.has(targetKey(info.appliesTo ?? info.target)) ||
          info.enforcedBy.some((ref) => cites(ref.path)) ||
          fired.has(contextKey(kind, info.name)))
    )
    .map(({ kind, info }): PathDecisionContext => {
      const trigger = fired.get(contextKey(kind, info.name));
      return {
        decision: decisionText(kind, info),
        target: info.appliesTo ?? info.target,
        ...("status" in info && info.status !== undefined ? { status: info.status } : {}),
        reevaluation:
          trigger === undefined
            ? { required: false, reason: noReevaluationReason(kind, info, model, path, repoRoot) }
            : { required: true, trigger }
      };
    })
    .sort((left, right) => compareKindName(left.decision, right.decision));
}

/**
 * Why a decision in play does not fire on an edit to this path. Only an
 * `on_change require ReEvaluation` guard fires on code edits, and only through
 * the guarded function's `source` or the decision's `enforced_by` tests.
 */
function noReevaluationReason(
  kind: ContextKind,
  info: RationaleInfo | MemoryInfo,
  model: Model,
  path: string,
  repoRoot: string
): string {
  if (!info.guards.some(requiresReevaluation)) {
    return `the ${kind} has no on_change require ReEvaluation guard`;
  }
  const target = info.appliesTo ?? info.target;
  if (target.kind !== "fn") {
    const tests = info.enforcedBy.length === 0 ? "" : " and on edits to its enforcing tests";
    return `its guard fires on change entries for ${formatTarget(target)}${tests}`;
  }
  const [component, name] = splitFunctionTarget(target.name);
  const source =
    component && name ? model.components.get(component)?.functions.get(name)?.source : undefined;
  if (source === undefined) {
    return `${formatTarget(target)} names no source, so no code edit fires its guard`;
  }
  const sourcePath = normalizeRepoPath(normalizeShapeSourcePath(source.path), repoRoot);
  if (sourcePath !== path) {
    return `its guard fires when ${sourcePath} changes, not this path`;
  }
  const protectsOnlyTraits =
    info.protects.length > 0 &&
    info.protects.every(
      (property) => classifyProtectedProperty(model, property, target.kind).kind !== "opaque"
    );
  return protectsOnlyTraits
    ? "its guard protects only properties a code edit does not change"
    : "its guard already fires on a change entry in the model";
}

function targetKey(target: ShapeTarget): string {
  return `${target.kind}:${target.name}`;
}

function compareNames(left: { name: string }, right: { name: string }): number {
  return compareCodepointStrings(left.name, right.name);
}

function declaredInGeneratedModule(name: string, model: Model): boolean {
  const { moduleName } = splitQualifiedName(name);
  return moduleName !== undefined && model.modules.get(moduleName)?.generatedAst === true;
}

/** The text `shp decisions` prints: one block per path, then the counts and what to do. */
export function formatDecisionsForPaths(reports: readonly PathDecisions[]): string {
  const lines = reports.flatMap((report) => [...formatPathDecisions(report), ""]);
  const contexts = uniqueCount(
    reports.flatMap((report) =>
      report.contexts.map((context) => `${context.decision.kind}:${context.decision.name}`)
    )
  );
  const rules = uniqueCount(reports.flatMap((report) => report.rules.map((rule) => rule.name)));
  const forbids = uniqueCount(
    reports.flatMap((report) =>
      report.finalForbids.map((forbid) => `${forbid.term}:${forbid.declaredBy}`)
    )
  );
  if (contexts + rules + forbids === 0) {
    lines.push("Decisions in play: none.");
    return `${lines.join("\n")}\n`;
  }
  const required = [
    ...new Set(
      reports.flatMap((report) =>
        report.contexts
          .filter((context) => context.reevaluation.required)
          .map((context) => `${context.decision.kind} ${displaySymbol(context.decision.name)}`)
      )
    )
  ].sort(compareCodepointStrings);
  lines.push(
    `Decisions in play: ${countText(contexts, "memory or rationale", "memories or rationales")}, ${countText(rules, "rule", "rules")}, ${countText(forbids, "final forbid", "final forbids")}.`,
    `Reevaluation required if these paths change: ${required.length === 0 ? "none" : required.join(", ")}.`,
    "Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to make a check pass."
  );
  return `${lines.join("\n")}\n`;
}

function formatPathDecisions(report: PathDecisions): string[] {
  if (
    report.functions.length === 0 &&
    report.implementations.length === 0 &&
    report.contexts.length === 0 &&
    report.bindings.length === 0
  ) {
    return [
      `${report.path}: no authored decision is anchored to this path (model silence is not evidence either way)`
    ];
  }
  const lines = [report.path];
  const section = (title: string, items: string[]): void => {
    if (items.length > 0) {
      lines.push(`  ${title}:`, ...items.map((item) => `    ${item}`));
    }
  };
  section(
    "functions",
    report.functions.map((fn) => {
      const via = [...(fn.source ? ["source"] : []), ...(fn.evidence ? ["effect evidence"] : [])];
      return `fn ${displaySymbol(fn.name)} (${via.join(", ")})`;
    })
  );
  section(
    "implementations",
    report.implementations.map((implementation) => {
      const details = [
        ...(implementation.conformsTo === undefined
          ? []
          : [`conforms_to ${displaySymbol(implementation.conformsTo)}`]),
        ...(implementation.onChange === undefined
          ? []
          : [`on_change require ${implementation.onChange}`])
      ];
      return `${displaySymbol(implementation.name)}${details.length === 0 ? "" : `: ${details.join(", ")}`}`;
    })
  );
  section(
    "memories and rationales",
    report.contexts.flatMap((context) => [
      formatDecisionLine(context.decision),
      `  applies to ${formatTarget(context.target)}${context.status === undefined ? "" : `, status ${context.status}`}`,
      `  reevaluation required if this path changes: ${reevaluationText(context, report.path)}`
    ])
  );
  section(
    "rules",
    report.rules.flatMap((rule) => [
      `rule ${displaySymbol(rule.name)}`,
      ...rule.members.map((member) => `  ${member}`)
    ])
  );
  section(
    "final forbids",
    report.finalForbids.map(
      (forbid) => `${displaySymbol(forbid.resource)}: ${forbid.term} (${forbid.declaredBy})`
    )
  );
  section(
    "bindings",
    report.bindings.map((binding) => {
      const attest =
        binding.allowAttestations.length === 0
          ? ""
          : `, or attest ${binding.allowAttestations.join(" or ")}`;
      return `${displaySymbol(binding.name)}: also change ${binding.requireChanged.join(" or ")}${attest}`;
    })
  );
  if (
    report.contexts.length === 0 &&
    report.rules.length === 0 &&
    report.finalForbids.length === 0
  ) {
    lines.push("  no memory, rationale, rule or final forbid applies to these declarations");
  }
  return lines;
}

function reevaluationText(context: PathDecisionContext, path: string): string {
  if (!context.reevaluation.required) {
    return `no, ${context.reevaluation.reason}`;
  }
  return context.reevaluation.trigger === "source"
    ? `yes, ${path} is the source of ${formatTarget(context.target)}`
    : `yes, ${path} is a test that enforces this ${context.decision.kind}`;
}

function uniqueCount(values: readonly string[]): number {
  return new Set(values).size;
}

function countText(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
