// Rule loosening: finds edits to the model's rule layer that let the checked
// model pass. The rule layer is what a team decides is allowed: traits, rules,
// design memory, rationale, implementations, bindings, roles, policies, the
// trait lists on resources, components, and functions, and the storage that
// ties a resource to the code (--check-source-effects matches deletes by it).
// Everything else
// (components, grants, functions, effects, relations, changes, reevaluations,
// attestations) describes the code, and stays as the change wrote it. Each rule
// edit is reverted to its base version on its own and the model is checked
// again; an error that appears only after the revert is one the edit silenced.
// Relations of a custom kind, which no path, provider, or cycle rule follows,
// are also read as the prelude kind they stand for (checkCustomKindRelations).
import {
  isBindingDecl,
  isComponentDecl,
  isFunctionSummary,
  isImplementationDecl,
  isMemoryDecl,
  isOwnsDecl,
  isPolicyDecl,
  isRationaleDecl,
  isResourceDecl,
  isRoleDecl,
  isRuleDecl,
  isStorageDecl,
  isTraitDecl,
  type BindingDecl,
  type ComponentDecl,
  type Declaration,
  type FunctionSummary,
  type ImplementationDecl,
  type MemoryDecl,
  type PolicyDecl,
  type RationaleDecl,
  type ResourceDecl,
  type RoleDecl,
  type RuleDecl,
  type StorageDecl,
  type TraitDecl,
  type TypeRef
} from "../language/generated/ast.ts";
import type {
  CheckModuleInput,
  HyperedgeInfo,
  HyperedgeMember,
  Model,
  SemanticDiagnostic
} from "./model.ts";
import { PRELUDE_RELATION_KINDS } from "../prelude.ts";
import { compareCodepointStrings, unquoteShapeString } from "../shape-strings.ts";
import { compareShapeDiagnostics } from "./diagnostics.ts";
import { displaySymbol, splitQualifiedName } from "./display.ts";
import { normalizeRepoPath } from "./globs.ts";
import { describeProvenance } from "./provenance.ts";
import { checkForbiddenPaths, checkHypercycles, checkProvidesRules } from "./rules/relations.ts";

type RuleDeclaration =
  | BindingDecl
  | ImplementationDecl
  | MemoryDecl
  | PolicyDecl
  | RationaleDecl
  | RoleDecl
  | RuleDecl
  | TraitDecl;

const RULE_DECLARATION_KINDS: Record<RuleDeclaration["$type"], string> = {
  BindingDecl: "binding",
  ImplementationDecl: "implementation",
  MemoryDecl: "memory",
  PolicyDecl: "policy",
  RationaleDecl: "rationale",
  RoleDecl: "role",
  RuleDecl: "rule",
  TraitDecl: "trait"
};

/**
 * Diagnostics that mean a rule rejected the model. A revert can also produce
 * name-resolution or validation errors, for example when a restored rule names a
 * component the change renamed; those describe the comparison, not a violation,
 * so they are not reported as silenced. Stale design memory is left out because
 * moving `review_by` forward after a review is how it is meant to be cleared.
 * A function outside its implementation counts only when another component's
 * implementation holds its file (see isViolation).
 */
const VIOLATION_KINDS: ReadonlySet<SemanticDiagnostic["kind"]> = new Set([
  "final_forbidden_effect",
  "forbidden_effect_in_source",
  "function_outside_implementation",
  "forbidden_hypercycle",
  "forbidden_path",
  "forbidden_provides",
  "guarded_shape_changed",
  "guarded_source_changed",
  "missing_bound_docs_change",
  "missing_grant",
  "missing_required_context",
  "missing_required_description",
  "missing_shape_update",
  "unsafe_effects"
]);

type Entry = { input: CheckModuleInput; declarations: Declaration[] };

type RuleEdit = {
  /** Completes "This change ...". */
  description: string;
  filePath?: string;
  causedBy: string[];
  revert: (entries: Entry[]) => void;
};

export type RuleLooseningInput = {
  head: readonly CheckModuleInput[];
  base: readonly CheckModuleInput[];
  /** The diagnostics of the head model, checked with the options `check` uses. */
  headDiagnostics: readonly SemanticDiagnostic[];
  check: (inputs: CheckModuleInput[]) => SemanticDiagnostic[];
  repoRoot: string;
  /**
   * Every file in the repository. When given, a coverage or binding error about
   * a changed file that no longer exists is not counted: narrowing governed
   * paths away from deleted files is how a move is recorded.
   */
  repositoryFiles?: readonly string[];
};

/**
 * Reports each rule-layer edit in `head`, relative to `base`, whose revert makes
 * `check` report a rule violation that `headDiagnostics` does not contain.
 * Added declarations are not reverted, although some can loosen the model and
 * this check does not see it: an added change entry, or an added trait that
 * takes the name of a prelude shape trait such as RefactorSensitive and so
 * drops its obligation. Lowering protects only the prelude final forbids: a
 * trait that drops one fails with weakened_prelude_trait, and a change entry
 * on a prelude trait fails with invalid_change.
 */
export function checkRuleLoosening(input: RuleLooseningInput): SemanticDiagnostic[] {
  const { head, base, headDiagnostics, check, repoRoot } = input;
  const edits = findRuleEdits(head, base, repoRoot);
  if (edits.length === 0) {
    return [];
  }

  const present = input.repositoryFiles === undefined ? undefined : new Set(input.repositoryFiles);
  const counts = (diagnostic: SemanticDiagnostic): boolean =>
    isViolation(diagnostic) && (present === undefined || !aboutDeletedFile(diagnostic, present));
  const before = new Set(headDiagnostics.filter(isViolation).map(diagnosticKey));
  const silencedBy = (reverted: RuleEdit[]): SemanticDiagnostic[] => {
    const found = new Map<string, SemanticDiagnostic>();
    for (const diagnostic of check(compose(head, reverted))) {
      const key = diagnosticKey(diagnostic);
      if (counts(diagnostic) && !before.has(key)) {
        found.set(key, diagnostic);
      }
    }
    return [...found.values()].toSorted(compareShapeDiagnostics);
  };

  const diagnostics: SemanticDiagnostic[] = [];
  const attributed = new Set<string>();
  for (const edit of edits) {
    const silenced = silencedBy([edit]);
    if (silenced.length === 0) {
      continue;
    }
    silenced.forEach((diagnostic) => attributed.add(diagnosticKey(diagnostic)));
    diagnostics.push(looseningDiagnostic(edit.description, silenced, edit.filePath, edit.causedBy));
  }

  // Errors that only return when several edits are reverted together, such as a
  // rule and the trait it applies to both removed.
  if (edits.length > 1) {
    const joint = silencedBy(edits).filter(
      (diagnostic) => !attributed.has(diagnosticKey(diagnostic))
    );
    if (joint.length > 0) {
      diagnostics.push(
        looseningDiagnostic(
          `makes these rule changes together: ${edits.map((edit) => edit.description).join("; ")}`,
          joint,
          edits[0]?.filePath,
          edits.flatMap((edit) => edit.causedBy)
        )
      );
    }
  }
  return diagnostics;
}

/** Errors a relation of a prelude kind can raise, and so a custom kind can hide. */
const RELATION_VIOLATION_KINDS: ReadonlySet<SemanticDiagnostic["kind"]> = new Set([
  "forbidden_hypercycle",
  "forbidden_path",
  "forbidden_provides"
]);

export type CustomKindReport = {
  /** A rule loosening for each prelude-kind relation the change gave a custom kind. */
  diagnostics: SemanticDiagnostic[];
  /** A decision change note for each new custom-kind relation that would break a rule. */
  notes: string[];
};

type KindReading = {
  /** The head relation, with its resolved name. */
  edge: HyperedgeInfo;
  /** The prelude-kind edges the relation is read as. */
  read: HyperedgeInfo[];
  /** How the relation is read, as "read as provides". */
  reading: string;
  /**
   * For a relation that stood for a dependency in the base: completes "This
   * change ...". Absent for a relation the change adds or points elsewhere.
   */
  replaces?: string;
};

/**
 * Reads each authored relation that the change gives a custom kind as the
 * prelude kind it stands for, and finds the path, provider, and cycle rules it
 * breaks when read so. A custom kind has no traversal, so `invokes` in place of
 * `calls` would otherwise keep a relation out of every graph rule.
 *
 * The relations come from the lowered models, so change blocks are applied and
 * a relation reads the same however its connects list is written.
 *
 * - A relation whose base kind was a prelude kind, or a new relation with the
 *   endpoints of a prelude-kind relation the change removed, is read with that
 *   kind. The base recorded a dependency there, so a rule it now breaks is
 *   reported as a rule loosening.
 * - A relation the change adds, or whose endpoints it changes, is read pair by
 *   pair in the order written: `calls` between two components, and `provides`
 *   between a component and a resource, from the component. Nothing in the
 *   model says whether such a relation is a dependency or only a link, so a
 *   rule it would break is listed as a decision change for review and does not
 *   fail the check.
 */
export function checkCustomKindRelations(head: Model, base: Model): CustomKindReport {
  const readings = customKindReadings(head, base);
  if (readings.length === 0) {
    return { diagnostics: [], notes: [] };
  }
  const before = new Set(graphViolations(head).map(violationKey));
  const newViolations = (selected: readonly KindReading[]): SemanticDiagnostic[] =>
    graphViolations(withReadings(head, selected)).filter(
      (diagnostic) => !before.has(violationKey(diagnostic))
    );
  const naming = (found: readonly SemanticDiagnostic[], reading: KindReading) =>
    found
      .filter((diagnostic) => relationsNamedBy(diagnostic).includes(reading.edge.name))
      .toSorted(compareShapeDiagnostics);

  const replaced = readings.filter((reading) => reading.replaces !== undefined);
  const replacedViolations = replaced.length === 0 ? [] : newViolations(replaced);
  const diagnostics = replaced.flatMap((reading): SemanticDiagnostic[] => {
    const silenced = naming(replacedViolations, reading);
    return silenced.length === 0
      ? []
      : [
          {
            kind: "rule_loosening",
            edit: reading.replaces ?? "",
            reading: reading.reading,
            silenced,
            filePath: reading.edge.provenance.filePath,
            causedBy: [describeProvenance(reading.edge.provenance)]
          }
        ];
  });

  const added = readings.filter((reading) => reading.replaces === undefined);
  const addedViolations = added.length === 0 ? [] : newViolations(readings);
  const notes = added.flatMap((reading) => {
    const rules = [
      ...new Set(
        naming(addedViolations, reading).flatMap((diagnostic) =>
          "rule" in diagnostic && diagnostic.rule ? [displaySymbol(diagnostic.rule)] : []
        )
      )
    ].toSorted(compareCodepointStrings);
    if (rules.length === 0) {
      return [];
    }
    const verb = base.hypergraph.edges.has(reading.edge.name) ? "changed" : "added";
    return [
      `custom-kind relation ${verb}: ${displaySymbol(reading.edge.name)}, which ${reading.reading} would break ${rules.map((rule) => `rule ${rule}`).join(", ")}`
    ];
  });
  return { diagnostics, notes };
}

function customKindReadings(head: Model, base: Model): KindReading[] {
  const isComponent = (vertex: string): boolean =>
    head.components.has(vertex) && !head.resources.has(vertex);
  const isResource = (vertex: string): boolean =>
    head.resources.has(vertex) && !head.components.has(vertex);
  const removedPreludeEdges = [...base.hypergraph.edges.values()]
    .filter(
      (edge) =>
        isAuthoredName(edge.name, base) &&
        PRELUDE_RELATION_KINDS.has(edge.kind) &&
        !head.hypergraph.edges.has(edge.name)
    )
    .toSorted((left, right) => compareCodepointStrings(left.name, right.name));

  const readings: KindReading[] = [];
  const edges = [...head.hypergraph.edges.values()].toSorted((left, right) =>
    compareCodepointStrings(left.name, right.name)
  );
  for (const edge of edges) {
    if (!isAuthoredName(edge.name, head) || PRELUDE_RELATION_KINDS.has(edge.kind)) {
      continue;
    }
    const baseEdge = base.hypergraph.edges.get(edge.name);
    const local = displaySymbol(edge.name);
    if (baseEdge !== undefined && PRELUDE_RELATION_KINDS.has(baseEdge.kind)) {
      readings.push({
        edge,
        read: [withPreludeKind(edge, baseEdge.kind, isResource, isComponent)],
        reading: `read with its base kind ${baseEdge.kind}`,
        replaces: `replaces kind ${baseEdge.kind} with custom kind ${edge.kind} in relation ${local}`
      });
      continue;
    }
    const removed =
      baseEdge === undefined
        ? removedPreludeEdges.find((candidate) => sameEndpoints(candidate, edge))
        : undefined;
    if (removed !== undefined) {
      readings.push({
        edge,
        read: [withPreludeKind(edge, removed.kind, isResource, isComponent)],
        reading: `read as ${removed.kind}, the kind of relation ${displaySymbol(removed.name)}`,
        replaces: `replaces relation ${displaySymbol(removed.name)} of kind ${removed.kind} with custom-kind relation ${local}`
      });
      continue;
    }
    if (baseEdge !== undefined && sameEndpoints(baseEdge, edge)) {
      continue;
    }
    const read = preludeSteps(edge, isResource, isComponent);
    if (read.length > 0) {
      const kinds = [...new Set(read.map((each) => each.kind))].toSorted(compareCodepointStrings);
      readings.push({ edge, read, reading: `read as ${kinds.join(" and ")}` });
    }
  }
  return readings;
}

/**
 * The edge read with a prelude kind. A `provides` edge written from the
 * resource is turned to start at the component, as `provides` requires.
 */
function withPreludeKind(
  edge: HyperedgeInfo,
  kind: string,
  isResource: (vertex: string) => boolean,
  isComponent: (vertex: string) => boolean
): HyperedgeInfo {
  const [first, second] = edge.members;
  const reversed =
    kind === "provides" &&
    edge.members.length === 2 &&
    first !== undefined &&
    second !== undefined &&
    isResource(first.endpoint) &&
    isComponent(second.endpoint);
  return {
    ...edge,
    kind,
    ordered: true,
    members:
      reversed && first !== undefined && second !== undefined
        ? [member(second.endpoint, 0), member(first.endpoint, 1)]
        : edge.members
  };
}

/**
 * One prelude-kind edge for each pair of neighbouring endpoints, in the order
 * written: `calls` between two components, `provides` from a component to a
 * resource, whichever comes first. Other pairs are not read.
 */
function preludeSteps(
  edge: HyperedgeInfo,
  isResource: (vertex: string) => boolean,
  isComponent: (vertex: string) => boolean
): HyperedgeInfo[] {
  const steps: HyperedgeInfo[] = [];
  for (let index = 0; index + 1 < edge.members.length; index += 1) {
    const from = edge.members[index]?.endpoint;
    const to = edge.members[index + 1]?.endpoint;
    if (from === undefined || to === undefined) {
      continue;
    }
    const pair: [string, string, string] | undefined =
      isComponent(from) && isComponent(to)
        ? ["calls", from, to]
        : isComponent(from) && isResource(to)
          ? ["provides", from, to]
          : isResource(from) && isComponent(to)
            ? ["provides", to, from]
            : undefined;
    if (pair !== undefined) {
      steps.push({
        ...edge,
        kind: pair[0],
        ordered: true,
        members: [member(pair[1], 0), member(pair[2], 1)]
      });
    }
  }
  return steps;
}

function member(endpoint: string, index: number): HyperedgeMember {
  return { endpoint, index };
}

function sameEndpoints(left: HyperedgeInfo, right: HyperedgeInfo): boolean {
  return (
    JSON.stringify(left.members.map((each) => each.endpoint)) ===
    JSON.stringify(right.members.map((each) => each.endpoint))
  );
}

/** The head model with each reading's edges added beside the relations they read. */
function withReadings(model: Model, readings: readonly KindReading[]): Model {
  const edges = new Map(model.hypergraph.edges);
  for (const reading of readings) {
    reading.read.forEach((edge, index) =>
      edges.set(JSON.stringify([reading.edge.name, index]), edge)
    );
  }
  return { ...model, hypergraph: { ...model.hypergraph, edges } };
}

function graphViolations(model: Model): SemanticDiagnostic[] {
  return [
    ...checkProvidesRules(model),
    ...checkForbiddenPaths(model),
    ...checkHypercycles(model)
  ].filter((diagnostic) => RELATION_VIOLATION_KINDS.has(diagnostic.kind));
}

/**
 * Which rule clause a graph error breaks, apart from its witness: a reading
 * that only shortens the witness of an error the head already reports does not
 * break the rule anew.
 */
function violationKey(diagnostic: SemanticDiagnostic): string {
  switch (diagnostic.kind) {
    case "forbidden_provides":
      return JSON.stringify([diagnostic.kind, diagnostic.rule, diagnostic.hyperedge]);
    case "forbidden_path":
      return JSON.stringify([
        diagnostic.kind,
        diagnostic.rule,
        diagnostic.source,
        diagnostic.target
      ]);
    case "forbidden_hypercycle":
      return JSON.stringify([diagnostic.kind, diagnostic.rule]);
    default:
      return diagnosticKey(diagnostic);
  }
}

/** The relations a path, provider, or cycle error names in its witness. */
function relationsNamedBy(diagnostic: SemanticDiagnostic): string[] {
  switch (diagnostic.kind) {
    case "forbidden_provides":
      return [diagnostic.hyperedge];
    case "forbidden_path":
      return diagnostic.steps.map((step) => step.relation);
    case "forbidden_hypercycle":
      return diagnostic.hyperedges.map((edge) => edge.name);
    default:
      return [];
  }
}

/** Whether a resolved name lies outside the generated AST modules. */
function isAuthoredName(name: string, model: Model): boolean {
  const { moduleName } = splitQualifiedName(name);
  return moduleName === undefined || model.modules.get(moduleName)?.generatedAst !== true;
}

function looseningDiagnostic(
  edit: string,
  silenced: SemanticDiagnostic[],
  filePath: string | undefined,
  causedBy: string[]
): SemanticDiagnostic {
  return { kind: "rule_loosening", edit, silenced, filePath, causedBy };
}

/**
 * Whether a diagnostic is a rule violation. Widening an implementation's paths
 * for a new file of the same component is routine, so a function outside its
 * implementation counts only when its file is another component's code: then
 * the widened paths let the function use grants that code lacks.
 */
function isViolation(diagnostic: SemanticDiagnostic): boolean {
  return (
    VIOLATION_KINDS.has(diagnostic.kind) &&
    (diagnostic.kind !== "function_outside_implementation" ||
      diagnostic.otherImplementations.length > 0)
  );
}

function aboutDeletedFile(diagnostic: SemanticDiagnostic, present: ReadonlySet<string>): boolean {
  return (
    (diagnostic.kind === "missing_shape_update" ||
      diagnostic.kind === "missing_bound_docs_change") &&
    !present.has(diagnostic.changedFile)
  );
}

/** Identity of a diagnostic apart from where its declarations were written. */
// The quoted decision text is left out: a violation that the head model also
// reports is not silenced just because the change rewrote the decision's summary.
function diagnosticKey(diagnostic: SemanticDiagnostic): string {
  return JSON.stringify({
    ...diagnostic,
    filePath: undefined,
    causedBy: undefined,
    decisions: undefined
  });
}

function findRuleEdits(
  head: readonly CheckModuleInput[],
  base: readonly CheckModuleInput[],
  repoRoot: string
): RuleEdit[] {
  const baseAuthored = base.filter(isAuthored);
  const headDeclarations = indexDeclarations(head.filter(isAuthored));
  const baseDeclarations = indexDeclarations(baseAuthored);
  const edits: RuleEdit[] = [];

  for (const input of baseAuthored) {
    const basePath = displayPath(input.filePath, repoRoot);
    for (const declaration of input.module.declarations) {
      if (isRuleDeclaration(declaration)) {
        const label = `${RULE_DECLARATION_KINDS[declaration.$type]} ${declaration.name}`;
        const current = headDeclarations.get(declarationKey(input, declaration));
        if (current === undefined) {
          edits.push({
            description: `removes ${label}`,
            filePath: basePath,
            causedBy: [`base ${basePath}: ${label}`],
            revert: (entries) => restoreDeclaration(entries, input, declaration, repoRoot)
          });
        } else if (!sameNode(current.declaration, declaration)) {
          const headPath = displayPath(current.input.filePath, repoRoot);
          edits.push({
            description: `edits ${label}`,
            filePath: headPath,
            causedBy: [`base ${basePath}: ${label}`, `${headPath}: ${label}`],
            revert: (entries) => replaceDeclaration(entries, current.input, declaration)
          });
        }
      } else if (isResourceDecl(declaration) || isComponentDecl(declaration)) {
        const headDeclaration =
          headDeclarations.get(declarationKey(input, declaration)) ??
          (isResourceDecl(declaration)
            ? renamedResource(input, declaration, baseAuthored, headDeclarations, baseDeclarations)
            : undefined);
        if (headDeclaration === undefined) {
          continue;
        }
        const edit = traitListEdit(declaration, headDeclaration, basePath, repoRoot);
        if (edit) {
          edits.push(edit);
        }
        const storage = isResourceDecl(declaration)
          ? storageEdit(declaration, headDeclaration, basePath, repoRoot)
          : undefined;
        if (storage) {
          edits.push(storage);
        }
        if (isComponentDecl(declaration) && isComponentDecl(headDeclaration.declaration)) {
          edits.push(...functionTraitEdits(declaration, headDeclaration, basePath, repoRoot));
        }
      }
    }
  }
  return edits;
}

function traitListEdit(
  baseDeclaration: ResourceDecl | ComponentDecl,
  current: { input: CheckModuleInput; declaration: Declaration },
  basePath: string,
  repoRoot: string
): RuleEdit | undefined {
  const headDeclaration = current.declaration;
  if (!isResourceDecl(headDeclaration) && !isComponentDecl(headDeclaration)) {
    return undefined;
  }
  const missing = missingTraits(traitsOf(baseDeclaration), traitsOf(headDeclaration));
  if (missing.length === 0) {
    return undefined;
  }
  const kind = isResourceDecl(baseDeclaration) ? "resource" : "component";
  const headPath = displayPath(current.input.filePath, repoRoot);
  const renamed =
    headDeclaration.name === baseDeclaration.name ? "" : ` (renamed ${headDeclaration.name})`;
  return {
    description: `removes ${traitNoun(missing)} ${traitNames(missing)} from ${kind} ${baseDeclaration.name}${renamed}`,
    filePath: headPath,
    causedBy: [
      `base ${basePath}: ${kind} ${baseDeclaration.name} : ${traitNames(traitsOf(baseDeclaration))}`,
      `${headPath}: ${kind} ${headDeclaration.name}${traitSuffix(traitsOf(headDeclaration))}`
    ],
    revert: (entries) =>
      updateDeclaration(entries, current.input, headDeclaration, (declaration) =>
        isResourceDecl(declaration)
          ? { ...declaration, traits: [...declaration.traits, ...missing] }
          : isComponentDecl(declaration)
            ? { ...declaration, classifiers: [...declaration.classifiers, ...missing] }
            : declaration
      )
  };
}

/**
 * A base `storage` value that the head resource no longer has, removed or
 * changed. The source-effect check matches a delete to a resource by its
 * storage, so dropping the value can hide a delete the final forbid rules out.
 */
function storageEdit(
  baseDeclaration: ResourceDecl,
  current: { input: CheckModuleInput; declaration: Declaration },
  basePath: string,
  repoRoot: string
): RuleEdit | undefined {
  const headDeclaration = current.declaration;
  if (!isResourceDecl(headDeclaration)) {
    return undefined;
  }
  const headStorage = new Set(storageOf(headDeclaration).map(storageText));
  const missing = storageOf(baseDeclaration).filter(
    (storage) => !headStorage.has(storageText(storage))
  );
  if (missing.length === 0) {
    return undefined;
  }
  const headPath = displayPath(current.input.filePath, repoRoot);
  const renamed =
    headDeclaration.name === baseDeclaration.name ? "" : ` (renamed ${headDeclaration.name})`;
  const removed = missing.map(storageText).join(", ");
  return {
    description: `removes ${removed} from resource ${baseDeclaration.name}${renamed}`,
    filePath: headPath,
    causedBy: missing.map(
      (storage) => `base ${basePath}: resource ${baseDeclaration.name} ${storageText(storage)}`
    ),
    revert: (entries) =>
      updateDeclaration(entries, current.input, headDeclaration, (declaration) =>
        isResourceDecl(declaration)
          ? {
              ...declaration,
              body: {
                $type: "ResourceBody",
                $container: declaration,
                members: [...(declaration.body?.members ?? []), ...missing]
              }
            }
          : declaration
      )
  };
}

function storageOf(resource: ResourceDecl): StorageDecl[] {
  return (resource.body?.members ?? []).filter(isStorageDecl);
}

function storageText(storage: StorageDecl): string {
  return `storage ${storage.provider}(${JSON.stringify(unquoteShapeString(storage.value))})`;
}

function functionTraitEdits(
  baseComponent: ComponentDecl,
  current: { input: CheckModuleInput; declaration: Declaration },
  basePath: string,
  repoRoot: string
): RuleEdit[] {
  const headComponent = current.declaration;
  if (!isComponentDecl(headComponent)) {
    return [];
  }
  const headPath = displayPath(current.input.filePath, repoRoot);
  const edits: RuleEdit[] = [];
  for (const baseFunction of baseComponent.members.filter(isFunctionSummary)) {
    const headFunction = headComponent.members.find(
      (member) => isFunctionSummary(member) && member.name === baseFunction.name
    );
    if (!isFunctionSummary(headFunction)) {
      continue;
    }
    const baseTraits = baseFunction.shapeTraits?.traits ?? [];
    const missing = missingTraits(baseTraits, headFunction.shapeTraits?.traits ?? []);
    if (missing.length === 0 || baseFunction.shapeTraits === undefined) {
      continue;
    }
    const baseTraitList = baseFunction.shapeTraits;
    const target = `fn ${baseComponent.name}.${baseFunction.name}`;
    edits.push({
      description: `removes ${traitNoun(missing)} ${traitNames(missing)} from ${target}`,
      filePath: headPath,
      causedBy: [
        `base ${basePath}: ${target} : ${traitNames(baseTraits)}`,
        `${headPath}: ${target}${traitSuffix(headFunction.shapeTraits?.traits ?? [])}`
      ],
      revert: (entries) =>
        updateDeclaration(entries, current.input, baseComponent, (declaration) =>
          isComponentDecl(declaration)
            ? {
                ...declaration,
                members: declaration.members.map((member) =>
                  isFunctionSummary(member) && member.name === baseFunction.name
                    ? withTraits(member, baseTraitList, missing)
                    : member
                )
              }
            : declaration
        )
    });
  }
  return edits;
}

function withTraits(
  fn: FunctionSummary,
  baseTraitList: NonNullable<FunctionSummary["shapeTraits"]>,
  missing: TypeRef[]
): FunctionSummary {
  return {
    ...fn,
    shapeTraits: { ...baseTraitList, traits: [...(fn.shapeTraits?.traits ?? []), ...missing] }
  };
}

function compose(head: readonly CheckModuleInput[], reverted: RuleEdit[]): CheckModuleInput[] {
  const entries: Entry[] = head.map((input) => ({
    input,
    declarations: [...input.module.declarations]
  }));
  for (const edit of reverted) {
    edit.revert(entries);
  }
  return entries.map(({ input, declarations }) => ({
    ...input,
    module: { ...input.module, declarations }
  }));
}

/** Puts a declaration the change deleted back into its module. */
function restoreDeclaration(
  entries: Entry[],
  baseInput: CheckModuleInput,
  declaration: Declaration,
  repoRoot: string
): void {
  const moduleName = baseInput.module.name ?? "";
  const basePath = displayPath(baseInput.filePath, repoRoot);
  const sameModule = entries.filter(
    (entry) => isAuthored(entry.input) && (entry.input.module.name ?? "") === moduleName
  );
  const entry =
    sameModule.find((candidate) => displayPath(candidate.input.filePath, repoRoot) === basePath) ??
    sameModule[0];
  if (entry) {
    entry.declarations.push(declaration);
    return;
  }
  // The change deleted the whole module, so the base file comes back with only
  // its restored declarations.
  entries.push({ input: { ...baseInput, origin: "authored" }, declarations: [declaration] });
}

function replaceDeclaration(
  entries: Entry[],
  headInput: CheckModuleInput,
  declaration: Declaration
): void {
  updateDeclaration(entries, headInput, declaration, () => declaration);
}

function updateDeclaration(
  entries: Entry[],
  headInput: CheckModuleInput,
  like: Declaration,
  update: (declaration: Declaration) => Declaration
): void {
  const entry = entries.find((candidate) => candidate.input === headInput);
  const index =
    entry?.declarations.findIndex(
      (declaration) => declaration.$type === like.$type && nameOf(declaration) === nameOf(like)
    ) ?? -1;
  const current = entry?.declarations[index];
  if (entry && current) {
    entry.declarations[index] = update(current);
  }
}

type Located = { input: CheckModuleInput; declaration: Declaration };

/** Every declaration by module, kind, and name, with the input that holds it. */
function indexDeclarations(inputs: readonly CheckModuleInput[]): Map<string, Located> {
  const index = new Map<string, Located>();
  for (const input of inputs) {
    for (const declaration of input.module.declarations) {
      index.set(declarationKey(input, declaration), { input, declaration });
    }
  }
  return index;
}

/**
 * The head resource that a base resource the change removed was renamed to, when
 * exactly one component that owned it at the base now owns exactly one resource
 * that did not exist at the base. Renaming a resource would otherwise drop its
 * traits without a trait edit to restore.
 */
function renamedResource(
  baseInput: CheckModuleInput,
  resource: ResourceDecl,
  baseAuthored: readonly CheckModuleInput[],
  headDeclarations: ReadonlyMap<string, Located>,
  baseDeclarations: ReadonlyMap<string, Located>
): Located | undefined {
  const moduleName = baseInput.module.name ?? "";
  const candidates = new Map<string, Located>();
  for (const input of baseAuthored.filter((item) => (item.module.name ?? "") === moduleName)) {
    for (const owner of input.module.declarations.filter(isComponentDecl)) {
      if (!ownedNames(owner).includes(resource.name)) {
        continue;
      }
      const headOwner = headDeclarations.get(declarationKey(input, owner))?.declaration;
      if (!headOwner || !isComponentDecl(headOwner)) {
        continue;
      }
      for (const name of ownedNames(headOwner)) {
        const key = JSON.stringify([moduleName, "ResourceDecl", name]);
        const added = headDeclarations.get(key);
        if (added && !baseDeclarations.has(key)) {
          candidates.set(key, added);
        }
      }
    }
  }
  return candidates.size === 1 ? [...candidates.values()][0] : undefined;
}

function ownedNames(component: ComponentDecl): string[] {
  return component.members
    .filter(isOwnsDecl)
    .map((owns) => owns.resource.name.split("::").at(-1) ?? owns.resource.name);
}

function isRuleDeclaration(declaration: Declaration): declaration is RuleDeclaration {
  return (
    isBindingDecl(declaration) ||
    isImplementationDecl(declaration) ||
    isMemoryDecl(declaration) ||
    isPolicyDecl(declaration) ||
    isRationaleDecl(declaration) ||
    isRoleDecl(declaration) ||
    isRuleDecl(declaration) ||
    isTraitDecl(declaration)
  );
}

function isAuthored(input: CheckModuleInput): boolean {
  return input.origin !== "generated_ast";
}

function declarationKey(input: CheckModuleInput, declaration: Declaration): string {
  return JSON.stringify([input.module.name ?? "", declaration.$type, nameOf(declaration)]);
}

function nameOf(declaration: Declaration): string | undefined {
  return "name" in declaration ? declaration.name : undefined;
}

function traitsOf(declaration: ResourceDecl | ComponentDecl): TypeRef[] {
  return isResourceDecl(declaration) ? declaration.traits : declaration.classifiers;
}

function missingTraits(baseTraits: readonly TypeRef[], headTraits: readonly TypeRef[]): TypeRef[] {
  const present = new Set(headTraits.map((trait) => trait.name));
  return baseTraits.filter((trait) => !present.has(trait.name));
}

function traitNoun(traits: readonly TypeRef[]): string {
  return traits.length === 1 ? "trait" : "traits";
}

function traitNames(traits: readonly TypeRef[]): string {
  return traits.map((trait) => trait.name).join(", ");
}

function traitSuffix(traits: readonly TypeRef[]): string {
  return traits.length === 0 ? "" : ` : ${traitNames(traits)}`;
}

function displayPath(filePath: string | undefined, repoRoot: string): string {
  return filePath === undefined ? "<memory>" : normalizeRepoPath(filePath, repoRoot);
}

/** Structural equality of two AST nodes, ignoring layout, comments, and positions. */
function sameNode(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key, entry]) => (key === "$type" || !key.startsWith("$")) && entry !== undefined)
        .map(([key, entry]): [string, unknown] => [key, canonical(entry)])
        .toSorted(([left], [right]) => compareCodepointStrings(left, right))
    );
  }
  return value;
}
