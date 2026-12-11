// `shp decisions`: which recorded decisions apply to a file. A path reaches
// declarations through a function's `source` or effect `evidence`, an
// implementation's `paths`, a binding's `when_changed`, or a memory's or
// rationale's `enforced_by`. From those it collects the components in play,
// the resources they own or touch, and the memories, rationales, rules and
// final forbids on any of them, on the matched implementations, and on the
// relations that connect them. A path only an implementation governs also
// lists the decisions on its component's functions, since the file may hold
// the behaviour they protect. Rules that bind every component, `forbid
// provides` and `forbid hypercycle`, are listed once for the whole query. A
// `forbid path` rule that binds the path only because its source reaches a
// component in play is printed as one line unless the caller expands it.
// Only authored declarations count: generated AST modules mirror every source
// file and record no decision.
//
// Whether an edit to the path will require a reevaluation is not worked out
// here: it is what checkGuardedSources reports for a change to that path alone,
// or a guard a change entry in the model already fires, so the answer cannot
// drift from what `shp check --changed-files` enforces.
import { posix } from "node:path";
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
  functionKey
} from "./display.ts";
import {
  deriveFinalForbidsForResource,
  findFunction,
  requiresReevaluation
} from "./derivations.ts";
import { decisionText } from "./decisions.ts";
import { globMatches, normalizeRepoPath } from "./globs.ts";
import { lowerShapeModules, normalizeModuleInputs } from "./lowerer.ts";
import { ruleLines, ruleMemberLines } from "./query.ts";
import { allContexts } from "./rules/context.ts";
import {
  checkGuardedSources,
  classifyProtectedProperty,
  contextKey,
  guardsFiredByChangeEntries
} from "./rules/guards.ts";
import { isGeneratedAstName } from "./rules/paths.ts";
import { reachableFrom } from "./rules/relations.ts";
import { compareKindName } from "./sort.ts";
import { moduleOriginForShapeFile } from "./symbols.ts";

/** Whether editing the path will make `shp check --changed-files` require a reevaluation. */
export type ReevaluationRequirement =
  | { required: true; trigger: "source" | "enforcing_test" | "change_entry" }
  | { required: false; reason: string };

export type PathDecisionContext = {
  decision: DecisionText;
  target: ShapeTarget;
  status?: string;
  reevaluation: ReevaluationRequirement;
  /**
   * The context is on a function of a component the path reaches only through
   * an implementation's `paths`: no function names the path, so the file may
   * hold the behaviour any of the component's functions protect.
   */
  onImplementedFunction: boolean;
};

export type PathFinalForbid = { resource: string; term: string; declaredBy: string };

export type PathRule = {
  name: string;
  members: string[];
  /**
   * Every clause listed binds the path only because the rule's `forbid path`
   * source reaches a component in play; no clause names a component or
   * resource of the path.
   */
  reachedOnly: boolean;
};

export type PathDecisions = {
  /** The repository-relative path, without an `#anchor` or `:line` suffix. */
  path: string;
  functions: { name: string; source: boolean; evidence: boolean }[];
  implementations: { name: string; conformsTo?: string; onChange?: string }[];
  /** The components the path reaches, through its functions or its implementations. */
  components: string[];
  contexts: PathDecisionContext[];
  rules: PathRule[];
  finalForbids: PathFinalForbid[];
  bindings: { name: string; requireChanged: string[]; allowAttestations: string[] }[];
};

/**
 * Rules that bind every component whatever its relations, `forbid provides`
 * and `forbid hypercycle`, with only those clauses, and the memories and
 * rationales on them. Any component a path reaches could break them.
 */
export type EveryComponentDecisions = {
  rules: PathRule[];
  contexts: PathDecisionContext[];
};

export type DecisionsReport = {
  paths: PathDecisions[];
  /** Absent when no path reaches a component. */
  everyComponent?: EveryComponentDecisions;
};

export type DecisionsForPathsOptions = {
  /** Root that relative and absolute paths are resolved against. Defaults to the working directory. */
  repoRoot?: string;
  /**
   * Lines of a changed-file list. They are repository paths as git prints
   * them, so unlike the positional paths an `#` or `:N` in them is kept.
   */
  changedFiles?: readonly string[];
  /** Print the rules bound only by reachability in full rather than one line each. */
  expandReachableRules?: boolean;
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
  return formatDecisionsReport(
    decisionsReport(lowerShapeModules(inputs), paths, repoRoot, options.changedFiles),
    { expandReachableRules: options.expandReachableRules ?? false }
  );
}

/** The report for each path, and the rules on every component when a path reaches one. */
export function decisionsReport(
  model: Model,
  paths: readonly string[],
  repoRoot: string,
  changedFiles: readonly string[] = []
): DecisionsReport {
  const reports = decisionsForPaths(model, paths, repoRoot, changedFiles);
  return reports.some((report) => report.components.length > 0)
    ? {
        paths: reports,
        everyComponent: decisionsOnEveryComponent(
          model,
          reports.map((report) => report.path),
          repoRoot
        )
      }
    : { paths: reports };
}

/**
 * The authored declarations each path reaches and the decisions on them, one
 * entry per distinct path in codepoint order, so the result does not depend on
 * the order or repetition of the input paths. A positional path loses an
 * `#anchor` or `:line` suffix; a changed-file line is kept whole, as
 * `shp check` reads it. `.` and `..` segments are resolved in both.
 */
export function decisionsForPaths(
  model: Model,
  paths: readonly string[],
  repoRoot: string,
  changedFiles: readonly string[] = []
): PathDecisions[] {
  const normalized = [
    ...new Set(
      [
        ...paths.map((path) => queryPath(normalizeShapeSourcePath(path.trim()), repoRoot)),
        ...changedFiles.map((path) => queryPath(path.trim(), repoRoot))
      ].filter((path) => path.length > 0)
    )
  ].sort(compareCodepointStrings);
  const shared: SharedLookups = {
    firedOnChangeEntry: guardsFiredByChangeEntries(model),
    reaches: reachability(model)
  };
  return normalized.map((path) => decisionsForPath(model, path, repoRoot, shared));
}

function queryPath(path: string, repoRoot: string): string {
  const normalized = normalizeRepoPath(path, repoRoot);
  return normalized.length === 0 ? normalized : posix.normalize(normalized);
}

type SharedLookups = {
  /** Context keys whose guard a change entry in the model fires without a reevaluation. */
  firedOnChangeEntry: ReadonlySet<string>;
  /** Whether `to` is reachable from `from` over the relation kinds. */
  reaches: (from: string, to: string, kinds: readonly string[]) => boolean;
};

/**
 * Reachability as `forbid path` evaluates it, over the graph the path rules
 * search, with each source's reachable set kept across the paths of one query.
 */
function reachability(model: Model): SharedLookups["reaches"] {
  const reachable = new Map<string, ReadonlySet<string>>();
  return (from, to, kinds) => {
    if (from === to) {
      return false;
    }
    const key = JSON.stringify([from, kinds]);
    const reached = reachable.get(key) ?? reachableFrom(model, from, [...kinds]);
    reachable.set(key, reached);
    return reached.has(to);
  };
}

function decisionsForPath(
  model: Model,
  path: string,
  repoRoot: string,
  shared: SharedLookups
): PathDecisions {
  const cites = (refPath: string): boolean =>
    normalizeRepoPath(normalizeShapeSourcePath(refPath), repoRoot) === path;
  const functions = functionsCiting(model, cites);
  const implementations = model.implementations
    .filter(
      (implementation) =>
        !isGeneratedAstName(implementation.name, model) &&
        implementation.paths.some(({ glob }) => globMatches(glob, path))
    )
    .map((implementation) => ({
      name: implementation.name,
      conformsTo: implementation.conformsTo,
      onChange: implementation.onChangeRequirement
    }))
    .sort(compareNames);
  const implemented = implementations.flatMap((implementation) => implementation.conformsTo ?? []);

  const components = new Set([...functions.map((fn) => fn.component), ...implemented]);
  const resources = new Set([
    ...functions.flatMap((fn) => fn.resources),
    ...[...components].flatMap((component) => [
      ...(model.components.get(component)?.owns.keys() ?? [])
    ])
  ]);
  const vertices = new Set([...components, ...resources]);
  const finalForbids = finalForbidsOn(model, resources);
  const rules = rulesInPlay(
    model,
    vertices,
    components,
    new Set(finalForbids.flatMap((forbid) => forbid.rule ?? [])),
    shared.reaches
  );
  const targets = new Set([
    ...functions.map((fn) => targetKey({ kind: "fn", name: fn.name })),
    ...[...components].map((name) => targetKey({ kind: "component", name })),
    ...[...resources].map((name) => targetKey({ kind: "resource", name })),
    ...rules.map((rule) => targetKey({ kind: "rule", name: rule.name })),
    ...implementations.map(({ name }) => targetKey({ kind: "implementation", name })),
    ...relationsConnecting(model, vertices).map((name) => targetKey({ kind: "relation", name }))
  ]);
  // No function names the path, so it is part of an implementation and may
  // hold the behaviour any function of the implemented component protects.
  const implementedFunctions = new Set(
    functions.length > 0
      ? []
      : implemented.flatMap((component) =>
          [...(model.components.get(component)?.functions.keys() ?? [])].map((name) =>
            targetKey({ kind: "fn", name: functionKey(component, name) })
          )
        )
  );

  return {
    path,
    functions: functions.map(({ name, source, evidence }) => ({ name, source, evidence })),
    implementations,
    components: [...components].sort(compareCodepointStrings),
    contexts: contextsInPlay(model, [path], repoRoot, shared.firedOnChangeEntry, {
      targets,
      implementedFunctions,
      cites,
      listFired: true
    }),
    rules,
    finalForbids: finalForbids.map(({ resource, term, declaredBy }) => ({
      resource,
      term,
      declaredBy
    })),
    bindings: [...model.bindings.values()]
      .filter((binding) => binding.whenChanged.some(({ glob }) => globMatches(glob, path)))
      .map((binding) => ({
        name: binding.name,
        requireChanged: binding.requireChanged.map(({ glob }) => glob),
        allowAttestations: binding.allowAttestations.map(({ kind }) => kind)
      }))
      .sort(compareNames)
  };
}

/** Rules that bind every component, with their `forbid provides` and `forbid hypercycle` clauses. */
function decisionsOnEveryComponent(
  model: Model,
  paths: readonly string[],
  repoRoot: string
): EveryComponentDecisions {
  const rules = model.rules
    .filter((rule) => rule.forbidProvides.length > 0 || rule.forbidHypercycles.length > 0)
    .map((rule) => ({
      name: rule.name,
      members: ruleMemberLines({ ...rule, whenHas: [], forbidEffects: [], forbidPaths: [] }),
      reachedOnly: false
    }))
    .sort(compareNames);
  return {
    rules,
    contexts: contextsInPlay(model, paths, repoRoot, guardsFiredByChangeEntries(model), {
      targets: new Set(rules.map((rule) => targetKey({ kind: "rule", name: rule.name }))),
      implementedFunctions: new Set(),
      cites: () => false,
      listFired: false
    })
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

/** The authored relations with an endpoint among the components and resources in play. */
function relationsConnecting(model: Model, vertices: ReadonlySet<string>): string[] {
  return [...model.hypergraph.edges.values()]
    .filter(
      (edge) =>
        !isGeneratedAstName(edge.name, model) &&
        edge.members.some((member) => vertices.has(member.endpoint))
    )
    .map((edge) => edge.name);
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
 * Rules with a `forbid path` or effect clause that binds a component or
 * resource in play, with only those clauses, and rules that declare a final
 * forbid on a resource in play, whole. A `forbid path` clause binds the
 * components and resources it names and every component reachable from its
 * source, since one more relation from any of them could complete the path; a
 * rule bound only that way is marked `reachedOnly`. `forbid provides` and
 * `forbid hypercycle` bind every component and are listed once for the whole
 * query.
 */
function rulesInPlay(
  model: Model,
  vertices: ReadonlySet<string>,
  components: ReadonlySet<string>,
  forbiddingRules: ReadonlySet<string>,
  reaches: SharedLookups["reaches"]
): PathRule[] {
  const names = (forbid: RuleInfo["forbidPaths"][number]): boolean =>
    vertices.has(forbid.source) || vertices.has(forbid.target);
  const binds = (forbid: RuleInfo["forbidPaths"][number]): boolean =>
    names(forbid) ||
    [...components].some((component) => reaches(forbid.source, component, forbid.kinds));
  return model.rules
    .flatMap((rule): PathRule[] => {
      if (forbiddingRules.has(rule.name)) {
        return [{ name: rule.name, members: ruleMemberLines(rule), reachedOnly: false }];
      }
      const forbidEffects = rule.forbidEffects.filter((forbid) =>
        forbidEffectNames(forbid).some((name) => vertices.has(name))
      );
      const members = ruleMemberLines({
        ...rule,
        whenHas: [],
        forbidEffects,
        forbidProvides: [],
        forbidHypercycles: [],
        forbidPaths: rule.forbidPaths.filter(binds)
      });
      return members.length === 0
        ? []
        : [
            {
              name: rule.name,
              members,
              reachedOnly: forbidEffects.length === 0 && !rule.forbidPaths.some(names)
            }
          ];
    })
    .sort(compareNames);
}

function forbidEffectNames(forbid: RuleInfo["forbidEffects"][number]): string[] {
  return forbid.targetBinding === "concrete" && forbid.target !== undefined ? [forbid.target] : [];
}

/**
 * Memories and rationales on a target in play or with an `enforced_by` test at
 * one of the paths. Whether one requires a reevaluation is what
 * checkGuardedSources reports for a change to these paths, or a guard a change
 * entry in the model already fires.
 */
function contextsInPlay(
  model: Model,
  paths: readonly string[],
  repoRoot: string,
  firedOnChangeEntry: ReadonlySet<string>,
  anchors: {
    targets: ReadonlySet<string>;
    implementedFunctions: ReadonlySet<string>;
    cites: (path: string) => boolean;
    /** Also list any context an edit to the paths fires, whatever its target. */
    listFired: boolean;
  }
): PathDecisionContext[] {
  const fired = new Map(
    checkGuardedSources(model, [...paths], repoRoot).flatMap((diagnostic) =>
      diagnostic.kind === "guarded_source_changed"
        ? [[contextKey(diagnostic.guardKind, diagnostic.guard), diagnostic.trigger] as const]
        : []
    )
  );
  return allContexts(model)
    .flatMap(({ kind, info }): PathDecisionContext[] => {
      const key = contextKey(kind, info.name);
      const target = targetKey(info.appliesTo ?? info.target);
      const direct =
        anchors.targets.has(target) ||
        info.enforcedBy.some((ref) => anchors.cites(ref.path)) ||
        (anchors.listFired && fired.has(key));
      if (!direct && !anchors.implementedFunctions.has(target)) {
        return [];
      }
      const trigger = fired.get(key) ?? (firedOnChangeEntry.has(key) ? "change_entry" : undefined);
      return [
        {
          decision: decisionText(kind, info),
          target: info.appliesTo ?? info.target,
          ...("status" in info && info.status !== undefined ? { status: info.status } : {}),
          reevaluation:
            trigger === undefined
              ? {
                  required: false,
                  reason: noReevaluationReason(kind, info, model, paths, repoRoot)
                }
              : { required: true, trigger },
          onImplementedFunction: !direct
        }
      ];
    })
    .sort((left, right) => compareKindName(left.decision, right.decision));
}

/**
 * Why a decision in play does not fire on an edit to these paths. Only an
 * `on_change require ReEvaluation` guard fires on code edits, and only through
 * the guarded function's `source` or the decision's `enforced_by` tests. A
 * guard a change entry already fires is reported as required instead.
 */
function noReevaluationReason(
  kind: ContextKind,
  info: RationaleInfo | MemoryInfo,
  model: Model,
  paths: readonly string[],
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
  const source = findFunction(model, target.name)?.source;
  if (source === undefined) {
    return `${formatTarget(target)} names no source, so no code edit fires its guard`;
  }
  const sourcePath = normalizeRepoPath(normalizeShapeSourcePath(source.path), repoRoot);
  if (!paths.includes(sourcePath)) {
    return `its guard fires when ${sourcePath} changes, not this path`;
  }
  const protectsOnlyTraits =
    info.protects.length > 0 &&
    info.protects.every(
      (property) => classifyProtectedProperty(model, property, target.kind).kind !== "opaque"
    );
  return protectsOnlyTraits
    ? "its guard protects only properties a code edit does not change"
    : "a reevaluation in the model already satisfies its guard";
}

function targetKey(target: ShapeTarget): string {
  return `${target.kind}:${target.name}`;
}

function compareNames(left: { name: string }, right: { name: string }): number {
  return compareCodepointStrings(left.name, right.name);
}

export type DecisionsFormatOptions = {
  /** Print the rules bound only by reachability in full rather than one line each. */
  expandReachableRules: boolean;
};

/**
 * The text `shp decisions` prints: one block per path, the rules on every
 * component, then the counts and what to do. The counts and the reevaluation
 * line cover every rule in play, collapsed or not.
 */
export function formatDecisionsReport(
  report: DecisionsReport,
  options: DecisionsFormatOptions = { expandReachableRules: false }
): string {
  const blocks = [
    ...report.paths.map((path) => formatPathDecisions(path, options)),
    ...(report.everyComponent === undefined ? [] : [formatEveryComponent(report.everyComponent)])
  ];
  const lines = blocks.flatMap((block) => [...block, ""]);
  if (!report.paths.some(anchored)) {
    lines.push("Decisions in play: none.");
    return `${lines.join("\n")}\n`;
  }
  const contextsListed = [
    ...report.paths.flatMap((path) => path.contexts),
    ...(report.everyComponent?.contexts ?? [])
  ];
  const contexts = uniqueCount(
    contextsListed.map((context) => contextKey(context.decision.kind, context.decision.name))
  );
  const rules = uniqueCount(
    [...report.paths.flatMap((path) => path.rules), ...(report.everyComponent?.rules ?? [])].map(
      (rule) => rule.name
    )
  );
  const forbids = uniqueCount(
    report.paths.flatMap((path) =>
      path.finalForbids.map((forbid) =>
        JSON.stringify([forbid.resource, forbid.term, forbid.declaredBy])
      )
    )
  );
  const required = distinctDisplayNames(
    contextsListed
      .filter((context) => context.reevaluation.required)
      .map((context) => ({ kind: context.decision.kind, name: context.decision.name }))
  );
  lines.push(
    `Decisions in play: ${countText(contexts, "memory or rationale", "memories or rationales")}, ${countText(rules, "rule", "rules")}, ${countText(forbids, "final forbid", "final forbids")}.`,
    `Reevaluation required if these paths change: ${required.length === 0 ? "none" : required.join(", ")}.`,
    "Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to make a check pass."
  );
  return `${lines.join("\n")}\n`;
}

/** The text for the paths alone, without the rules on every component. */
export function formatDecisionsForPaths(
  reports: readonly PathDecisions[],
  options?: DecisionsFormatOptions
): string {
  return formatDecisionsReport({ paths: [...reports] }, options);
}

/** Whether some declaration in the model names the path. */
function anchored(report: PathDecisions): boolean {
  return (
    report.functions.length > 0 ||
    report.implementations.length > 0 ||
    report.contexts.length > 0 ||
    report.bindings.length > 0
  );
}

/**
 * `kind name` for each distinct declaration, sorted, with the short name
 * unless two declarations in different modules share it.
 */
function distinctDisplayNames(entries: readonly { kind: string; name: string }[]): string[] {
  const unique = [
    ...new Map(entries.map((entry) => [`${entry.kind} ${entry.name}`, entry])).values()
  ];
  const shortName = (entry: { kind: string; name: string }): string =>
    `${entry.kind} ${displaySymbol(entry.name)}`;
  const shortCounts = new Map<string, number>();
  for (const entry of unique) {
    shortCounts.set(shortName(entry), (shortCounts.get(shortName(entry)) ?? 0) + 1);
  }
  return unique
    .map((entry) =>
      (shortCounts.get(shortName(entry)) ?? 0) > 1
        ? `${entry.kind} ${entry.name}`
        : shortName(entry)
    )
    .sort(compareCodepointStrings);
}

function formatPathDecisions(report: PathDecisions, options: DecisionsFormatOptions): string[] {
  if (!anchored(report)) {
    return [
      `${report.path}: no function, implementation, binding or enforced_by test in the model names this path (model silence is not evidence either way)`
    ];
  }
  const collapsed = options.expandReachableRules
    ? []
    : report.rules.filter((rule) => rule.reachedOnly);
  const collapsedTargets = new Set(collapsed.map((rule) => rule.name));
  // A context on a collapsed rule is named on the rule's line, unless an edit
  // to this path requires its reevaluation.
  const listed = report.contexts.filter(
    (context) =>
      context.reevaluation.required ||
      context.target.kind !== "rule" ||
      !collapsedTargets.has(context.target.name)
  );
  const lines = [report.path];
  const section = sectionWriter(lines);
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
    contextLines(
      listed.filter((context) => !context.onImplementedFunction),
      report.path
    )
  );
  section(
    "memories and rationales on functions of the implemented components",
    contextLines(
      listed.filter((context) => context.onImplementedFunction),
      report.path
    )
  );
  section("rules", ruleLines(report.rules.filter((rule) => !collapsedTargets.has(rule.name))));
  section(
    "rules whose forbidden path could pass through a component here (--expand-reachable-rules lists their clauses)",
    collapsed.map((rule) => {
      const contexts = report.contexts
        .filter((context) => context.target.kind === "rule" && context.target.name === rule.name)
        .map((context) => `${context.decision.kind} ${displaySymbol(context.decision.name)}`);
      return `rule ${displaySymbol(rule.name)}: ${contexts.length === 0 ? "no memory or rationale" : contexts.join(", ")}`;
    })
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
    lines.push("  no memory, rationale, rule or final forbid names these declarations");
  }
  return lines;
}

function formatEveryComponent(decisions: EveryComponentDecisions): string[] {
  const lines = ["every component"];
  const section = sectionWriter(lines);
  section("rules", ruleLines(decisions.rules));
  section("memories and rationales", contextLines(decisions.contexts, undefined));
  if (decisions.rules.length === 0) {
    lines.push("  no forbid provides or forbid hypercycle rule");
  }
  return lines;
}

function sectionWriter(lines: string[]): (title: string, items: string[]) => void {
  return (title, items) => {
    if (items.length > 0) {
      lines.push(`  ${title}:`, ...items.map((item) => `    ${item}`));
    }
  };
}

/**
 * Each context's Decision line, target and reevaluation answer, for one path,
 * or for the whole query when no path is given.
 */
function contextLines(
  contexts: readonly PathDecisionContext[],
  path: string | undefined
): string[] {
  return contexts.flatMap((context) => [
    formatDecisionLine(context.decision),
    `  applies to ${formatTarget(context.target)}${context.status === undefined ? "" : `, status ${context.status}`}`,
    `  reevaluation required if ${path === undefined ? "these paths change" : "this path changes"}: ${reevaluationText(context, path)}`
  ]);
}

function reevaluationText(context: PathDecisionContext, path: string | undefined): string {
  if (!context.reevaluation.required) {
    return `no, ${context.reevaluation.reason}`;
  }
  const subject = path ?? "one of these paths";
  switch (context.reevaluation.trigger) {
    case "source":
      return `yes, ${subject} is the source of ${formatTarget(context.target)}`;
    case "enforcing_test":
      return `yes, ${subject} is a test that enforces this ${context.decision.kind}`;
    case "change_entry":
      return "yes, a change entry in the model already fires its guard";
  }
}

function uniqueCount(values: readonly string[]): number {
  return new Set(values).size;
}

function countText(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
