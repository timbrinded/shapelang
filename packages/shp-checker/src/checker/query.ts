// User-facing read/query output: graph, explain, obligations, and memory-guard
// listing. These commands render stable text from the effective model (built by
// lowerShapeModules) and the shared display and derivation helpers. They never
// lower declarations or evaluate rules themselves; obligation listing calls
// checkShapeModules for its diagnostics.
import type { ShapeModule } from "../language/generated/ast.ts";
import type {
  CheckModuleInput,
  ContextObjectInfo,
  HyperedgeInfo,
  HyperedgeMember,
  MemoryInfo,
  Model,
  ProtectedProperty,
  Provenance,
  RationaleInfo,
  ReevaluationInfo,
  RuleInfo,
  SemanticDiagnostic,
  ShapeDiagnostic,
  ShapeTarget,
  TraitInfo
} from "./model.ts";
import type { IsoDateString } from "./iso-date.ts";
import type { ContextKind } from "../prelude.ts";
import { compareCodepointStrings } from "../shape-strings.ts";
import {
  displaySymbol,
  formatContextRequirement,
  formatDecisionLine,
  formatFingerprintInfo,
  formatSourceRefInfo,
  formatTarget,
  formatTerm,
  functionTarget,
  localNameOf,
  splitFunctionTarget
} from "./display.ts";
import {
  deriveFinalForbidsForResource,
  hasGuardAction,
  matchingContextsForTarget,
  reevaluationValidationReasons,
  requirementsForTarget,
  requiresReevaluation
} from "./derivations.ts";
import { lowerShapeModules } from "./lowerer.ts";
import { checkShapeModules } from "./api.ts";
import { compareKindName } from "./sort.ts";
import { targetsEqual } from "../targets.ts";
import { decisionsForTarget } from "./decisions.ts";
import { classifyProtectedProperty } from "./rules/guards.ts";

/**
 * `shp memory`: each rationale and memory under the target it applies to, one
 * heading per target. A rule's heading is followed by its clauses once, and a
 * rule with no rationale or memory is listed too, so every rule appears.
 */
export function listMemoryGuardsShapeModules(modules: ShapeModule[] | CheckModuleInput[]): string {
  const model = lowerShapeModules(modules);
  const entries: { target: ShapeTarget; lines: string[] }[] = [
    ...[...model.rationales.values()].map((rationale) => ({
      target: rationale.appliesTo ?? rationale.target,
      lines: formatRationaleMemoryListEntry(rationale, model)
    })),
    ...[...model.memories.values()].map((memory) => ({
      target: memory.appliesTo ?? memory.target,
      lines: formatMemoryListEntry(memory, model)
    }))
  ];
  const rulesWithContext = new Set(
    entries.flatMap(({ target }) => (target.kind === "rule" ? [target.name] : []))
  );
  entries.push(
    ...model.rules
      .filter((rule) => !rulesWithContext.has(rule.name))
      .map((rule) => ({
        target: { kind: "rule" as const, name: rule.name },
        lines: ["no memory or rationale"]
      }))
  );
  // Sort by the heading users read, then by the qualified target, so the
  // entries of two modules' same-named declarations stay in separate runs.
  entries.sort(
    (left, right) =>
      formatTarget(left.target).localeCompare(formatTarget(right.target)) ||
      compareCodepointStrings(left.target.name, right.target.name) ||
      left.lines.join("\n").localeCompare(right.lines.join("\n"))
  );

  if (entries.length === 0) {
    return "Memory Guards\n\nNo active memory guards.\n";
  }

  // Targets whose short heading another target shares print their qualified name.
  const targetsByHeading = new Map<string, Set<string>>();
  for (const { target } of entries) {
    const heading = formatTarget(target);
    targetsByHeading.set(
      heading,
      (targetsByHeading.get(heading) ?? new Set<string>()).add(target.name)
    );
  }

  const rules = new Map(model.rules.map((rule) => [rule.name, rule]));
  const lines = ["Memory Guards", ""];
  let heading: string | undefined;
  for (const entry of entries) {
    const key = `${entry.target.kind}:${entry.target.name}`;
    if (key !== heading) {
      heading = key;
      const shortHeading = formatTarget(entry.target);
      lines.push(
        (targetsByHeading.get(shortHeading)?.size ?? 0) > 1
          ? `${entry.target.kind} ${entry.target.name}`
          : shortHeading
      );
      const rule = entry.target.kind === "rule" ? rules.get(entry.target.name) : undefined;
      if (rule !== undefined) {
        lines.push("  clauses:", ...ruleMemberLines(rule).map((member) => `    ${member}`));
      }
    }
    lines.push(...entry.lines.map((line) => `  ${line}`), "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export function listShapeObligations(
  modules: ShapeModule[] | CheckModuleInput[],
  options: { freshnessDate?: IsoDateString } = {}
): string {
  const result = checkShapeModules(modules, { freshnessDate: options.freshnessDate });
  const relevant = result.diagnostics.filter(isObligationDiagnostic);

  if (relevant.length === 0) {
    return "Open Shape Obligations\n\nNo open shape obligations.\n";
  }

  const lines = ["Open Shape Obligations", ""];
  const missingContext = relevant.filter(
    (diagnostic) => diagnostic.kind === "missing_required_context"
  );
  const missingDescription = relevant.filter(
    (diagnostic) => diagnostic.kind === "missing_required_description"
  );
  const guardedChanges = relevant.filter(
    (diagnostic) => diagnostic.kind === "guarded_shape_changed"
  );
  const invalidReevaluations = relevant.filter(
    (diagnostic) => diagnostic.kind === "invalid_reevaluation"
  );
  const staleMemories = relevant.filter((diagnostic) => diagnostic.kind === "stale_memory");

  if (missingContext.length > 0) {
    lines.push("missing context:");
    lines.push(
      ...missingContext.map(
        (diagnostic) =>
          `  ${diagnostic.targetKind} ${diagnostic.target} requires ${diagnostic.requiredContext}`
      )
    );
    lines.push("");
  }
  if (missingDescription.length > 0) {
    lines.push("missing description:");
    lines.push(
      ...missingDescription.map(
        (diagnostic) => `  ${diagnostic.targetKind} ${diagnostic.target} requires description`
      )
    );
    lines.push("");
  }
  if (guardedChanges.length > 0) {
    lines.push("guarded changes:");
    lines.push(
      ...guardedChanges.map(
        (diagnostic) =>
          `  ${diagnostic.targetKind} ${diagnostic.target} changed; requires ${diagnostic.missingReevaluation}`
      )
    );
    lines.push("");
  }
  if (invalidReevaluations.length > 0) {
    lines.push("invalid reevaluations:");
    lines.push(
      ...invalidReevaluations.map(
        (diagnostic) => `  reevaluation ${diagnostic.name}: ${diagnostic.reason}`
      )
    );
    lines.push("");
  }
  if (staleMemories.length > 0) {
    lines.push("stale design memory:");
    lines.push(
      ...staleMemories.map(
        (diagnostic) =>
          `  ${diagnostic.guardKind} ${displaySymbol(diagnostic.guard)} review_by ${diagnostic.reviewBy} is before ${diagnostic.asOf}`
      )
    );
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export function explainShapeModules(
  modules: ShapeModule[] | CheckModuleInput[],
  symbol: string
): string {
  const model = lowerShapeModules(modules);
  const symbolAmbiguity = formatAmbiguousQuerySymbol(symbol, [
    { kind: "resource", map: model.resources },
    { kind: "component", map: model.components },
    { kind: "relation", map: model.hypergraph.edges },
    { kind: "rationale", map: model.rationales },
    { kind: "memory", map: model.memories }
  ]);
  if (symbolAmbiguity) {
    return symbolAmbiguity;
  }

  const resourceKey = resolveQuerySymbol(symbol, model.resources);
  const resource = resourceKey ? model.resources.get(resourceKey) : undefined;
  if (resource) {
    const finalForbids = deriveFinalForbidsForResource(resource, model);
    const lines = [
      symbol,
      "  kind: resource",
      "  traits:",
      ...[...resource.traits.keys()].sort().map((trait) => `    ${trait}`)
    ];
    if (finalForbids.length > 0) {
      lines.push("", "  final forbidden effects:");
      lines.push(
        ...finalForbids.map((forbid) => `    ${formatTerm(forbid.effect, forbid.target)}`)
      );
    }
    if (resource.fingerprints.size > 0) {
      lines.push("", "  fingerprints:");
      lines.push(
        ...[...resource.fingerprints.values()]
          .sort((left, right) => left.provider.localeCompare(right.provider))
          .map((fingerprint) => `    ${formatFingerprintInfo(fingerprint)}`)
      );
    }
    appendEffectFunctions(resource.name, model, lines);
    appendShapeTraitContext(
      { kind: "resource", name: resource.name },
      resource.traits,
      model,
      lines
    );
    appendIncidence(resource.name, model, lines);
    return `${lines.join("\n")}\n`;
  }

  const [componentName, functionName] = splitFunctionTarget(symbol);
  if (componentName && functionName) {
    const componentKey = resolveQuerySymbol(componentName, model.components);
    const fn = componentKey
      ? model.components.get(componentKey)?.functions.get(functionName)
      : undefined;
    if (fn && componentKey) {
      const lines = [`${componentKey}.${functionName}`, "  kind: function"];
      if (fn.source) {
        lines.push(`  source: ${formatSourceRefInfo(fn.source)}`);
      }
      if (fn.shapeTraits.size > 0) {
        lines.push("", "  shape traits:");
        lines.push(...[...fn.shapeTraits.keys()].sort().map((trait) => `    ${trait}`));
      }
      if (fn.description) {
        lines.push("", "  description:");
        if (fn.description.required) {
          lines.push("    required");
        }
        lines.push(`    ${JSON.stringify(fn.description.summary)}`);
      }
      const requirements = requirementsForTarget(model, "fn", fn.shapeTraits);
      if (requirements.length > 0) {
        const target = functionTarget(componentKey, functionName);
        lines.push("", "  required context:");
        lines.push(
          ...requirements.map(
            (requirement) => `    ${formatContextRequirement(requirement.contextType, target)}`
          )
        );
      }
      const satisfiedBy = matchingContextsForTarget(
        functionTarget(componentKey, functionName),
        model
      );
      if (satisfiedBy.length > 0) {
        lines.push("", "  satisfied by:");
        lines.push(...satisfiedBy.map((context) => `    ${context.kind} ${context.name}`));
      }
      appendGuardSection(functionTarget(componentKey, functionName), model, lines);
      lines.push("  effects:");
      if (fn.effects.kind === "unknown") {
        lines.push("    unknown");
      } else {
        lines.push(
          ...fn.effects.entries.map(
            (entry) => `    ${formatTerm(entry.term.name, entry.term.target ?? "")}`
          )
        );
      }
      return `${lines.join("\n")}\n`;
    }
    const ambiguity = formatAmbiguousQuerySymbol(componentName, [
      { kind: "component", map: model.components }
    ]);
    if (ambiguity) {
      return ambiguity;
    }
  }

  const rationaleKey = resolveQuerySymbol(symbol, model.rationales);
  const rationale = rationaleKey ? model.rationales.get(rationaleKey) : undefined;
  if (rationale) {
    return `${formatRationaleExplanation(rationale, model)}\n`;
  }

  const memoryKey = resolveQuerySymbol(symbol, model.memories);
  const memory = memoryKey ? model.memories.get(memoryKey) : undefined;
  if (memory) {
    return `${formatMemoryExplanation(memory, model)}\n`;
  }

  const componentKey = resolveQuerySymbol(symbol, model.components);
  const component = componentKey ? model.components.get(componentKey) : undefined;
  if (component) {
    const lines = [symbol, "  kind: component"];
    if (component.classifiers.size > 0) {
      lines.push("  classifiers:");
      lines.push(
        ...[...component.classifiers.keys()].sort().map((classifier) => `    ${classifier}`)
      );
    }
    lines.push(
      "  grants:",
      ...[...component.grants.keys()].sort().map((grant) => `    ${grant}`),
      "",
      "  functions:",
      ...[...component.functions.keys()].sort().map((name) => `    ${name}`)
    );
    appendShapeTraitContext(
      { kind: "component", name: component.name },
      component.classifiers,
      model,
      lines
    );
    appendFunctionDecisions(component.name, [...component.functions.keys()], model, lines);
    appendComponentRules(component.name, model, lines);
    appendIncidence(component.name, model, lines);
    return `${lines.join("\n")}\n`;
  }

  const relationKey = resolveQuerySymbol(symbol, model.hypergraph.edges);
  const relation = relationKey ? model.hypergraph.edges.get(relationKey) : undefined;
  if (relation) {
    return `${formatRelationExplanation(relation, model)}\n`;
  }

  return explainDecisionSymbol(model, symbol) ?? `No shape facts found for ${symbol}.\n`;
}

/**
 * Rules, reevaluations, and traits are looked up after every other kind: a name
 * one of them shares with a resource, component, relation, or context explains
 * that declaration first.
 */
function explainDecisionSymbol(model: Model, symbol: string): string | undefined {
  const rules = new Map(model.rules.map((rule) => [rule.name, rule]));
  const symbolAmbiguity = formatAmbiguousQuerySymbol(symbol, [
    { kind: "rule", map: rules },
    { kind: "reevaluation", map: model.reevaluations },
    { kind: "trait", map: model.traits, matches: traitQueryMatches }
  ]);
  if (symbolAmbiguity) {
    return symbolAmbiguity;
  }

  const ruleKey = resolveQuerySymbol(symbol, rules);
  const rule = ruleKey ? rules.get(ruleKey) : undefined;
  if (rule) {
    return `${formatRuleExplanation(rule, model)}\n`;
  }

  const reevaluationKey = resolveQuerySymbol(symbol, model.reevaluations);
  const reevaluation = reevaluationKey ? model.reevaluations.get(reevaluationKey) : undefined;
  if (reevaluation) {
    return `${formatReevaluationExplanation(reevaluation, model)}\n`;
  }

  const traitKeys = traitQueryMatches(symbol, model.traits);
  const trait = traitKeys.length === 1 ? model.traits.get(traitKeys[0] ?? "") : undefined;
  if (trait) {
    return `${formatTraitExplanation(trait)}\n`;
  }
  return undefined;
}

/**
 * Trait matches for a query. A module may declare a trait with the same name as
 * a prelude trait, which shadows the prelude one inside that module only, so a
 * bare name that is both the prelude key and a declared trait's local name is
 * ambiguous rather than resolved to the prelude.
 */
function traitQueryMatches<T extends { name: string }>(
  symbol: string,
  traits: ReadonlyMap<string, T>
): string[] {
  const declared = [...traits.keys()]
    .filter((key) => key !== symbol && localNameOf(key) === symbol)
    .sort(compareCodepointStrings);
  return traits.has(symbol) ? [symbol, ...declared] : declared;
}

/**
 * Appends the shape-trait obligation sections (required context, satisfying
 * context, and active guards) for a component or resource target to an explain
 * listing. The listed guards are enforced: `modify` and `remove` change entries
 * emit guarded-change events for component and resource targets.
 */
function appendShapeTraitContext(
  target: ShapeTarget,
  traits: ReadonlyMap<string, Provenance>,
  model: Model,
  lines: string[]
): void {
  const requirements = requirementsForTarget(model, target.kind, traits);
  if (requirements.length > 0) {
    lines.push("", "  required context:");
    lines.push(
      ...requirements.map(
        (requirement) => `    ${formatContextRequirement(requirement.contextType, target)}`
      )
    );
  }
  appendContextAndGuardSections(target, model, lines);
}

/**
 * Appends the "satisfied by" and "memory guards" sections for a target. Split
 * out so relation explain (which carries no shape traits and so has no required
 * context) can list its guards without a fake empty trait map.
 */
function appendContextAndGuardSections(target: ShapeTarget, model: Model, lines: string[]): void {
  const satisfiedBy = matchingContextsForTarget(target, model);
  if (satisfiedBy.length > 0) {
    lines.push("", "  satisfied by:");
    lines.push(...satisfiedBy.map((context) => `    ${context.kind} ${context.name}`));
  }
  appendGuardSection(target, model, lines);
}

/**
 * Appends the "memory guards" section: each guarding rationale or memory, with
 * its summary quoted beneath it so the decision is readable where it applies.
 */
function appendGuardSection(target: ShapeTarget, model: Model, lines: string[]): void {
  const guards = guardsForTarget(target, model);
  if (guards.length === 0) {
    return;
  }
  lines.push("", "  memory guards:");
  for (const guard of guards) {
    lines.push(`    ${guard.kind} ${guard.info.name}`);
    if (guard.info.summary !== undefined) {
      lines.push(`      ${JSON.stringify(guard.info.summary)}`);
    }
  }
}

function compareHyperedges(left: HyperedgeInfo, right: HyperedgeInfo): number {
  return compareKindName(left, right);
}

function resolveQuerySymbol<T extends { name: string }>(
  symbol: string,
  map: ReadonlyMap<string, T>
): string | undefined {
  const matches = querySymbolMatches(symbol, map);
  return matches.length === 1 ? matches[0] : undefined;
}

function querySymbolMatches<T extends { name: string }>(
  symbol: string,
  map: ReadonlyMap<string, T>
): string[] {
  if (map.has(symbol)) {
    return [symbol];
  }
  return [...map.keys()].filter((key) => localNameOf(key) === symbol).sort(compareCodepointStrings);
}

function formatAmbiguousQuerySymbol(
  symbol: string,
  groups: {
    kind: string;
    map: ReadonlyMap<string, { name: string }>;
    matches?: (symbol: string, map: ReadonlyMap<string, { name: string }>) => string[];
  }[]
): string | undefined {
  const candidates = groups.flatMap((group) =>
    (group.matches ?? querySymbolMatches)(symbol, group.map).map((name) => ({
      kind: group.kind,
      name
    }))
  );
  if (candidates.length < 2) {
    return undefined;
  }
  const lines = [
    `Ambiguous shape symbol ${symbol}.`,
    "Candidates:",
    ...candidates.map((candidate) => `  ${candidate.kind} ${candidate.name}`),
    "Use a module-qualified reference."
  ];
  return `${lines.join("\n")}\n`;
}

function allHyperedgesByKind(model: Model, kindFilter?: string): HyperedgeInfo[] {
  const edges: HyperedgeInfo[] = [];
  for (const edge of model.hypergraph.edges.values()) {
    if (!kindFilter || edge.kind === kindFilter) {
      edges.push(edge);
    }
  }
  return edges;
}

export function graphShapeModules(
  modules: ShapeModule[] | CheckModuleInput[],
  symbol: string,
  kindFilter?: string
): string {
  const model = lowerShapeModules(modules);
  const symbolAmbiguity = formatAmbiguousQuerySymbol(symbol, [
    { kind: "relation", map: model.hypergraph.edges },
    { kind: "component", map: model.components },
    { kind: "resource", map: model.resources }
  ]);
  if (symbolAmbiguity) {
    return symbolAmbiguity;
  }

  const relationKey = resolveQuerySymbol(symbol, model.hypergraph.edges);
  const relation = relationKey ? model.hypergraph.edges.get(relationKey) : undefined;
  if (relation) {
    if (kindFilter && relation.kind !== kindFilter) {
      return `No relations match kind ${kindFilter} for ${symbol}.\n`;
    }
    return `${formatHyperedgeLine(relation, 0, model)}\n`;
  }
  const vertexKey =
    resolveQuerySymbol(symbol, model.components) ??
    resolveQuerySymbol(symbol, model.resources) ??
    symbol;
  const incidentNames = model.hypergraph.incidence.get(vertexKey) ?? [];
  const incident = incidentNames
    .map((name) => model.hypergraph.edges.get(name))
    .filter((edge): edge is HyperedgeInfo => edge !== undefined)
    .filter((edge) => !kindFilter || edge.kind === kindFilter)
    .sort(compareHyperedges);

  const lines = [formatVertexHeader(vertexKey, model)];
  if (incident.length === 0) {
    lines.push("  (no incident relations)");
    return `${lines.join("\n")}\n`;
  }

  for (const edge of incident) {
    lines.push(`  ${formatHyperedgeLine(edge, 1, model)}`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Dump every hyperedge in the loaded modules, or only those of `kindFilter`,
 * grouped by kind and sorted by name. Used by `shp graph` with no symbol
 * argument.
 */
export function graphAllShapeModules(
  modules: ShapeModule[] | CheckModuleInput[],
  kindFilter?: string
): string {
  const model = lowerShapeModules(modules);
  const edges = allHyperedgesByKind(model, kindFilter).sort(compareHyperedges);

  if (edges.length === 0) {
    return kindFilter ? `No relations match kind ${kindFilter}.\n` : "No relations declared.\n";
  }

  const lines = ["Hypergraph"];
  let currentKind = "";
  for (const edge of edges) {
    if (edge.kind !== currentKind) {
      currentKind = edge.kind;
      lines.push("", `${currentKind}:`);
    }
    lines.push(`  ${formatHyperedgeLine(edge, 0, model)}`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * `kindFilter`, if provided, scopes hyperedge, incidence, arity, and
 * isolated-vertex participation to a single relation kind; vertex totals
 * always reflect the full model.
 */
export function statsShapeHypergraph(
  modules: ShapeModule[] | CheckModuleInput[],
  kindFilter?: string
): string {
  const model = lowerShapeModules(modules);

  const filteredEdges = allHyperedgesByKind(model, kindFilter);
  const totalEdgeCount = model.hypergraph.edges.size;

  const componentCount = model.components.size;
  const resourceCount = model.resources.size;
  const vertexCount = componentCount + resourceCount;

  let totalIncidences = 0;
  let minArity = Number.POSITIVE_INFINITY;
  let maxArity = 0;
  let widestEdge: HyperedgeInfo | undefined;
  const participatingVertices = new Set<string>();
  for (const edge of filteredEdges) {
    totalIncidences += edge.members.length;
    if (edge.members.length < minArity) {
      minArity = edge.members.length;
    }
    if (edge.members.length > maxArity) {
      maxArity = edge.members.length;
      widestEdge = edge;
    }
    for (const member of edge.members) {
      participatingVertices.add(member.endpoint);
    }
  }

  const isolatedVertices = [...model.components.keys(), ...model.resources.keys()]
    .filter((vertex) => !participatingVertices.has(vertex))
    .sort();

  const lines = ["Hypergraph stats"];
  lines.push(
    `  vertices: ${vertexCount} (${componentCount} component${pluralSuffix(componentCount)}, ${resourceCount} resource${pluralSuffix(resourceCount)})`
  );
  if (kindFilter) {
    lines.push(`  filter: kind=${kindFilter}`);
  }
  lines.push(
    `  hyperedges: ${filteredEdges.length}${kindFilter ? ` (of ${totalEdgeCount} total)` : ""}`
  );
  if (kindFilter) {
    if (filteredEdges.length > 0) {
      lines.push(`    ${kindFilter}: ${filteredEdges.length}`);
    }
  } else {
    const kindCounts = new Map<string, number>();
    for (const edge of filteredEdges) {
      kindCounts.set(edge.kind, (kindCounts.get(edge.kind) ?? 0) + 1);
    }
    for (const [kind, count] of [...kindCounts.entries()].sort(([leftKind], [rightKind]) =>
      leftKind.localeCompare(rightKind)
    )) {
      lines.push(`    ${kind}: ${count}`);
    }
  }
  lines.push(`  incidences: ${totalIncidences}`);
  if (filteredEdges.length > 0) {
    const averageArity = totalIncidences / filteredEdges.length;
    lines.push(`  arity: min ${minArity}, max ${maxArity}, avg ${averageArity.toFixed(2)}`);
    if (maxArity > 2 && widestEdge) {
      lines.push(`    widest: ${widestEdge.kind} ${displaySymbol(widestEdge.name)}`);
    }
  }
  lines.push(`  isolated vertices: ${isolatedVertices.length}`);
  if (isolatedVertices.length > 0 && isolatedVertices.length <= 8) {
    lines.push(
      `    ${isolatedVertices.map((vertex) => formatVertexHeader(vertex, model)).join(", ")}`
    );
  }
  return `${lines.join("\n")}\n`;
}

function pluralSuffix(count: number): string {
  return count === 1 ? "" : "s";
}

function guardsForTarget(
  target: ShapeTarget,
  model: Model
): { kind: ContextKind; info: RationaleInfo | MemoryInfo }[] {
  const guards: { kind: ContextKind; info: RationaleInfo | MemoryInfo }[] = [];
  for (const rationale of model.rationales.values()) {
    if (
      targetsEqual(rationale.appliesTo ?? rationale.target, target) &&
      hasGuardAction(rationale)
    ) {
      guards.push({ kind: "rationale", info: rationale });
    }
  }
  for (const memory of model.memories.values()) {
    if (targetsEqual(memory.appliesTo ?? memory.target, target) && hasGuardAction(memory)) {
      guards.push({ kind: "memory", info: memory });
    }
  }
  return guards.sort((left, right) =>
    compareKindName(
      { kind: left.kind, name: left.info.name },
      { kind: right.kind, name: right.info.name }
    )
  );
}

function formatRelationExplanation(relation: HyperedgeInfo, model: Model): string {
  const lines = [
    displaySymbol(relation.name),
    "  kind: relation",
    `  relation kind: ${relation.kind}`,
    `  ordered: ${relation.ordered ? "true" : "false"}`,
    "  connects:"
  ];
  for (const member of relation.members) {
    const role = member.role ? ` as ${member.role}` : "";
    lines.push(`    ${member.index}: ${displaySymbol(member.endpoint)}${role}`);
  }
  if (relation.summary) {
    lines.push("", `  summary: ${JSON.stringify(relation.summary)}`);
  }
  if (relation.fingerprintExpectations.length > 0) {
    lines.push("", "  fingerprint expectations:");
    lines.push(
      ...relation.fingerprintExpectations
        .sort((left, right) =>
          `${left.endpoint}:${left.provider}`.localeCompare(`${right.endpoint}:${right.provider}`)
        )
        .map(
          (expectation) =>
            `    ${displaySymbol(expectation.endpoint)} ${expectation.provider}(${JSON.stringify(expectation.value)})`
        )
    );
  }
  appendContextAndGuardSections({ kind: "relation", name: relation.name }, model, lines);
  return lines.join("\n");
}

/**
 * The authored functions that declare an effect on a resource, one line each
 * with those effects. A `forbid path` over `provides` follows these as steps
 * from the function's component to the resource.
 */
function appendEffectFunctions(resource: string, model: Model, lines: string[]): void {
  const entries = [...model.components.values()].flatMap((component) =>
    [...component.functions.values()].flatMap((fn) => {
      if (fn.generatedAstCandidate || fn.effects.kind !== "complete") {
        return [];
      }
      const effects = [
        ...new Set(
          fn.effects.entries
            .filter((entry) => entry.term.target === resource)
            .map((entry) => formatTerm(entry.term.name, resource))
        )
      ].sort(compareCodepointStrings);
      return effects.length === 0
        ? []
        : [`    ${displaySymbol(component.name)}.${fn.name}: ${effects.join(", ")}`];
    })
  );
  if (entries.length === 0) {
    return;
  }
  lines.push("", "  functions with effects:", ...entries.sort(compareCodepointStrings));
}

/**
 * Appends the "decisions on functions" section: the Decision line of each
 * rationale and memory on one of the component's functions, with its target.
 */
function appendFunctionDecisions(
  component: string,
  functions: readonly string[],
  model: Model,
  lines: string[]
): void {
  const entries = [...functions].sort(compareCodepointStrings).flatMap((name) => {
    const target = functionTarget(component, name);
    return decisionsForTarget(target, model).flatMap((decision) => [
      `    ${formatDecisionLine(decision)}`,
      `      applies to ${formatTarget(target)}`
    ]);
  });
  if (entries.length > 0) {
    lines.push("", "  decisions on functions:", ...entries);
  }
}

/**
 * Appends the "rules" section: the clauses that name the component, `forbid
 * path` from or to it and `forbid provides ... except` it, and the `forbid
 * hypercycle` clauses over a relation kind it takes part in.
 */
function appendComponentRules(component: string, model: Model, lines: string[]): void {
  const incidentKinds = new Set(
    (model.hypergraph.incidence.get(component) ?? []).flatMap(
      (name) => model.hypergraph.edges.get(name)?.kind ?? []
    )
  );
  const rules = model.rules
    .map((rule) => ({
      name: rule.name,
      members: ruleMemberLines({
        ...rule,
        whenHas: [],
        forbidEffects: [],
        forbidProvides: rule.forbidProvides.filter((forbid) => forbid.except === component),
        forbidHypercycles: rule.forbidHypercycles.filter((forbid) =>
          forbid.kinds.length === 0
            ? incidentKinds.size > 0
            : forbid.kinds.some((kind) => incidentKinds.has(kind))
        ),
        forbidPaths: rule.forbidPaths.filter(
          (forbid) => forbid.source === component || forbid.target === component
        )
      })
    }))
    .filter((rule) => rule.members.length > 0)
    .sort((left, right) => compareCodepointStrings(left.name, right.name));
  if (rules.length > 0) {
    lines.push("", "  rules:", ...ruleLines(rules).map((line) => `    ${line}`));
  }
}

function appendIncidence(vertex: string, model: Model, lines: string[]): void {
  const incident = (model.hypergraph.incidence.get(vertex) ?? [])
    .map((name) => model.hypergraph.edges.get(name))
    .filter((edge): edge is HyperedgeInfo => edge !== undefined)
    .sort(compareHyperedges);
  if (incident.length === 0) {
    return;
  }
  lines.push("", "  relations:");
  for (const edge of incident) {
    lines.push(`    ${formatHyperedgeLine(edge, 2, model)}`);
  }
}

function formatRationaleExplanation(rationale: RationaleInfo, model: Model): string {
  const lines = [
    rationale.name,
    "  kind: rationale",
    `  type: ${rationale.contextType}`,
    `  target: ${formatTarget(rationale.target)}`
  ];
  appendContextExplanationFields(lines, "rationale", rationale, model);
  return lines.join("\n");
}

function formatMemoryExplanation(memory: MemoryInfo, model: Model): string {
  const lines = [
    memory.name,
    "  kind: memory",
    `  type: ${memory.contextType}`,
    `  target: ${formatTarget(memory.target)}`
  ];
  if (memory.status) {
    lines.push(`  status: ${memory.status}`);
  }
  if (memory.confidence) {
    lines.push(`  confidence: ${memory.confidence}`);
  }
  appendContextExplanationFields(lines, "memory", memory, model);
  return lines.join("\n");
}

function appendContextExplanationFields(
  lines: string[],
  kind: ContextKind,
  context: RationaleInfo | MemoryInfo,
  model: Model
): void {
  if (context.owner) {
    lines.push(`  owner: ${context.owner}`);
  }
  if (context.reviewBy) {
    lines.push(`  review_by: ${context.reviewBy}`);
  }
  appendDecisionTextFields(lines, "  ", context);
  if (context.protects.length > 0) {
    lines.push("  protects:");
    lines.push(
      ...context.protects.map((item) => `    ${protectedPropertyText(item, context, model)}`)
    );
  }
  if (context.guards.length > 0) {
    lines.push("  guards:");
    lines.push(...context.guards.map((guard) => `    on_change require ${guard.requirement}`));
  }
  appendSourceRefs(lines, "enforced_by", context.enforcedBy);
  appendSourceRefs(lines, "evidence", context.evidence);
  if ("observed" in context) {
    appendSourceRefs(lines, "observed", context.observed);
  }
  const reevaluations = [...model.reevaluations.values()]
    .filter(
      (reevaluation) =>
        reevaluation.satisfiesKind === kind && reevaluation.satisfiesName === context.name
    )
    .sort(compareReevaluationsNewestFirst);
  if (reevaluations.length > 0) {
    lines.push("  reevaluations:");
    lines.push(
      ...reevaluations.map((reevaluation) => `    ${reevaluationLine(reevaluation, model)}`)
    );
  }
}

/** The decision's text: `why` (rationales only) and `summary`, JSON-quoted. */
function appendDecisionTextFields(
  lines: string[],
  indent: string,
  context: RationaleInfo | MemoryInfo
): void {
  if ("why" in context && context.why) {
    lines.push(`${indent}why: ${context.why}`);
  }
  if (context.summary !== undefined) {
    lines.push(`${indent}summary: ${JSON.stringify(context.summary)}`);
  }
}

function appendSourceRefs(
  lines: string[],
  label: string,
  refs: readonly { language: string; path: string }[]
): void {
  if (refs.length === 0) {
    return;
  }
  lines.push(`  ${label}:`);
  lines.push(...refs.map((ref) => `    ${formatSourceRefInfo(ref)}`));
}

function compareReevaluationsNewestFirst(left: ReevaluationInfo, right: ReevaluationInfo): number {
  return (
    compareCodepointStrings(right.decidedOn ?? "", left.decidedOn ?? "") ||
    compareCodepointStrings(left.name, right.name)
  );
}

/**
 * `2026-04-02 Confirmed by EditorTeam (Name): "summary"`, newest first in
 * listings. A reevaluation that fails validation satisfies no guard, so the
 * line says why instead of reading like a confirmed review.
 */
function reevaluationLine(reevaluation: ReevaluationInfo, model: Model): string {
  const reviewer = reevaluation.reviewer ? ` by ${reevaluation.reviewer}` : "";
  const reasons = reevaluationValidationReasons(reevaluation, model);
  const invalid = reasons.length === 0 ? "" : ` (invalid: ${reasons.join(", ")})`;
  const summary =
    reevaluation.summary === undefined ? "" : `: ${JSON.stringify(reevaluation.summary)}`;
  return `${reevaluation.decidedOn ?? "undated"} ${reevaluation.outcome ?? "no outcome"}${reviewer} (${displaySymbol(reevaluation.name)})${invalid}${summary}`;
}

/**
 * Renders a protected property for listings, omitting an empty value. A
 * `shape` label that names no trait is marked: a change cannot be matched
 * against it, so a reevaluation guard on the context fires on any change to
 * the target, and without one the label checks nothing.
 */
function protectedPropertyText(
  property: ProtectedProperty,
  context: ContextObjectInfo,
  model: Model
): string {
  const text = property.value ? `${property.kind} ${property.value}` : property.kind;
  const target = context.appliesTo ?? context.target;
  const labelOnly =
    property.kind === "shape" &&
    classifyProtectedProperty(model, property, target.kind).kind === "opaque";
  if (!labelOnly) {
    return text;
  }
  return context.guards.some(requiresReevaluation)
    ? `${text} (label only; guard fires on any change)`
    : `${text} (label only; not checked)`;
}

function formatRuleExplanation(rule: RuleInfo, model: Model): string {
  const lines = [rule.name, "  kind: rule", "  members:"];
  lines.push(...ruleMemberLines(rule).map((line) => `    ${line}`));
  const decisions = decisionsForTarget({ kind: "rule", name: rule.name }, model);
  if (decisions.length > 0) {
    lines.push("", ...decisions.map((decision) => `  ${formatDecisionLine(decision)}`));
  }
  return lines.join("\n");
}

/** Each rule's name, then its members indented beneath it. */
export function ruleLines(
  rules: readonly { name: string; members: readonly string[] }[]
): string[] {
  return rules.flatMap((rule) => [
    `rule ${displaySymbol(rule.name)}`,
    ...rule.members.map((member) => `  ${member}`)
  ]);
}

/** A rule's members in Shape syntax, grouped by member kind. */
export function ruleMemberLines(rule: RuleInfo): string[] {
  return [
    ...rule.whenHas.map((when) => `when ${when.subject} has ${displaySymbol(when.trait)}`),
    ...rule.forbidEffects.map(
      (forbid) =>
        `forbid ${forbid.final ? "final " : ""}${formatTerm(forbid.effect, forbid.target ?? "")}`
    ),
    ...rule.forbidProvides.map(
      (forbid) =>
        `forbid provides ${displaySymbol(forbid.target)}${forbid.except ? ` except ${displaySymbol(forbid.except)}` : ""}`
    ),
    ...rule.forbidHypercycles.map(
      (forbid) =>
        `forbid hypercycle${forbid.kinds.length > 0 ? ` over ${forbid.kinds.join(" or ")}` : ""}`
    ),
    ...rule.forbidPaths.map(
      (forbid) =>
        `forbid path ${displaySymbol(forbid.source)} -> ${displaySymbol(forbid.target)} over ${forbid.kinds.join(" or ")}`
    )
  ];
}

function formatReevaluationExplanation(reevaluation: ReevaluationInfo, model: Model): string {
  const lines = [reevaluation.name, "  kind: reevaluation"];
  if (reevaluation.satisfiesKind && reevaluation.satisfiesName) {
    lines.push(
      `  satisfies: ${reevaluation.satisfiesKind} ${displaySymbol(reevaluation.satisfiesName)}`
    );
  }
  for (const [label, value] of [
    ["outcome", reevaluation.outcome],
    ["reviewer", reevaluation.reviewer],
    ["approver", reevaluation.approver],
    ["decided_on", reevaluation.decidedOn]
  ] as const) {
    if (value) {
      lines.push(`  ${label}: ${value}`);
    }
  }
  if (reevaluation.summary !== undefined) {
    lines.push(`  summary: ${JSON.stringify(reevaluation.summary)}`);
  }
  appendSourceRefs(lines, "evidence", reevaluation.evidence);
  const reasons = reevaluationValidationReasons(reevaluation, model);
  if (reasons.length > 0) {
    lines.push(`  invalid: ${reasons.join(", ")}`);
  }
  return lines.join("\n");
}

function formatTraitExplanation(trait: TraitInfo): string {
  const lines = [trait.name, "  kind: trait"];
  if (trait.typeParams.length > 0) {
    lines.push(
      `  type parameters: ${trait.typeParams
        .map((param) => (param.bound ? `${param.name}: ${param.bound}` : param.name))
        .join(", ")}`
    );
  }
  const forbids = (final: boolean): string[] =>
    trait.finalForbids
      .filter((forbid) => forbid.final === final)
      .map((forbid) => `    ${formatTerm(forbid.effect, forbid.target ?? "")}`);
  const finalForbids = forbids(true);
  if (finalForbids.length > 0) {
    lines.push("  final forbidden effects:", ...finalForbids);
  }
  const otherForbids = forbids(false);
  if (otherForbids.length > 0) {
    lines.push("  forbidden effects:", ...otherForbids);
  }
  if (trait.contextRequirements.length > 0) {
    lines.push("  required context:");
    lines.push(
      ...trait.contextRequirements.map(
        (requirement) =>
          `    ${requirement.contextType} on ${requirement.targetKind}, satisfied by ${requirement.satisfiedBy.join(" or ")}${requirement.requiresDescription ? "; requires a description" : ""}`
      )
    );
  }
  return lines.join("\n");
}

function formatRationaleMemoryListEntry(rationale: RationaleInfo, model: Model): string[] {
  const lines = [`rationale ${displaySymbol(rationale.name)}`, `type: ${rationale.contextType}`];
  appendContextListFields(lines, rationale, model);
  return lines;
}

function formatMemoryListEntry(memory: MemoryInfo, model: Model): string[] {
  const lines = [`memory ${displaySymbol(memory.name)}`, `type: ${memory.contextType}`];
  if (memory.status) {
    lines.push(`status: ${memory.status}`);
  }
  if (memory.confidence) {
    lines.push(`confidence: ${memory.confidence}`);
  }
  appendContextListFields(lines, memory, model);
  return lines;
}

function appendContextListFields(
  lines: string[],
  context: RationaleInfo | MemoryInfo,
  model: Model
): void {
  if (context.protects.length > 0) {
    lines.push(
      `protects: ${context.protects.map((item) => protectedPropertyText(item, context, model)).join(", ")}`
    );
  }
  if (context.owner) {
    lines.push(`owner: ${context.owner}`);
  }
  if (context.reviewBy) {
    lines.push(`review_by: ${context.reviewBy}`);
  }
  appendDecisionTextFields(lines, "", context);
  if (context.enforcedBy.length > 0) {
    lines.push(`enforced_by: ${context.enforcedBy.map(formatSourceRefInfo).join(", ")}`);
  }
}

function isObligationDiagnostic(diagnostic: ShapeDiagnostic): diagnostic is Extract<
  SemanticDiagnostic,
  {
    kind:
      | "missing_required_context"
      | "missing_required_description"
      | "guarded_shape_changed"
      | "invalid_reevaluation"
      | "stale_memory";
  }
> {
  return (
    diagnostic.kind === "missing_required_context" ||
    diagnostic.kind === "missing_required_description" ||
    diagnostic.kind === "guarded_shape_changed" ||
    diagnostic.kind === "invalid_reevaluation" ||
    diagnostic.kind === "stale_memory"
  );
}

function formatHyperedgeLine(edge: HyperedgeInfo, _indent: number, model: Model): string {
  const separator = edge.ordered ? " -> " : ", ";
  const labelled = edge.members.map((member) => formatHyperedgeMember(member, model));
  const set = edge.ordered ? labelled.join(separator) : `{ ${labelled.join(separator)} }`;
  const summary = edge.summary ? `  // ${edge.summary}` : "";
  return `${edge.kind} ${displaySymbol(edge.name)}: ${set}${summary}`;
}

function formatHyperedgeMember(member: HyperedgeMember, model: Model): string {
  const role = member.role ? ` as ${member.role}` : "";
  const kind = vertexKindLabel(member.endpoint, model);
  return `${displaySymbol(member.endpoint)}${kind}${role}`;
}

function vertexKindLabel(name: string, model: Model): string {
  if (model.components.has(name)) {
    return " (component)";
  }
  if (model.resources.has(name)) {
    return " (resource)";
  }
  return "";
}

function formatVertexHeader(name: string, model: Model): string {
  const kind = vertexKindLabel(name, model).trim();
  return kind ? `${displaySymbol(name)} ${kind}` : displaySymbol(name);
}
