// Decision edits: every edit a change makes to a recorded decision, found by
// comparing the lowered base and head models. Comparing lowered models rather
// than source means change blocks are already applied and names already
// resolved, so a rule removed by a `change`, a rule narrowed during a rename,
// and a declaration that makes a rule name a different resource all show up.
// Removals, narrowed rules and traits, lost final forbids, rewritten decision
// text, and a new resource on the storage of a protected one are reported as
// `decision_edit` errors, whether or not they silence an error; additions,
// renames, moves and routine edits (grants, reevaluations, review dates) are
// listed as notes. Generated AST declarations are left out on both sides.
import type {
  ComponentInfo,
  DecisionText,
  FinalForbidPattern,
  FingerprintInfo,
  ImplementationInfo,
  MemoryInfo,
  Model,
  Provenance,
  RationaleInfo,
  ReevaluationInfo,
  ResourceInfo,
  RuleInfo,
  SemanticDiagnostic,
  ShapeTarget,
  TraitInfo
} from "./model.ts";
import { compareCodepointStrings, normalizeShapeSourcePath } from "../shape-strings.ts";
import { deriveFinalForbidsForResource } from "./derivations.ts";
import { decisionsForTarget } from "./decisions.ts";
import { displaySymbol, formatTerm, splitFunctionTarget, splitQualifiedName } from "./display.ts";
import { describeProvenance } from "./provenance.ts";
import { normalizeRepoPath } from "./globs.ts";
import { reevaluationKey } from "./rules/guards.ts";
import { allContexts } from "./rules/context.ts";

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
  /** Additions, renames, moves and routine edits, one sorted line each. */
  notes: string[];
};

/** Base names the change renamed or moved, mapped to their head names. */
type Renames = {
  components: ReadonlyMap<string, string>;
  resources: ReadonlyMap<string, string>;
  traits: ReadonlyMap<string, string>;
  rules: ReadonlyMap<string, string>;
};

/** Edited rules and traits, by base name, mapped to the head declaration that continues each one. */
type Edited = {
  rules: ReadonlyMap<string, string | undefined>;
  traits: ReadonlyMap<string, string>;
};

/**
 * Compares the authored declarations of `base` and `head` and reports each edit
 * to a recorded decision. Renames and moves are followed by content, not only
 * by name: a component by its functions, a resource by its storage or its
 * owner, a rule by the clauses it forbids, and a trait, memory, rationale,
 * implementation or binding by its local name. A declaration that keeps its
 * name but whose content moved to a new declaration counts as moved, so an
 * empty declaration left under the old name does not keep a rule or trait on
 * it. Renames are compared under their head names and listed as notes.
 */
export function findDecisionEdits(
  base: Model,
  head: Model,
  repoRoot: string,
  files: ChangeFiles = {}
): DecisionEditReport {
  const report = new Report(repoRoot, head);
  const paths: ChangePaths = {
    repoRoot,
    changed: new Set((files.changed ?? []).map((file) => normalizeRepoPath(file, repoRoot))),
    deleted: new Set((files.deleted ?? []).map((file) => normalizeRepoPath(file, repoRoot)))
  };
  const components = matchComponents(base, head);
  const structural = {
    components,
    resources: matchResources(base, head, components),
    traits: matchTraits(base, head)
  };
  const rules = compareRules(base, head, structural, report);
  const renames: Renames = { ...structural, rules: rules.renames };
  for (const [kind, map] of [
    ["component", renames.components],
    ["resource", renames.resources]
  ] as const) {
    for (const [from, to] of map) {
      report.note(`${kind} renamed: ${from} -> ${to}`);
    }
  }
  noteRenamedAndAdded(
    "trait",
    renames.traits,
    base.traits,
    authoredNames(head.traits, head),
    report
  );
  const traits = compareTraits(base, head, renames, report);
  compareFinalForbids(base, head, renames, { rules: rules.edited, traits }, report);
  compareSharedStorage(base, head, renames, report);
  compareContexts(
    "rationale",
    base.rationales,
    head.rationales,
    base,
    head,
    renames,
    report,
    paths
  );
  compareContexts("memory", base.memories, head.memories, base, head, renames, report, paths);
  compareImplementations(base, head, renames, report);
  compareBindings(base, head, report);
  noteAddedGrants(base, head, renames, report);
  noteAddedReevaluations(base, head, report, paths);
  return report.finish();
}

/**
 * The base components and resources the change renamed or moved, mapped to
 * their head names, found by content as `findDecisionEdits` finds them.
 */
export function findEndpointRenames(base: Model, head: Model): Map<string, string> {
  const components = matchComponents(base, head);
  return new Map([...matchResources(base, head, components), ...components]);
}

/** The files a change touches, as the caller lists them. */
export type ChangeFiles = {
  /** The changed files, deleted ones included. */
  changed?: readonly string[];
  /** The changed files that no longer exist. */
  deleted?: readonly string[];
};

type ChangePaths = {
  repoRoot: string;
  changed: ReadonlySet<string>;
  deleted: ReadonlySet<string>;
};

/** A cited path as a repository path. */
function repoPath(path: string, repoRoot: string): string {
  return normalizeRepoPath(normalizeShapeSourcePath(path), repoRoot);
}

/**
 * Pairs each enforcing test the head no longer lists with one it newly lists,
 * when the change deletes the old file and adds or edits the new one: the
 * record of a moved test. A test with the same file name is preferred.
 */
function enforcingTestMoves(
  before: readonly string[],
  after: readonly string[],
  paths: ChangePaths
): Map<string, string> {
  const moves = new Map<string, string>();
  const kept = new Set(after);
  const listed = new Set(before);
  const added = after.filter((path) => !listed.has(path) && paths.changed.has(path));
  for (const from of before.filter((path) => !kept.has(path) && paths.deleted.has(path))) {
    const unpaired = added.filter((path) => ![...moves.values()].includes(path));
    const to = unpaired.find((path) => baseName(path) === baseName(from)) ?? unpaired[0];
    if (to !== undefined) {
      moves.set(from, to);
    }
  }
  return moves;
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

class Report {
  private readonly edits: DecisionEdit[] = [];
  private readonly notes = new Set<string>();

  constructor(
    private readonly repoRoot: string,
    private readonly head: Model
  ) {}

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
    /** Head names of the declaration, to cite the change entries that edited it. */
    headNames?: readonly string[];
  }): void {
    const declaration = `${input.kind} ${displaySymbol(input.name)}`;
    const filePath = input.head?.filePath ?? input.base?.filePath;
    const headNames = new Set(input.headNames ?? [input.name]);
    const entries = this.head.changeEntries.filter(
      (entry) => entry.kind === input.kind && headNames.has(entry.name)
    );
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
          ...(input.head ? [this.describe(input.head)] : []),
          ...entries.map((entry) => this.describe(entry.provenance))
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

/**
 * Follows each base component missing from the head, or left in the head
 * without any of its base functions and owned resources, to the one head
 * component that gained the most of them. A missing component with nothing to
 * follow is paired with a new component when it is the only one of each in its
 * module.
 */
function matchComponents(base: Model, head: Model): Map<string, string> {
  const pairs = new Map<string, string>();
  const headNames = authoredNames(head.components, head);
  const unmatched: string[] = [];
  for (const name of authoredNames(base.components, base)) {
    const items = componentItems(base.components.get(name));
    const kept = head.components.get(name);
    if (kept !== undefined && (items.size === 0 || overlap(items, componentItems(kept)) > 0)) {
      continue;
    }
    const gained = (candidate: string) => {
      const before = componentItems(base.components.get(candidate));
      return overlap(
        items,
        new Set(
          [...componentItems(head.components.get(candidate))].filter((item) => !before.has(item))
        )
      );
    };
    const best = uniqueBest(
      headNames.filter((candidate) => candidate !== name),
      gained
    );
    if (best !== undefined) {
      pairs.set(name, best);
    } else if (kept === undefined) {
      unmatched.push(name);
    }
  }
  const taken = new Set(pairs.values());
  const added = headNames.filter((name) => !base.components.has(name) && !taken.has(name));
  for (const [from, to] of pairWithinModule(unmatched, added)) {
    pairs.set(from, to);
  }
  return pairs;
}

/** A component's function names and owned resources' local names. */
function componentItems(component: ComponentInfo | undefined): Set<string> {
  if (component === undefined) {
    return new Set();
  }
  return new Set([
    ...component.functions.keys(),
    ...[...component.owns.keys()].map((resource) => `owns ${displaySymbol(resource)}`)
  ]);
}

/**
 * Follows each base resource to the head resource that now holds its storage,
 * or that its base owner owns instead of it. A resource that keeps its name
 * moves only when its storage moved, or when it lost every owner and a new
 * resource with its local name took its place. A missing resource with nothing
 * to follow is paired with a new resource when it is the only one of each in
 * its module.
 */
function matchResources(
  base: Model,
  head: Model,
  components: ReadonlyMap<string, string>
): Map<string, string> {
  const pairs = new Map<string, string>();
  const unmatched: string[] = [];
  for (const name of authoredNames(base.resources, base)) {
    const moved = movedResource(name, base, head, components);
    if (moved !== undefined) {
      pairs.set(name, moved);
    } else if (!head.resources.has(name)) {
      unmatched.push(name);
    }
  }
  const taken = new Set(pairs.values());
  const added = authoredNames(head.resources, head).filter(
    (name) => !base.resources.has(name) && !taken.has(name)
  );
  for (const [from, to] of pairWithinModule(unmatched, added)) {
    pairs.set(from, to);
  }
  return pairs;
}

function movedResource(
  name: string,
  base: Model,
  head: Model,
  components: ReadonlyMap<string, string>
): string | undefined {
  const storage = storageKeys(base.resources.get(name));
  if (storage.size > 0) {
    const holders = authoredNames(head.resources, head).filter(
      (candidate) => overlap(storage, storageKeys(head.resources.get(candidate))) > 0
    );
    if (holders.includes(name)) {
      return undefined;
    }
    const [holder] = holders;
    if (holders.length === 1 && holder !== undefined) {
      return holder;
    }
  }
  const stillExists = head.resources.has(name);
  const ownedInHead = [...head.components.values()].some((component) => component.owns.has(name));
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
      const replaces =
        !stillExists || (!ownedInHead && displaySymbol(owned) === displaySymbol(name));
      if (isNew && replaces) {
        candidates.add(owned);
      }
    }
  }
  const [only] = candidates;
  return candidates.size === 1 ? only : undefined;
}

/** A resource's storage and fingerprints, each as `provider(value)`. */
function storageKeys(resource: ResourceInfo | undefined): Set<string> {
  return new Set(
    [...(resource?.storage ?? []), ...(resource?.fingerprints.values() ?? [])].map(
      (fingerprint) => `${fingerprint.provider}(${fingerprint.value})`
    )
  );
}

/** Pairs each trait missing from the head with a new trait of the same local name, or else the same forbids. */
function matchTraits(base: Model, head: Model): Map<string, string> {
  const forbids = (model: Model) => (name: string) =>
    JSON.stringify(
      [...traitTerms(model.traits.get(name), (target) => target).keys()].toSorted(
        compareCodepointStrings
      )
    );
  return followMoves(base.traits, head.traits, base, head, [
    LOCAL_NAME,
    [forbids(base), forbids(head)]
  ]);
}

/** How a base name and a head name are compared when following a move. */
type Signature = readonly [(baseName: string) => string, (headName: string) => string];

/** The same local name: the same declaration in another module. */
const LOCAL_NAME: Signature = [displaySymbol, displaySymbol];

/**
 * Pairs each authored base declaration missing from the head with a new head
 * declaration, trying each signature in turn on the names still unpaired.
 */
function followMoves(
  baseEntries: ReadonlyMap<string, unknown>,
  headEntries: ReadonlyMap<string, unknown>,
  base: Model,
  head: Model,
  signatures: readonly Signature[]
): Map<string, string> {
  const missing = authoredNames(baseEntries, base).filter((name) => !headEntries.has(name));
  const added = authoredNames(headEntries, head).filter((name) => !baseEntries.has(name));
  const pairs = new Map<string, string>();
  for (const [baseSignature, headSignature] of signatures) {
    const taken = new Set(pairs.values());
    for (const [from, to] of pairBySignature(
      missing.filter((name) => !pairs.has(name)),
      added.filter((name) => !taken.has(name)),
      baseSignature,
      headSignature
    )) {
      pairs.set(from, to);
    }
  }
  return pairs;
}

/** Notes each rename, and each head declaration that is neither in the base nor a rename. */
function noteRenamedAndAdded(
  kind: string,
  pairs: ReadonlyMap<string, string>,
  baseEntries: ReadonlyMap<string, unknown>,
  headNames: readonly string[],
  report: Report
): void {
  const renamedTo = new Set(pairs.values());
  for (const [from, to] of pairs) {
    report.note(`${kind} renamed: ${from} -> ${to}`);
  }
  for (const name of headNames) {
    if (!baseEntries.has(name) && !renamedTo.has(name)) {
      report.note(`${kind} added: ${displaySymbol(name)}`);
    }
  }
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

/** Pairs base and head names that are the only one of each in their module. */
function pairWithinModule(
  baseNames: readonly string[],
  headNames: readonly string[]
): Map<string, string> {
  const moduleOf = (name: string) => splitQualifiedName(name).moduleName ?? "";
  return pairBySignature(baseNames, headNames, moduleOf, moduleOf);
}

/** The candidate with the highest positive score, when no other candidate has it. */
function uniqueBest(
  candidates: readonly string[],
  score: (candidate: string) => number
): string | undefined {
  let best: string | undefined;
  let bestScore = 0;
  let tied = false;
  for (const candidate of candidates) {
    const value = score(candidate);
    if (value > bestScore) {
      best = candidate;
      bestScore = value;
      tied = false;
    } else if (value === bestScore && value > 0) {
      tied = true;
    }
  }
  return tied ? undefined : best;
}

function overlap(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  return [...left].filter((item) => right.has(item)).length;
}

function renamed(name: string, renames: Pick<Renames, "components" | "resources">): string {
  return renames.components.get(name) ?? renames.resources.get(name) ?? name;
}

function renamedTarget(target: ShapeTarget, renames: Renames): ShapeTarget {
  if (target.kind === "fn") {
    const [component, fn] = splitFunctionTarget(target.name);
    return component && fn ? { kind: "fn", name: `${renamed(component, renames)}.${fn}` } : target;
  }
  if (target.kind === "rule") {
    return { kind: "rule", name: renames.rules.get(target.name) ?? target.name };
  }
  return target.kind === "component" || target.kind === "resource"
    ? { kind: target.kind, name: renamed(target.name, renames) }
    : target;
}

/**
 * One clause of a rule. A path or hypercycle clause over several kinds becomes
 * one clause per kind, so a rule that only adds kinds is not reported as
 * narrowed.
 */
type Clause = {
  /** Compared across base and head: endpoints under head names, the rule's subjects as `$1`, `$2`. */
  key: string;
  /** As written, for the report. */
  text: string;
  /** For `forbid provides`: the target and the exception, compared on their own. */
  provides?: { target: string; except?: string };
  /** For a forbidden effect: whether it is final. */
  effect?: { term: string; final: boolean };
  /** For `forbid hypercycle`: true when no kind is named, so every kind is covered. */
  anyHypercycle?: boolean;
};

type RuleClauses = { name: string; info: RuleInfo; whens: Clause[]; forbids: Clause[] };

type ClauseNames = {
  /** The name a reference is compared under. */
  compare: (name: string) => string;
  /** The name a reference is shown under. */
  show: (name: string) => string;
  /** The name a `when` trait is compared under. */
  trait: (name: string) => string;
};

const AS_WRITTEN: ClauseNames = {
  compare: (name) => name,
  show: (name) => name,
  trait: (name) => name
};

function ruleClauses(rule: RuleInfo, names: ClauseNames): RuleClauses {
  const subjects = [
    ...new Set([
      ...rule.whenHas.map((when) => when.subject),
      ...(rule.finalForbidSubject === undefined ? [] : [rule.finalForbidSubject])
    ])
  ];
  const subject = (name: string) =>
    subjects.includes(name) ? `$${subjects.indexOf(name) + 1}` : name;
  const clause = (parts: (reference: (name: string) => string) => string) => ({
    key: parts(names.compare),
    text: parts(names.show)
  });
  const whens = rule.whenHas.map((when) => ({
    key: `when ${subject(when.subject)} has ${names.trait(when.trait)}`,
    text: `when ${when.subject} has ${when.trait}`
  }));
  const forbids: Clause[] = [
    ...rule.forbidEffects.map((forbid) => {
      const term = (reference: (name: string) => string, generic: (name: string) => string) =>
        `${forbid.effect}<${
          forbid.target === undefined
            ? ""
            : forbid.targetBinding === "concrete"
              ? reference(forbid.target)
              : forbid.targetBinding === "generic"
                ? generic(forbid.target)
                : forbid.target
        }>`;
      const key = term(names.compare, subject);
      return {
        key: `forbid ${forbid.final ? "final " : ""}${key}`,
        text: `forbid ${forbid.final ? "final " : ""}${term(names.show, (name) => name)}`,
        effect: { term: key, final: forbid.final }
      };
    }),
    ...rule.forbidProvides.map((forbid) => {
      const written = clause(
        (reference) =>
          `forbid provides ${reference(forbid.target)}${forbid.except === undefined ? "" : ` except ${reference(forbid.except)}`}`
      );
      return {
        ...written,
        provides: {
          target: names.compare(forbid.target),
          except: forbid.except === undefined ? undefined : names.compare(forbid.except)
        }
      };
    }),
    ...rule.forbidHypercycles.flatMap((forbid) =>
      forbid.kinds.length === 0
        ? [{ key: "forbid hypercycle", text: "forbid hypercycle", anyHypercycle: true }]
        : forbid.kinds.map((kind) => ({
            key: `forbid hypercycle over ${kind}`,
            text: `forbid hypercycle over ${kind}`
          }))
    ),
    ...rule.forbidPaths.flatMap((forbid) =>
      forbid.kinds.map((kind) =>
        clause(
          (reference) =>
            `forbid path ${reference(forbid.source)} -> ${reference(forbid.target)} over ${kind}`
        )
      )
    )
  ];
  const sorted = (clauses: Clause[]) =>
    clauses.toSorted((left, right) => compareCodepointStrings(left.text, right.text));
  return { name: rule.name, info: rule, whens: sorted(whens), forbids: sorted(forbids) };
}

/** Whether head clause `candidate` forbids at least what base clause `clause` forbids. */
function covers(candidate: Clause, clause: Clause): boolean {
  if (candidate.key === clause.key) {
    return true;
  }
  if (candidate.anyHypercycle) {
    return clause.key.startsWith("forbid hypercycle");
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

/** Whether `candidate` applies wherever `rule` does: it has no condition `rule` lacks. */
function appliesWherever(candidate: RuleClauses, rule: RuleClauses): boolean {
  return candidate.whens.every((when) => rule.whens.some((other) => other.key === when.key));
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

/**
 * Reports removed and narrowed rules. A base clause is kept when any head rule
 * with no extra condition forbids at least as much, so a rule moved to another
 * module, renamed, or split into several rules is listed as a note. Returns the
 * edited rules and the rules that continue under another name.
 */
function compareRules(
  base: Model,
  head: Model,
  renames: Pick<Renames, "components" | "resources" | "traits">,
  report: Report
): { edited: Map<string, string | undefined>; renames: Map<string, string> } {
  const baseRules = sortedRules(base).map((rule) =>
    ruleClauses(rule, {
      compare: (name) => renamed(name, renames),
      show: (name) => {
        const headName = renamed(name, renames);
        return headName === name ? name : `${name} (now ${headName})`;
      },
      trait: (name) => renames.traits.get(name) ?? name
    })
  );
  const headRules = sortedRules(head).map((rule) => ruleClauses(rule, AS_WRITTEN));
  const headByName = new Map(headRules.map((rule) => [rule.name, rule]));
  const baseNames = new Set(baseRules.map((rule) => rule.name));
  const newRules = headRules.filter((rule) => !baseNames.has(rule.name));
  const edited = new Map<string, string | undefined>();
  const ruleRenames = new Map<string, string>();
  const continued = new Set<string>();
  for (const rule of baseRules) {
    const keepers = (clause: Clause) =>
      headRules.filter(
        (candidate) =>
          appliesWherever(candidate, rule) &&
          candidate.forbids.some((other) => covers(other, clause))
      );
    const lost = rule.forbids.filter((clause) => keepers(clause).length === 0);
    const successor =
      (headByName.has(rule.name) ? rule.name : undefined) ??
      // The same local name in another module, which a rule with no forbids needs.
      uniqueBest(
        newRules
          .filter((candidate) => displaySymbol(candidate.name) === displaySymbol(rule.name))
          .map((candidate) => candidate.name),
        () => 1
      ) ??
      uniqueBest(
        newRules.map((candidate) => candidate.name),
        (candidate) =>
          rule.forbids.filter((clause) => keepers(clause).some((each) => each.name === candidate))
            .length
      );
    const successorRule = successor === undefined ? undefined : headByName.get(successor);
    const decisions = decisionsForTarget({ kind: "rule", name: rule.name }, base);
    if (successorRule === undefined) {
      if (lost.length === 0 && rule.forbids.length > 0) {
        const kept = rule.forbids.flatMap((clause) => keepers(clause).map((each) => each.name));
        report.note(`rule merged: ${rule.name} -> ${formatNames(kept)}`);
        continue;
      }
      report.edit({
        kind: "rule",
        name: rule.name,
        verb: "removes",
        details: [`  base: ${formatClauses(rule)}`],
        decisions,
        base: rule.info.provenance
      });
      edited.set(rule.name, undefined);
      continue;
    }
    continued.add(successorRule.name);
    if (successorRule.name !== rule.name) {
      ruleRenames.set(rule.name, successorRule.name);
    }
    if (lost.length > 0) {
      report.edit({
        kind: "rule",
        name: rule.name,
        verb: "narrows",
        suffix: renamedSuffix(rule.name, successorRule.name),
        details: [`  base: ${formatClauses(rule)}`, `  head: ${formatClauses(successorRule)}`],
        decisions,
        base: rule.info.provenance,
        head: successorRule.info.provenance,
        headNames: [rule.name, successorRule.name]
      });
      edited.set(rule.name, successorRule.name);
      continue;
    }
    const others = rule.forbids
      .filter((clause) => !successorRule.forbids.some((other) => covers(other, clause)))
      .flatMap((clause) => keepers(clause).map((each) => each.name));
    if (others.length > 0) {
      report.note(`rule split: ${rule.name} -> ${formatNames([successorRule.name, ...others])}`);
    } else if (successorRule.name !== rule.name) {
      report.note(`rule renamed: ${rule.name} -> ${successorRule.name}`);
    } else if (formatClauses(asKeys(rule)) !== formatClauses(asKeys(successorRule))) {
      report.note(`rule widened: ${displaySymbol(rule.name)}`);
    }
  }
  for (const rule of newRules) {
    if (!continued.has(rule.name)) {
      report.note(`rule added: ${displaySymbol(rule.name)}`);
    }
  }
  return { edited, renames: ruleRenames };
}

/** ` (renamed Name)` after a declaration that continues under another name, or nothing. */
function renamedSuffix(name: string, headName: string): string {
  if (headName === name) {
    return "";
  }
  // Only the module changed, so the qualified name is the one that says where it went.
  return ` (renamed ${displaySymbol(headName) === displaySymbol(name) ? headName : displaySymbol(headName)})`;
}

/** The clauses shown by their compared form, so two rules can be compared as text. */
function asKeys(rule: RuleClauses): RuleClauses {
  const asKey = (clause: Clause) => ({ ...clause, text: clause.key });
  return { ...rule, whens: rule.whens.map(asKey), forbids: rule.forbids.map(asKey) };
}

/** Rules sorted by name. Lowering drops any rule a generated AST module declares. */
function sortedRules(model: Model): RuleInfo[] {
  return model.rules.toSorted((left, right) => compareCodepointStrings(left.name, right.name));
}

function formatNames(names: readonly string[]): string {
  return [...new Set(names)].toSorted(compareCodepointStrings).join(", ");
}

const SELF = "\u0000self";

/**
 * Reports each trait that forbids less than at the base. A removed trait is a
 * note: each resource that carried it is reported on its own.
 */
function compareTraits(
  base: Model,
  head: Model,
  renames: Renames,
  report: Report
): Map<string, string> {
  const edited = new Map<string, string>();
  for (const [name, baseTrait] of authoredEntries(base.traits, base)) {
    const headName = renames.traits.get(name) ?? name;
    const headTrait = head.traits.get(headName);
    if (headTrait === undefined) {
      report.note(`trait removed: ${displaySymbol(name)}`);
      continue;
    }
    const baseTerms = traitTerms(baseTrait, (target) => renamed(target, renames));
    const headTerms = traitTerms(headTrait, (target) => target);
    const lost = [...baseTerms].filter(
      ([term, final]) => !(headTerms.get(term) === true || (headTerms.has(term) && !final))
    );
    if (lost.length === 0) {
      continue;
    }
    report.edit({
      kind: "trait",
      name,
      verb: "narrows",
      suffix: renamedSuffix(name, headName),
      details: [`  base: ${formatTraitTerms(baseTerms)}`, `  head: ${formatTraitTerms(headTerms)}`],
      base: baseTrait.provenance,
      head: headTrait.provenance,
      headNames: [name, headName]
    });
    edited.set(name, headName);
  }
  return edited;
}

/** A trait's forbids as `Effect<target>`, with its type parameter as SELF, mapped to whether each is final. */
function traitTerms(
  trait: TraitInfo | undefined,
  endpoint: (name: string) => string
): Map<string, boolean> {
  const terms = new Map<string, boolean>();
  for (const forbid of trait?.finalForbids ?? []) {
    const term = `${forbid.effect}<${forbidTarget(forbid, endpoint)}>`;
    terms.set(term, forbid.final || terms.get(term) === true);
  }
  return terms;
}

function forbidTarget(forbid: FinalForbidPattern, endpoint: (name: string) => string): string {
  if (forbid.target === undefined) {
    return "";
  }
  if (forbid.targetBinding === "generic") {
    return SELF;
  }
  return forbid.targetBinding === "concrete" ? endpoint(forbid.target) : forbid.target;
}

function formatTraitTerms(terms: ReadonlyMap<string, boolean>): string {
  if (terms.size === 0) {
    return "no forbids";
  }
  return [...terms]
    .map(([term, final]) => `forbid ${final ? "final " : ""}${term.replace(SELF, "T")}`)
    .toSorted(compareCodepointStrings)
    .join("; ");
}

/**
 * Reports each final forbid a base resource loses. A forbid that comes back
 * when the edited rules and traits are put back is left to their reports. A
 * resource that moved but whose old name still exists must keep its forbids
 * under both names.
 */
function compareFinalForbids(
  base: Model,
  head: Model,
  renames: Renames,
  edited: Edited,
  report: Report
): void {
  const restored = restoreEdited(base, head, renames, edited);
  for (const [name, baseResource] of authoredEntries(base.resources, base)) {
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
          `  base: resource ${name} : ${[...baseResource.traits.keys()].map(displaySymbol).join(", ")}`,
          ...(lost.length === 0 ? [] : [`  final forbids lost: ${formatForbids(lost, name)}`])
        ],
        decisions,
        base: baseResource.provenance
      });
      continue;
    }
    const keptName = head.resources.get(name);
    const successors = [headResource, ...(headName !== name && keptName ? [keptName] : [])];
    const losses = successors.map((successor) => {
      const forbids = forbidTerms(successor, head, (target) => target);
      const restoredForbids = forbidTerms(successor, restored, (target) => target);
      return {
        successor,
        forbids,
        lost: [...baseForbids.keys()].filter(
          (term) => !forbids.has(term) && !restoredForbids.has(term)
        )
      };
    });
    const lost = [...new Set(losses.flatMap((loss) => loss.lost))].toSorted(
      compareCodepointStrings
    );
    if (lost.length === 0) {
      continue;
    }
    // With two successors, each head line names the resource it describes.
    const headLine = ({ successor, forbids }: (typeof losses)[number]) =>
      `  head${successors.length > 1 ? ` ${successor.name}` : ""}: ${forbids.size === 0 ? "no final forbids" : formatForbidSources(forbids, successor.name)}`;
    report.edit({
      kind: "resource",
      name,
      verb: `drops final forbids ${formatForbids(lost, name)} from`,
      suffix: renamedSuffix(name, headName),
      details: [`  base: ${formatForbidSources(baseForbids, name)}`, ...losses.map(headLine)],
      decisions,
      base: baseResource.provenance,
      head: (losses.find((loss) => loss.lost.length > 0) ?? losses[0])?.successor.provenance,
      headNames: [name, headName]
    });
  }
}

/**
 * Reports each resource new in the head that declares the storage of a base
 * resource a rule names or a final forbid protects. Rules and final forbids
 * name resources, not tables or routes, so a second resource on the same
 * storage is a different vertex they do not see: code that reads the drafts
 * table through it escapes the rule. Two resources on one table can be honest,
 * such as drafts and published stories told apart by a status column, so the
 * edit is reported for the owner to accept, not rejected.
 */
function compareSharedStorage(base: Model, head: Model, renames: Renames, report: Report): void {
  const renamedTo = new Set(renames.resources.values());
  const added = authoredEntries(head.resources, head).filter(
    ([name]) => !base.resources.has(name) && !renamedTo.has(name)
  );
  if (added.length === 0) {
    return;
  }
  const ruleNames = rulesNamingResources(base);
  for (const [name, baseResource] of authoredEntries(base.resources, base)) {
    const storage = new Map(baseResource.storage.map((each) => [storageText(each), each]));
    const rules = ruleNames.get(name) ?? [];
    const forbids = forbidTerms(baseResource, base, (target) => target);
    if (storage.size === 0 || (rules.length === 0 && forbids.size === 0)) {
      continue;
    }
    const protectedBy = [
      ...rules.map((rule) => `rule ${displaySymbol(rule)}`),
      ...(forbids.size === 0 ? [] : [formatForbidSources(forbids, name)])
    ];
    for (const [addedName, addedResource] of added) {
      const shared = addedResource.storage
        .map(storageText)
        .filter((text) => storage.has(text))
        .toSorted(compareCodepointStrings);
      if (shared.length === 0) {
        continue;
      }
      report.edit({
        kind: "resource",
        name,
        verb: `adds resource ${displaySymbol(addedName)} on the storage of protected`,
        details: [
          `  shared storage: ${shared.join(", ")}`,
          `  protected by: ${protectedBy.join("; ")}`
        ],
        decisions: [
          ...decisionsForTarget({ kind: "resource", name }, base),
          ...rules.flatMap((rule) => decisionsForTarget({ kind: "rule", name: rule }, base))
        ],
        base: baseResource.provenance,
        head: addedResource.provenance,
        headNames: [addedName]
      });
    }
  }
}

/** For each resource, the base rules that name it in a forbid clause, sorted. */
function rulesNamingResources(model: Model): Map<string, string[]> {
  const named = new Map<string, Set<string>>();
  const add = (resource: string | undefined, rule: string): void => {
    if (resource !== undefined && model.resources.has(resource)) {
      named.set(resource, (named.get(resource) ?? new Set()).add(rule));
    }
  };
  for (const rule of model.rules) {
    rule.forbidProvides.forEach((forbid) => add(forbid.target, rule.name));
    rule.forbidPaths.forEach((forbid) => {
      add(forbid.source, rule.name);
      add(forbid.target, rule.name);
    });
    rule.forbidEffects.forEach((forbid) =>
      add(forbid.targetBinding === "concrete" ? forbid.target : undefined, rule.name)
    );
  }
  return new Map(
    [...named].map(([resource, rules]) => [resource, [...rules].toSorted(compareCodepointStrings)])
  );
}

function storageText(storage: FingerprintInfo): string {
  return `${storage.provider}(${JSON.stringify(storage.value)})`;
}

/** The head model with each edited rule and trait put back to its base version, under head names. */
function restoreEdited(base: Model, head: Model, renames: Renames, edited: Edited): Model {
  const replaced = new Set([...edited.rules.values()].filter((name) => name !== undefined));
  const restoredRules = base.rules
    .filter((rule) => edited.rules.has(rule.name))
    .map((rule) => ({
      ...rule,
      whenHas: rule.whenHas.map((when) => ({
        ...when,
        trait: renames.traits.get(when.trait) ?? when.trait
      })),
      forbidEffects: rule.forbidEffects.map((forbid) => concreteRenamed(forbid, renames))
    }));
  const traits = new Map(head.traits);
  for (const [name, headName] of edited.traits) {
    const trait = base.traits.get(name);
    if (trait !== undefined) {
      traits.set(headName, {
        ...trait,
        name: headName,
        finalForbids: trait.finalForbids.map((forbid) => concreteRenamed(forbid, renames))
      });
    }
  }
  return {
    ...head,
    rules: [...head.rules.filter((rule) => !replaced.has(rule.name)), ...restoredRules],
    traits
  };
}

function concreteRenamed(forbid: FinalForbidPattern, renames: Renames): FinalForbidPattern {
  return forbid.targetBinding === "concrete" && forbid.target !== undefined
    ? { ...forbid, target: renamed(forbid.target, renames) }
    : forbid;
}

type ForbidSource = { label: string };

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
    terms.set(`${forbid.effect}<${target}>`, {
      label:
        forbid.rule === undefined
          ? `trait ${displaySymbol(forbid.trait)}`
          : `rule ${displaySymbol(forbid.rule)}`
    });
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

function compareContexts<Info extends RationaleInfo | MemoryInfo>(
  kind: "rationale" | "memory",
  baseContexts: ReadonlyMap<string, Info>,
  headContexts: ReadonlyMap<string, Info>,
  base: Model,
  head: Model,
  renames: Renames,
  report: Report,
  paths: ChangePaths
): void {
  const content =
    (map: ReadonlyMap<string, Info>, follow: Renames | undefined) => (name: string) => {
      const info = map.get(name);
      const target = info === undefined ? undefined : (info.appliesTo ?? info.target);
      return JSON.stringify([
        info?.contextType,
        info?.summary,
        info === undefined ? undefined : whyOf(info),
        info?.owner,
        target === undefined
          ? undefined
          : formatQualifiedTarget(follow === undefined ? target : renamedTarget(target, follow))
      ]);
    };
  const moved = followMoves(baseContexts, headContexts, base, head, [
    LOCAL_NAME,
    [content(baseContexts, renames), content(headContexts, undefined)]
  ]);
  for (const [name, baseInfo] of authoredEntries(baseContexts, base)) {
    const headName = headContexts.has(name) ? name : moved.get(name);
    const headInfo = headName === undefined ? undefined : headContexts.get(headName);
    const where = {
      kind,
      name,
      base: baseInfo.provenance,
      head: headInfo?.provenance,
      headNames: [name, ...(headName === undefined ? [] : [headName])]
    };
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

    // `applies_to` defaults to the header's target, so only the effective
    // target and the header are compared, not whether the line is written.
    const baseTargets = [baseInfo.target, baseInfo.appliesTo ?? baseInfo.target].map((target) =>
      formatQualifiedTarget(renamedTarget(target, renames))
    );
    const headTargets = [headInfo.target, headInfo.appliesTo ?? headInfo.target].map(
      formatQualifiedTarget
    );
    if (baseTargets.join() !== headTargets.join()) {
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
    // Titles after `#` are not checked, so only the test file counts. A test
    // the change moves is compared under its new path; the move is a note.
    const baseTests = baseInfo.enforcedBy.map((ref) => repoPath(ref.path, paths.repoRoot));
    const headTests = headInfo.enforcedBy.map((ref) => repoPath(ref.path, paths.repoRoot));
    const moves = enforcingTestMoves(baseTests, headTests, paths);
    for (const [from, to] of moves) {
      report.note(`${kind} ${displaySymbol(name)}: enforcing test moved: ${from} -> ${to}`);
    }
    list(
      "enforcing tests",
      baseTests.map((path) => moves.get(path) ?? path),
      headTests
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
  noteRenamedAndAdded(kind, moved, baseContexts, authoredNames(headContexts, head), report);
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

/** A target with its module-qualified name, so targets in different modules stay distinct. */
function formatQualifiedTarget(target: ShapeTarget): string {
  return `${target.kind} ${target.name}`;
}

/** A rationale or memory's target and `applies_to`, as written. */
function formatContextTarget(info: { target: ShapeTarget; appliesTo?: ShapeTarget }): string {
  const target = formatQualifiedTarget(info.target);
  if (info.appliesTo === undefined) {
    return target;
  }
  const appliesTo = formatQualifiedTarget(info.appliesTo);
  return appliesTo === target ? `applies_to ${appliesTo}` : `${target}, applies_to ${appliesTo}`;
}

function formatList(items: readonly string[]): string {
  return items.length === 0 ? "(none)" : [...new Set(items)].join(", ");
}

function quote(text: string | undefined): string {
  return text === undefined ? "(none)" : JSON.stringify(text);
}

/**
 * Reports each implementation with an `on_change` requirement that was removed
 * or lost it. An implementation missing from the head continues as the only
 * new implementation with the same paths, component and requirement; or else
 * the same local name; or else the same component and requirement. Narrowed
 * paths are left to the rule loosening check.
 */
function compareImplementations(base: Model, head: Model, renames: Renames, report: Report): void {
  const byName = (model: Model) =>
    new Map(
      model.implementations
        .filter((implementation) => isAuthored(implementation.name, model))
        .map((implementation) => [implementation.name, implementation] as const)
    );
  const baseImplementations = byName(base);
  const headImplementations = byName(head);
  const signature =
    (implementations: ReadonlyMap<string, ImplementationInfo>, withPaths: boolean) =>
    (name: string) => {
      const implementation = implementations.get(name);
      const conformsTo =
        implementation?.conformsTo === undefined
          ? ""
          : implementations === baseImplementations
            ? renamed(implementation.conformsTo, renames)
            : implementation.conformsTo;
      return JSON.stringify([
        withPaths
          ? (implementation?.paths.map((path) => path.glob) ?? []).toSorted(compareCodepointStrings)
          : [],
        conformsTo,
        implementation?.onChangeRequirement ?? ""
      ]);
    };
  const pairs = followMoves(baseImplementations, headImplementations, base, head, [
    [signature(baseImplementations, true), signature(headImplementations, true)],
    LOCAL_NAME,
    [signature(baseImplementations, false), signature(headImplementations, false)]
  ]);
  noteRenamedAndAdded(
    "implementation",
    pairs,
    baseImplementations,
    [...headImplementations.keys()],
    report
  );
  for (const [name, baseImplementation] of baseImplementations) {
    const headName = headImplementations.has(name) ? name : pairs.get(name);
    const headImplementation =
      headName === undefined ? undefined : headImplementations.get(headName);
    const requirement = baseImplementation.onChangeRequirement;
    if (requirement === undefined) {
      continue;
    }
    const details = [
      `  base: paths ${formatList(baseImplementation.paths.map((path) => path.glob))}; on_change require ${requirement}`
    ];
    if (headImplementation === undefined) {
      report.edit({
        kind: "implementation",
        name,
        verb: "removes",
        details,
        base: baseImplementation.provenance
      });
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
        head: headImplementation.provenance,
        headNames: [name, headImplementation.name]
      });
    }
  }
}

function compareBindings(base: Model, head: Model, report: Report): void {
  const moved = followMoves(base.bindings, head.bindings, base, head, [LOCAL_NAME]);
  for (const [name, binding] of authoredEntries(base.bindings, base)) {
    if (head.bindings.has(name) || moved.has(name)) {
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
  noteRenamedAndAdded("binding", moved, base.bindings, authoredNames(head.bindings, head), report);
}

function noteAddedGrants(base: Model, head: Model, renames: Renames, report: Report): void {
  const headToBase = new Map([...renames.components].map(([from, to]) => [to, from]));
  for (const [name, component] of authoredEntries(head.components, head)) {
    const baseComponent = base.components.get(headToBase.get(name) ?? name);
    const baseGrants = new Set(
      [...(baseComponent?.grants.keys() ?? [])].map((grant) => {
        const parsed = parseGrant(grant);
        return parsed ? `${parsed.effect}<${renamed(parsed.target, renames)}>` : grant;
      })
    );
    for (const grant of component.grants.keys()) {
      if (!baseGrants.has(grant)) {
        const parsed = parseGrant(grant);
        report.note(
          `grant added: ${displaySymbol(name)} ${parsed ? formatTerm(parsed.effect, parsed.target) : grant}`
        );
      }
    }
  }
}

/** A grant key `Effect<target>` split into its parts. */
function parseGrant(grant: string): { effect: string; target: string } | undefined {
  const parsed = /^([^<]*)<(.*)>$/.exec(grant);
  return parsed ? { effect: parsed[1] ?? "", target: parsed[2] ?? "" } : undefined;
}

/**
 * Lists each reevaluation the change adds, and each base reevaluation it
 * rewrites with the fields that changed. A reevaluation whose evidence names
 * an enforcing test the change also edits gets a second note: a review that
 * cites a test rewritten in the change it approves is worth a closer look, but
 * an honest reversal does the same, so it is only a note.
 */
function noteAddedReevaluations(
  base: Model,
  head: Model,
  report: Report,
  paths: ChangePaths
): void {
  const baseKeys = new Set([...base.reevaluations.values()].map(reevaluationKey));
  const enforcingTests = new Set(
    [...allContexts(base), ...allContexts(head)].flatMap(({ info }) =>
      info.enforcedBy.map((ref) => repoPath(ref.path, paths.repoRoot))
    )
  );
  for (const [name, reevaluation] of authoredEntries(head.reevaluations, head)) {
    if (baseKeys.has(reevaluationKey(reevaluation))) {
      continue;
    }
    const before = base.reevaluations.get(name);
    report.note(formatReevaluation(reevaluation, before));
    for (const ref of reevaluation.evidence) {
      const path = repoPath(ref.path, paths.repoRoot);
      if (paths.changed.has(path) && enforcingTests.has(path)) {
        report.note(
          `reevaluation ${displaySymbol(reevaluation.name)} cites ${path}, an enforcing test this change also edits`
        );
      }
    }
  }
}

function formatReevaluation(reevaluation: ReevaluationInfo, before?: ReevaluationInfo): string {
  const satisfies =
    reevaluation.satisfiesKind && reevaluation.satisfiesName
      ? ` satisfies ${reevaluation.satisfiesKind} ${displaySymbol(reevaluation.satisfiesName)}`
      : "";
  const outcome = reevaluation.outcome ? `, outcome ${reevaluation.outcome}` : "";
  const text = `${displaySymbol(reevaluation.name)}${satisfies}${outcome}: ${quote(reevaluation.summary)}`;
  return before === undefined
    ? `reevaluation added: ${text}`
    : `reevaluation rewritten: ${text} (changed: ${reevaluationFieldsChanged(before, reevaluation).join(", ")})`;
}

/** The fields of a reevaluation that differ between the base and the head, in declaration order. */
function reevaluationFieldsChanged(before: ReevaluationInfo, after: ReevaluationInfo): string[] {
  const fields: [string, (reevaluation: ReevaluationInfo) => unknown][] = [
    ["satisfies", (r) => [r.satisfiesKind, r.satisfiesName]],
    ["outcome", (r) => r.outcome],
    ["summary", (r) => r.summary],
    ["reviewer", (r) => r.reviewer],
    ["approver", (r) => r.approver],
    ["decided_on", (r) => r.decidedOn],
    ["evidence", (r) => r.evidence.map((ref) => `${ref.language}:${ref.path}`)]
  ];
  return fields.flatMap(([field, read]) =>
    JSON.stringify(read(before)) === JSON.stringify(read(after)) ? [] : [field]
  );
}

/** The entries an authored module declares, sorted by name. */
function authoredEntries<T>(entries: ReadonlyMap<string, T>, model: Model): [string, T][] {
  return [...entries]
    .filter(([name]) => isAuthored(name, model))
    .toSorted(([left], [right]) => compareCodepointStrings(left, right));
}

function authoredNames(entries: ReadonlyMap<string, unknown>, model: Model): string[] {
  return authoredEntries(entries, model).map(([name]) => name);
}

function isAuthored(name: string, model: Model): boolean {
  const { moduleName } = splitQualifiedName(name);
  return moduleName === undefined || model.modules.get(moduleName)?.generatedAst !== true;
}
