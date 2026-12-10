// Decision edits: every edit a change makes to a recorded decision, found by
// comparing the lowered base and head models. Comparing lowered models rather
// than source means change blocks are already applied and names already
// resolved, so a rule removed by a `change`, a rule narrowed during a rename,
// and a declaration that makes a rule name a different resource all show up.
// Removals, narrowed rules, lost final forbids, and rewritten decision text are
// reported as `decision_edit` errors, whether or not they silence an error;
// additions and routine edits (grants, reevaluations, review dates) are listed
// as notes. Generated AST declarations are left out on both sides.
import type {
  ComponentInfo,
  DecisionText,
  FinalForbidPattern,
  MemoryInfo,
  Model,
  Provenance,
  RationaleInfo,
  ReevaluationInfo,
  ResourceInfo,
  RuleInfo,
  SemanticDiagnostic,
  ShapeTarget
} from "./model.ts";
import { compareCodepointStrings } from "../shape-strings.ts";
import { deriveFinalForbidsForResource } from "./derivations.ts";
import { decisionsForTarget } from "./decisions.ts";
import { displaySymbol, splitFunctionTarget, splitQualifiedName } from "./display.ts";
import { describeProvenance } from "./provenance.ts";
import { normalizeRepoPath } from "./globs.ts";
import { reevaluationKey } from "./rules/guards.ts";

export type DecisionEditDiagnostic = Extract<SemanticDiagnostic, { kind: "decision_edit" }>;

export type DecisionEdit = {
  /**
   * The edited declaration as `kind Name`, the way a rule loosening report
   * names it, so a report about the same declaration is not repeated.
   */
  declaration: string;
  diagnostic: DecisionEditDiagnostic;
};

export type DecisionEditReport = {
  edits: DecisionEdit[];
  /** Additions and routine edits, one sorted line each. */
  notes: string[];
};

/** Base names the change renamed or moved, mapped to their head names. */
type Renames = {
  components: ReadonlyMap<string, string>;
  resources: ReadonlyMap<string, string>;
};

/**
 * Compares the authored declarations of `base` and `head` and reports each edit
 * to a recorded decision. A component counts as renamed when it is the only
 * base component missing from the head with its function and owned-resource
 * names, and the head has exactly one new component with the same names. A
 * resource counts as renamed or moved when a component that owned it at the
 * base (under its head name) no longer owns it and owns exactly one new
 * resource instead; when the base name still exists in the head, that new
 * resource must also keep the base resource's local name. Renames are
 * compared under their head names and are not reported.
 */
export function findDecisionEdits(base: Model, head: Model, repoRoot: string): DecisionEditReport {
  const renames = findRenames(base, head);
  const report = new Report(repoRoot);
  for (const [kind, map] of [
    ["component", renames.components],
    ["resource", renames.resources]
  ] as const) {
    for (const [from, to] of map) {
      report.note(`${kind} renamed: ${from} -> ${to}`);
    }
  }
  const editedRules = compareRules(base, head, renames, report);
  compareFinalForbids(base, head, renames, editedRules, report);
  compareContexts("rationale", base.rationales, head.rationales, base, head, renames, report);
  compareContexts("memory", base.memories, head.memories, base, head, renames, report);
  compareImplementations(base, head, renames, report);
  compareBindings(base, head, report);
  noteAddedTraits(base, head, report);
  noteAddedGrants(base, head, renames, report);
  noteAddedReevaluations(base, head, report);
  return report.finish();
}

class Report {
  private readonly edits: DecisionEdit[] = [];
  private readonly notes = new Set<string>();

  constructor(private readonly repoRoot: string) {}

  edit(input: {
    kind: string;
    name: string;
    /** Completes "This change ..." up to the declaration, which follows it. */
    verb: string;
    /** Follows the declaration, for example ` (renamed Ledger)`. */
    suffix?: string;
    details: string[];
    decisions?: DecisionText[];
    base?: Provenance;
    head?: Provenance;
  }): void {
    const declaration = `${input.kind} ${displaySymbol(input.name)}`;
    const filePath = input.head?.filePath ?? input.base?.filePath;
    this.edits.push({
      declaration,
      diagnostic: {
        kind: "decision_edit",
        edit: `${input.verb} ${declaration}${input.suffix ?? ""}`,
        details: input.details,
        decisions: input.decisions,
        filePath: filePath === undefined ? undefined : normalizeRepoPath(filePath, this.repoRoot),
        causedBy: [
          ...(input.base ? [`base ${this.describe(input.base)}`] : []),
          ...(input.head ? [this.describe(input.head)] : [])
        ]
      }
    });
  }

  note(line: string): void {
    this.notes.add(line);
  }

  finish(): DecisionEditReport {
    return { edits: this.edits, notes: [...this.notes].toSorted(compareCodepointStrings) };
  }

  private describe(provenance: Provenance): string {
    return describeProvenance({
      ...provenance,
      filePath:
        provenance.filePath === undefined
          ? undefined
          : normalizeRepoPath(provenance.filePath, this.repoRoot)
    });
  }
}

// ---------------------------------------------------------------- renames

function findRenames(base: Model, head: Model): Renames {
  const components = pairBySignature(
    authoredNames(base.components, base).filter((name) => !head.components.has(name)),
    authoredNames(head.components, head).filter((name) => !base.components.has(name)),
    (name) => componentSignature(base.components.get(name)),
    (name) => componentSignature(head.components.get(name))
  );
  const resources = new Map<string, string>();
  for (const name of authoredNames(base.resources, base)) {
    const moved = movedResource(name, base, head, components);
    if (moved !== undefined) {
      resources.set(name, moved);
    }
  }
  return { components, resources };
}

/** Pairs base and head names whose signature no other name on either side shares. */
function pairBySignature(
  baseNames: readonly string[],
  headNames: readonly string[],
  baseSignature: (name: string) => string,
  headSignature: (name: string) => string
): Map<string, string> {
  const group = (names: readonly string[], signature: (name: string) => string) => {
    const groups = new Map<string, string[]>();
    for (const name of names) {
      const key = signature(name);
      groups.set(key, [...(groups.get(key) ?? []), name]);
    }
    return groups;
  };
  const headGroups = group(headNames, headSignature);
  const pairs = new Map<string, string>();
  for (const [signature, names] of group(baseNames, baseSignature)) {
    const candidates = headGroups.get(signature) ?? [];
    const [baseName] = names;
    const [headName] = candidates;
    if (names.length === 1 && candidates.length === 1 && baseName && headName) {
      pairs.set(baseName, headName);
    }
  }
  return pairs;
}

function componentSignature(component: ComponentInfo | undefined): string {
  if (component === undefined) {
    return "";
  }
  return JSON.stringify([
    [...component.functions.keys()].toSorted(compareCodepointStrings),
    [...component.owns.keys()].map(displaySymbol).toSorted(compareCodepointStrings)
  ]);
}

function movedResource(
  name: string,
  base: Model,
  head: Model,
  components: ReadonlyMap<string, string>
): string | undefined {
  const stillExists = head.resources.has(name);
  const candidates = new Set<string>();
  for (const [ownerName, owner] of base.components) {
    if (!owner.owns.has(name)) {
      continue;
    }
    const headOwner = head.components.get(components.get(ownerName) ?? ownerName);
    if (headOwner === undefined) {
      continue;
    }
    if (headOwner.owns.has(name)) {
      return undefined;
    }
    for (const owned of headOwner.owns.keys()) {
      const isNew = head.resources.has(owned) && !base.resources.has(owned);
      if (isNew && (!stillExists || displaySymbol(owned) === displaySymbol(name))) {
        candidates.add(owned);
      }
    }
  }
  const [only] = candidates;
  return candidates.size === 1 ? only : undefined;
}

function renamed(name: string, renames: Renames): string {
  return renames.components.get(name) ?? renames.resources.get(name) ?? name;
}

function renamedTarget(target: ShapeTarget, renames: Renames): ShapeTarget {
  if (target.kind === "fn") {
    const [component, fn] = splitFunctionTarget(target.name);
    return component && fn ? { kind: "fn", name: `${renamed(component, renames)}.${fn}` } : target;
  }
  return target.kind === "component" || target.kind === "resource"
    ? { kind: target.kind, name: renamed(target.name, renames) }
    : target;
}

// ---------------------------------------------------------------- rules

/** Reports removed and narrowed rules, and returns their names. */
function compareRules(base: Model, head: Model, renames: Renames, report: Report): Set<string> {
  const baseRules = rulesByName(base);
  const headRules = rulesByName(head);
  const edited = new Set<string>();
  for (const [name, baseRule] of baseRules) {
    const headRule = headRules.get(name);
    const decisions = decisionsForTarget({ kind: "rule", name }, base);
    const baseClauses = ruleClauses(baseRule, (endpoint) => renamed(endpoint, renames));
    // The base as written, with each renamed endpoint's head name beside it.
    const baseText = formatClauses(
      ruleClauses(baseRule, (endpoint) => {
        const headName = renamed(endpoint, renames);
        return headName === endpoint ? endpoint : `${endpoint} (now ${headName})`;
      })
    );
    if (headRule === undefined) {
      report.edit({
        kind: "rule",
        name,
        verb: "removes",
        details: [`  base: ${baseText}`],
        decisions,
        base: baseRule.provenance
      });
      edited.add(name);
      continue;
    }
    const headClauses = ruleClauses(headRule, (endpoint) => endpoint);
    const lostForbid = baseClauses.forbids.some(
      (clause) => !headClauses.forbids.some((candidate) => covers(candidate, clause))
    );
    const addedCondition = headClauses.whens.some(
      (clause) => !baseClauses.whens.some((candidate) => candidate.text === clause.text)
    );
    if (lostForbid || addedCondition) {
      report.edit({
        kind: "rule",
        name,
        verb: "narrows",
        details: [`  base: ${baseText}`, `  head: ${formatClauses(headClauses)}`],
        decisions,
        base: baseRule.provenance,
        head: headRule.provenance
      });
      edited.add(name);
    } else if (formatClauses(baseClauses) !== formatClauses(headClauses)) {
      report.note(`rule widened: ${displaySymbol(name)}`);
    }
  }
  for (const name of headRules.keys()) {
    if (!baseRules.has(name)) {
      report.note(`rule added: ${displaySymbol(name)}`);
    }
  }
  return edited;
}

function rulesByName(model: Model): Map<string, RuleInfo> {
  return new Map(
    model.rules
      .filter((rule) => isAuthored(rule.name, model))
      .map((rule): [string, RuleInfo] => [rule.name, rule])
  );
}

/**
 * One clause of a rule in canonical form. A path or hypercycle clause over
 * several kinds becomes one clause per kind, so a rule that only adds kinds is
 * not reported as narrowed.
 */
type Clause = {
  text: string;
  /** For `forbid provides`: the target and the exception, compared on their own. */
  provides?: { target: string; except?: string };
  /** For a forbidden effect: whether it is final. */
  effect?: { term: string; final: boolean };
};

type RuleClauses = { whens: Clause[]; forbids: Clause[] };

function ruleClauses(rule: RuleInfo, endpoint: (name: string) => string): RuleClauses {
  const whens = rule.whenHas.map((when) => ({ text: `when ${when.subject} has ${when.trait}` }));
  const forbids: Clause[] = [
    ...rule.forbidEffects.map((forbid) => effectClause(forbid, endpoint)),
    ...rule.forbidProvides.map((forbid) => {
      const target = endpoint(forbid.target);
      const except = forbid.except === undefined ? undefined : endpoint(forbid.except);
      return {
        text: `forbid provides ${target}${except === undefined ? "" : ` except ${except}`}`,
        provides: { target, except }
      };
    }),
    ...rule.forbidHypercycles.flatMap((forbid) =>
      forbid.kinds.map((kind) => ({ text: `forbid hypercycle over ${kind}` }))
    ),
    ...rule.forbidPaths.flatMap((forbid) =>
      forbid.kinds.map((kind) => ({
        text: `forbid path ${endpoint(forbid.source)} -> ${endpoint(forbid.target)} over ${kind}`
      }))
    )
  ];
  const sorted = (clauses: Clause[]) =>
    clauses.toSorted((left, right) => compareCodepointStrings(left.text, right.text));
  return { whens: sorted(whens), forbids: sorted(forbids) };
}

function effectClause(forbid: FinalForbidPattern, endpoint: (name: string) => string): Clause {
  const target =
    forbid.target === undefined || forbid.targetBinding !== "concrete"
      ? (forbid.target ?? "")
      : endpoint(forbid.target);
  const term = `${forbid.effect}<${target}>`;
  return {
    text: `forbid ${forbid.final ? "final " : ""}${term}`,
    effect: { term, final: forbid.final }
  };
}

/** Whether head clause `candidate` forbids at least what base clause `clause` forbids. */
function covers(candidate: Clause, clause: Clause): boolean {
  if (candidate.text === clause.text) {
    return true;
  }
  if (candidate.provides && clause.provides) {
    return (
      candidate.provides.target === clause.provides.target &&
      candidate.provides.except === undefined
    );
  }
  if (candidate.effect && clause.effect) {
    return candidate.effect.term === clause.effect.term && candidate.effect.final;
  }
  return false;
}

/** The clauses on one line, with a path or hypercycle's kinds joined again. */
function formatClauses(clauses: RuleClauses): string {
  const lines: string[] = [];
  for (const clause of [...clauses.whens, ...clauses.forbids]) {
    const kinded = /^(forbid (?:path|hypercycle) .*) over (\S+)$/.exec(clause.text);
    const previous = lines.at(-1);
    const previousKinded = previous === undefined ? undefined : /^(.*) over (.+)$/.exec(previous);
    if (kinded && previousKinded && previousKinded[1] === kinded[1]) {
      lines[lines.length - 1] = `${previous} or ${kinded[2]}`;
    } else {
      lines.push(clause.text);
    }
  }
  return lines.length === 0 ? "(no clauses)" : lines.join("; ");
}

// ---------------------------------------------------------------- final forbids

const SELF = "\u0000self";

/**
 * Reports each final forbid a base resource loses. A forbid that a removed or
 * narrowed rule declared is left to that rule's report.
 */
function compareFinalForbids(
  base: Model,
  head: Model,
  renames: Renames,
  editedRules: ReadonlySet<string>,
  report: Report
): void {
  for (const name of authoredNames(base.resources, base)) {
    const baseResource = base.resources.get(name);
    if (baseResource === undefined) {
      continue;
    }
    const headName = renames.resources.get(name) ?? name;
    const headResource = head.resources.get(headName);
    const baseForbids = forbidTerms(baseResource, base, (target) => renamed(target, renames));
    const decisions = decisionsForTarget({ kind: "resource", name }, base);
    if (headResource === undefined) {
      if (baseResource.traits.size === 0) {
        continue;
      }
      const lost = [...baseForbids.keys()].toSorted(compareCodepointStrings);
      report.edit({
        kind: "resource",
        name,
        verb: "removes",
        details: [
          `  base: resource ${name} : ${[...baseResource.traits.keys()].join(", ")}`,
          ...(lost.length === 0 ? [] : [`  final forbids lost: ${formatForbids(lost, name)}`])
        ],
        decisions,
        base: baseResource.provenance
      });
      continue;
    }
    const headForbids = forbidTerms(headResource, head, (target) => target);
    const lost = [...baseForbids]
      .filter(([term, source]) => !headForbids.has(term) && !editedRules.has(source.rule ?? ""))
      .map(([term]) => term)
      .toSorted(compareCodepointStrings);
    if (lost.length === 0) {
      continue;
    }
    const renamedSuffix = headName === name ? "" : ` (renamed ${displaySymbol(headName)})`;
    report.edit({
      kind: "resource",
      name,
      verb: `drops final forbids ${formatForbids(lost, name)} from`,
      suffix: renamedSuffix,
      details: [
        `  base: ${formatForbidSources(baseForbids, name)}`,
        `  head: ${headForbids.size === 0 ? "no final forbids" : formatForbidSources(headForbids, headName)}`
      ],
      decisions,
      base: baseResource.provenance,
      head: headResource.provenance
    });
  }
}

type ForbidSource = { label: string; rule?: string };

/**
 * Each final forbid on a resource as `Effect<target>`, with the resource itself
 * as SELF, mapped to the trait or rule that declares it.
 */
function forbidTerms(
  resource: ResourceInfo,
  model: Model,
  endpoint: (name: string) => string
): Map<string, ForbidSource> {
  const terms = new Map<string, ForbidSource>();
  for (const forbid of deriveFinalForbidsForResource(resource, model)) {
    const target = forbid.target === resource.name ? SELF : endpoint(forbid.target);
    terms.set(
      `${forbid.effect}<${target}>`,
      forbid.rule === undefined
        ? { label: `trait ${forbid.trait}` }
        : { label: `rule ${forbid.rule}`, rule: forbid.rule }
    );
  }
  return terms;
}

function formatForbids(terms: readonly string[], resource: string): string {
  return terms
    .map((term) => (term.endsWith(`<${SELF}>`) ? term.slice(0, term.indexOf("<")) : term))
    .map((term) => term.replace(SELF, resource))
    .join(", ");
}

function formatForbidSources(terms: ReadonlyMap<string, ForbidSource>, resource: string): string {
  return [...terms]
    .map(([term, source]) => `forbid final ${term.replace(SELF, resource)} (${source.label})`)
    .toSorted(compareCodepointStrings)
    .join("; ");
}

// ---------------------------------------------------------------- memory and rationale

function compareContexts<Info extends RationaleInfo | MemoryInfo>(
  kind: "rationale" | "memory",
  baseContexts: ReadonlyMap<string, Info>,
  headContexts: ReadonlyMap<string, Info>,
  base: Model,
  head: Model,
  renames: Renames,
  report: Report
): void {
  for (const name of authoredNames(baseContexts, base)) {
    const baseInfo = baseContexts.get(name);
    if (baseInfo === undefined) {
      continue;
    }
    const headInfo = headContexts.get(name);
    const where = { kind, name, base: baseInfo.provenance, head: headInfo?.provenance };
    if (headInfo === undefined) {
      report.edit({
        ...where,
        verb: "removes",
        details: [`  base: ${formatContextTarget(baseInfo)}: ${quote(baseInfo.summary)}`]
      });
      continue;
    }
    const text = (label: string, before: string | undefined, after: string | undefined) => {
      if (before !== after) {
        report.edit({
          ...where,
          verb: `rewrites the ${label} of`,
          details: [`  base: ${quote(before)}`, `  head: ${quote(after)}`]
        });
      }
    };
    text("summary", baseInfo.summary, headInfo.summary);
    text("why", whyOf(baseInfo), whyOf(headInfo));
    text("owner", baseInfo.owner, headInfo.owner);

    const renamedBase = {
      target: renamedTarget(baseInfo.target, renames),
      appliesTo: baseInfo.appliesTo && renamedTarget(baseInfo.appliesTo, renames)
    };
    if (formatContextTarget(renamedBase) !== formatContextTarget(headInfo)) {
      report.edit({
        ...where,
        verb: "retargets",
        details: [
          `  base: ${formatContextTarget(baseInfo)}`,
          `  head: ${formatContextTarget(headInfo)}`
        ]
      });
    }

    const list = (label: string, before: string[], after: string[]) => {
      const kept = new Set(after);
      if (before.some((item) => !kept.has(item))) {
        report.edit({
          ...where,
          verb: `drops ${label} from`,
          details: [`  base: ${formatList(before)}`, `  head: ${formatList(after)}`]
        });
      } else if (after.length > new Set(before).size) {
        report.note(`${kind} ${displaySymbol(name)}: ${label} added`);
      }
    };
    list(
      "guards",
      baseInfo.guards.map((guard) => guard.requirement),
      headInfo.guards.map((guard) => guard.requirement)
    );
    list(
      "protected properties",
      baseInfo.protects.map((property) => `${property.kind} ${property.value}`),
      headInfo.protects.map((property) => `${property.kind} ${property.value}`)
    );
    list(
      "forbidden transforms",
      baseInfo.forbiddenTransforms.map((transform) => transform.label),
      headInfo.forbiddenTransforms.map((transform) => transform.label)
    );

    if (isMemory(baseInfo) && isMemory(headInfo)) {
      if (baseInfo.sensitive && !headInfo.sensitive) {
        report.edit({
          ...where,
          verb: "drops sensitive from",
          details: ["  base: sensitive", "  head: not sensitive"]
        });
      }
      noteField(report, kind, name, "status", baseInfo.status, headInfo.status);
      noteField(report, kind, name, "confidence", baseInfo.confidence, headInfo.confidence);
    }
    noteField(report, kind, name, "review_by", baseInfo.reviewBy, headInfo.reviewBy);
  }
  for (const name of authoredNames(headContexts, head)) {
    if (!baseContexts.has(name)) {
      report.note(`${kind} added: ${displaySymbol(name)}`);
    }
  }
}

function isMemory(info: RationaleInfo | MemoryInfo): info is MemoryInfo {
  return "sensitive" in info;
}

function whyOf(info: RationaleInfo | MemoryInfo): string | undefined {
  return "why" in info ? info.why : undefined;
}

function noteField(
  report: Report,
  kind: string,
  name: string,
  field: string,
  before: string | undefined,
  after: string | undefined
): void {
  if (before !== after) {
    report.note(
      `${kind} ${displaySymbol(name)}: ${field} ${before ?? "(none)"} -> ${after ?? "(none)"}`
    );
  }
}

function formatTarget(target: ShapeTarget): string {
  return `${target.kind} ${target.name}`;
}

/** A rationale or memory's target and `applies_to`, the second only when it differs. */
function formatContextTarget(info: { target: ShapeTarget; appliesTo?: ShapeTarget }): string {
  const target = formatTarget(info.target);
  if (info.appliesTo === undefined) {
    return target;
  }
  const appliesTo = formatTarget(info.appliesTo);
  return appliesTo === target ? `applies_to ${appliesTo}` : `${target}, applies_to ${appliesTo}`;
}

function formatList(items: readonly string[]): string {
  return items.length === 0 ? "(none)" : [...new Set(items)].join(", ");
}

function quote(text: string | undefined): string {
  return text === undefined ? "(none)" : JSON.stringify(text);
}

// ---------------------------------------------------------------- implementations, bindings

function compareImplementations(base: Model, head: Model, renames: Renames, report: Report): void {
  const baseImplementations = new Map(
    base.implementations
      .filter((implementation) => isAuthored(implementation.name, base))
      .map((implementation) => [implementation.name, implementation] as const)
  );
  const headImplementations = new Map(
    head.implementations
      .filter((implementation) => isAuthored(implementation.name, head))
      .map((implementation) => [implementation.name, implementation] as const)
  );
  const signature = (
    implementation: {
      paths: { glob: string }[];
      conformsTo?: string;
      onChangeRequirement?: string;
    },
    conformsTo: string | undefined
  ) =>
    JSON.stringify([
      implementation.paths.map((path) => path.glob).toSorted(compareCodepointStrings),
      conformsTo ?? "",
      implementation.onChangeRequirement ?? ""
    ]);
  const addedBySignature = new Map(
    [...headImplementations.values()]
      .filter((implementation) => !baseImplementations.has(implementation.name))
      .map((implementation) => [
        signature(implementation, implementation.conformsTo),
        implementation.name
      ])
  );
  const renamedTo = new Set<string>();
  for (const [name, baseImplementation] of baseImplementations) {
    const requirement = baseImplementation.onChangeRequirement;
    if (requirement === undefined) {
      continue;
    }
    const headImplementation = headImplementations.get(name);
    const details = [
      `  base: paths ${formatList(baseImplementation.paths.map((path) => path.glob))}; on_change require ${requirement}`
    ];
    if (headImplementation === undefined) {
      const conformsTo =
        baseImplementation.conformsTo === undefined
          ? undefined
          : renamed(baseImplementation.conformsTo, renames);
      const newName = addedBySignature.get(signature(baseImplementation, conformsTo));
      if (newName === undefined) {
        report.edit({
          kind: "implementation",
          name,
          verb: "removes",
          details,
          base: baseImplementation.provenance
        });
      } else {
        renamedTo.add(newName);
        report.note(`implementation renamed: ${name} -> ${newName}`);
      }
    } else if (headImplementation.onChangeRequirement !== requirement) {
      report.edit({
        kind: "implementation",
        name,
        verb: "drops on_change from",
        details: [
          ...details,
          `  head: on_change ${headImplementation.onChangeRequirement === undefined ? "(none)" : `require ${headImplementation.onChangeRequirement}`}`
        ],
        base: baseImplementation.provenance,
        head: headImplementation.provenance
      });
    }
  }
  for (const name of headImplementations.keys()) {
    if (!baseImplementations.has(name) && !renamedTo.has(name)) {
      report.note(`implementation added: ${displaySymbol(name)}`);
    }
  }
}

function compareBindings(base: Model, head: Model, report: Report): void {
  for (const name of authoredNames(base.bindings, base)) {
    const binding = base.bindings.get(name);
    if (binding === undefined || head.bindings.has(name)) {
      continue;
    }
    report.edit({
      kind: "binding",
      name,
      verb: "removes",
      details: [
        `  base: when_changed ${formatList(binding.whenChanged.map((path) => path.glob))}; require_changed ${formatList(binding.requireChanged.map((path) => path.glob))}`
      ],
      base: binding.provenance
    });
  }
  for (const name of authoredNames(head.bindings, head)) {
    if (!base.bindings.has(name)) {
      report.note(`binding added: ${displaySymbol(name)}`);
    }
  }
}

// ---------------------------------------------------------------- notes

function noteAddedTraits(base: Model, head: Model, report: Report): void {
  for (const name of authoredNames(head.traits, head)) {
    if (!base.traits.has(name)) {
      report.note(`trait added: ${displaySymbol(name)}`);
    }
  }
}

function noteAddedGrants(base: Model, head: Model, renames: Renames, report: Report): void {
  const headToBase = new Map([...renames.components].map(([from, to]) => [to, from]));
  for (const name of authoredNames(head.components, head)) {
    const component = head.components.get(name);
    if (component === undefined) {
      continue;
    }
    const baseComponent = base.components.get(headToBase.get(name) ?? name);
    const baseGrants = new Set(
      [...(baseComponent?.grants.keys() ?? [])].map((grant) => renamedGrant(grant, renames))
    );
    for (const grant of component.grants.keys()) {
      if (!baseGrants.has(grant)) {
        report.note(`grant added: ${displaySymbol(name)} ${formatGrant(grant)}`);
      }
    }
  }
}

function renamedGrant(grant: string, renames: Renames): string {
  const parsed = /^([^<]*)<(.*)>$/.exec(grant);
  return parsed ? `${parsed[1]}<${renamed(parsed[2] ?? "", renames)}>` : grant;
}

function formatGrant(grant: string): string {
  const parsed = /^([^<]*)<(.*)>$/.exec(grant);
  if (!parsed) {
    return grant;
  }
  return parsed[2] ? `${parsed[1]}<${displaySymbol(parsed[2])}>` : (parsed[1] ?? grant);
}

function noteAddedReevaluations(base: Model, head: Model, report: Report): void {
  const baseKeys = new Set([...base.reevaluations.values()].map(reevaluationKey));
  for (const name of authoredNames(head.reevaluations, head)) {
    const reevaluation = head.reevaluations.get(name);
    if (reevaluation !== undefined && !baseKeys.has(reevaluationKey(reevaluation))) {
      report.note(formatReevaluation(reevaluation));
    }
  }
}

function formatReevaluation(reevaluation: ReevaluationInfo): string {
  const satisfies =
    reevaluation.satisfiesKind && reevaluation.satisfiesName
      ? ` satisfies ${reevaluation.satisfiesKind} ${displaySymbol(reevaluation.satisfiesName)}`
      : "";
  const outcome = reevaluation.outcome ? `, outcome ${reevaluation.outcome}` : "";
  return `reevaluation added: ${displaySymbol(reevaluation.name)}${satisfies}${outcome}: ${quote(reevaluation.summary)}`;
}

// ---------------------------------------------------------------- shared

/** The names in `entries` that an authored module declares, sorted. */
function authoredNames(entries: ReadonlyMap<string, unknown>, model: Model): string[] {
  return [...entries.keys()]
    .filter((name) => isAuthored(name, model))
    .toSorted(compareCodepointStrings);
}

function isAuthored(name: string, model: Model): boolean {
  const { moduleName } = splitQualifiedName(name);
  return moduleName === undefined || model.modules.get(moduleName)?.generatedAst !== true;
}
