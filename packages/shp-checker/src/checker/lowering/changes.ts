import type {
  AddDeclarationChange,
  AddFunctionChange,
  ChangeDecl,
  ModifyDeclarationChange,
  ModifyFunctionChange,
  RemoveDeclarationChange,
  RemoveFunctionChange
} from "../../language/generated/ast.ts";
import {
  isAddDeclarationChange,
  isAddFunctionChange,
  isAttestationDecl,
  isBindingDecl,
  isComponentDecl,
  isImplementationDecl,
  isModifyDeclarationChange,
  isModifyFunctionChange,
  isRelationDecl,
  isRemoveDeclarationChange,
  isRemoveFunctionChange,
  isResourceDecl,
  isRuleDecl,
  isTraitDecl
} from "../../language/generated/ast.ts";
import type {
  ComponentInfo,
  FunctionInfo,
  LoweringContext,
  Model,
  Provenance,
  ShapeTarget
} from "../model.ts";
import {
  declKey,
  displaySymbol,
  functionKey,
  functionTarget,
  splitFunctionTarget,
  splitQualifiedName
} from "../display.ts";
import { CstUtils } from "langium";
import { describeProvenance, provenance } from "../provenance.ts";
import { resolveDeclName, resolveDeclReference, resolveFunctionTargetName } from "../symbols.ts";
import { KNOWN_PRELUDE_TRAITS } from "../../prelude.ts";
import { compareCodepointStrings } from "../../shape-strings.ts";
import {
  changeEventsForTransition,
  commitPlannedChange,
  snapshotChangeTarget,
  stageModelForChange,
  type ChangeTargetSnapshot,
  type ChangeTransition,
  type KeyedChangeTransition,
  type PlannedChange
} from "../change-planning.ts";
import {
  lowerAttestation,
  lowerBinding,
  lowerComponent,
  lowerFunction,
  lowerImplementation,
  lowerResource,
  lowerRule,
  lowerTrait
} from "./declarations.ts";
import { emitFunctionFacts, removeDeclarationFacts, removeFunctionFacts } from "./facts.ts";
import { lowerRelation, removeRelation } from "./relations.ts";

type ChangeEntry = ChangeDecl["entries"][number];

export function lowerChange(
  change: ChangeDecl,
  context: LoweringContext,
  model: Model,
  conflictingEntries: ReadonlySet<ChangeEntry> = new Set()
): void {
  commitPlannedChange(model, planChange(change, context, model, conflictingEntries));
}

/**
 * Stages one change declaration. Entries in `conflictingEntries` share their
 * target with another entry and are left out, so the result never depends on
 * which of them is applied last.
 */
export function planChange(
  change: ChangeDecl,
  context: LoweringContext,
  model: Model,
  conflictingEntries: ReadonlySet<ChangeEntry> = new Set()
): PlannedChange {
  const stagedModel = stageModelForChange(model, {
    copyHypergraph: change.entries.some(changesRelation)
  });
  const transitions: KeyedChangeTransition[] = [];
  for (const entry of change.entries) {
    if (!conflictingEntries.has(entry)) {
      transitions.push(
        ...applyChangeEntry(change, entry, context, stagedModel).map((transition) => ({
          ...transition,
          entryKey: changeEntryKey(change, entry, context, transition.target)
        }))
      );
    }
  }
  return {
    stagedModel,
    events: transitions.flatMap(changeEventsForTransition)
  };
}

/**
 * Identity of a change entry, compared against the base model: the module, the
 * change's name, the target the entry resolved to, and the entry's tokens
 * without comments or layout. An entry carried over unchanged keeps its key
 * when its file moves, is reformatted or gains a comment; an entry whose
 * tokens change, or whose unchanged text now resolves to another target, gets
 * a new one.
 */
export function changeEntryKey(
  change: ChangeDecl,
  entry: ChangeEntry,
  context: LoweringContext,
  target: ShapeTarget
): string {
  const tokens =
    entry.$cstNode === undefined
      ? []
      : CstUtils.flattenCst(entry.$cstNode)
          .filter((leaf) => !leaf.hidden)
          .map((leaf) => leaf.text)
          .toArray();
  return JSON.stringify([context.name, change.name, `${target.kind} ${target.name}`, tokens]);
}

/**
 * Finds the change entries, across every change declaration, that change the
 * same target as another entry, and reports each such target once as
 * conflicting_change. Applying them in turn would make the model depend on
 * file and entry order, which `shp fmt` and a file rename can both change.
 * A component entry rewrites every function of its component, so an fn entry
 * on one of those functions joins the component's group. Attestation entries
 * add to a list rather than replace a target, so they never conflict.
 */
export function findConflictingChangeEntries(
  changes: readonly { change: ChangeDecl; context: LoweringContext }[],
  model: Model
): Set<ChangeEntry> {
  const targeted = changes.flatMap(({ change, context }) =>
    change.entries.flatMap((entry) => {
      const target = changeEntryTarget(entry, context, model);
      return target ? [{ change, context, entry, target }] : [];
    })
  );
  const componentTargets = new Set(
    targeted.filter(({ target }) => target.kind === "component").map(({ target }) => target.name)
  );
  const byTarget = new Map<
    string,
    { kind: string; name: string; entries: { entry: ChangeEntry; label: Provenance }[] }
  >();
  for (const { change, context, entry, target } of targeted) {
    const groupTarget =
      target.component !== undefined && componentTargets.has(target.component)
        ? { kind: "component", name: target.component }
        : { kind: target.kind, name: target.name };
    const key = `${groupTarget.kind} ${groupTarget.name}`;
    const group = byTarget.get(key) ?? { ...groupTarget, entries: [] };
    group.entries.push({
      entry,
      label: provenance(
        context.filePath,
        `change ${change.name} ${changeEntryVerb(entry)} ${target.kind} ${target.name}`
      )
    });
    byTarget.set(key, group);
  }
  const conflicting = new Set<ChangeEntry>();
  for (const group of byTarget.values()) {
    if (group.entries.length < 2) {
      continue;
    }
    const sources = group.entries
      .map(({ label }) => ({ filePath: label.filePath, text: describeProvenance(label) }))
      .sort((left, right) => compareCodepointStrings(left.text, right.text));
    model.diagnostics.push({
      kind: "conflicting_change",
      targetKind: group.kind,
      target: group.name,
      filePath: sources[0]?.filePath,
      causedBy: sources.map((source) => source.text)
    });
    for (const { entry } of group.entries) {
      conflicting.add(entry);
    }
  }
  return conflicting;
}

/**
 * The target an entry replaces or removes, resolved the way applying it
 * resolves it. An fn entry also names the component that holds the function.
 */
function changeEntryTarget(
  entry: ChangeEntry,
  context: LoweringContext,
  model: Model
): { kind: string; name: string; component?: string } | undefined {
  if (
    isAddFunctionChange(entry) ||
    isModifyFunctionChange(entry) ||
    isRemoveFunctionChange(entry)
  ) {
    const [componentName, functionName] = splitFunctionTarget(entry.target);
    if (!componentName || !functionName) {
      return undefined;
    }
    const component = resolveDeclReference(componentName, "component", context, model).name;
    return { kind: "fn", name: functionKey(component, functionName), component };
  }
  if (isRemoveDeclarationChange(entry)) {
    return {
      kind: entry.kind,
      name: resolveDeclReference(entry.name, entry.kind, context, model).name
    };
  }
  const kind = declarationKind(entry.declaration);
  if (kind === "attestation") {
    return undefined;
  }
  const localName = declarationName(entry.declaration);
  return {
    kind,
    name: isAddDeclarationChange(entry)
      ? declKey(context.name, localName)
      : resolveDeclReference(localName, kind, context, model).name
  };
}

function changeEntryVerb(entry: ChangeEntry): string {
  if (isAddFunctionChange(entry) || isAddDeclarationChange(entry)) {
    return "add";
  }
  if (isModifyFunctionChange(entry) || isModifyDeclarationChange(entry)) {
    return "modify";
  }
  return "remove";
}

function applyChangeEntry(
  change: ChangeDecl,
  entry: ChangeEntry,
  context: LoweringContext,
  model: Model
): ChangeTransition[] {
  if (isAddFunctionChange(entry) || isModifyFunctionChange(entry)) {
    const transition = applyFunctionChangeEntry(change, entry, context, model);
    return transition ? [transition] : [];
  } else if (isRemoveFunctionChange(entry)) {
    const transition = applyRemoveFunctionChangeEntry(change, entry, context, model);
    return transition ? [transition] : [];
  } else if (isAddDeclarationChange(entry)) {
    lowerDeclaration(entry.declaration, context, model);
  } else if (isModifyDeclarationChange(entry)) {
    const kind = declarationKind(entry.declaration);
    if (kind !== "attestation") {
      const localName = declarationName(entry.declaration);
      const targetContext = contextForDeclarationChange(kind, localName, context, model);
      const resolvedName = resolveDeclName(localName, kind, targetContext, model);
      return applyDeclarationEntry(change, "modify", kind, resolvedName, context, model, () => {
        removeDeclaration(kind, localName, targetContext, model);
        lowerDeclaration(entry.declaration, targetContext, model);
      });
    }
    lowerDeclaration(entry.declaration, context, model);
  } else if (isRemoveDeclarationChange(entry)) {
    const resolvedName = resolveDeclName(entry.name, entry.kind, context, model);
    return applyDeclarationEntry(change, "remove", entry.kind, resolvedName, context, model, () =>
      removeDeclaration(entry.kind, entry.name, context, model)
    );
  }
  return [];
}

/**
 * Applies a modify or remove declaration entry through `apply` and returns the
 * transitions it produced. Prelude traits apply to every module, so an entry
 * that targets one is reported as invalid_change and skipped, as is an entry
 * whose target does not exist.
 */
function applyDeclarationEntry(
  change: ChangeDecl,
  verb: "modify" | "remove",
  kind: RemoveDeclarationChange["kind"],
  resolvedName: string,
  context: LoweringContext,
  model: Model,
  apply: () => void
): ChangeTransition[] {
  const label = `change ${change.name} ${verb} ${kind} ${resolvedName}`;
  if (kind === "trait" && KNOWN_PRELUDE_TRAITS.has(resolvedName)) {
    pushInvalidChange(
      change,
      label,
      `it cannot ${verb} the prelude trait ${resolvedName}, because prelude traits apply to every module`,
      context,
      model
    );
    return [];
  }
  if (!declarationExists(kind, resolvedName, model)) {
    pushMissingTarget(change, verb, kind, resolvedName, context, model);
    return [];
  }
  model.changeEntries.push({
    kind,
    name: resolvedName,
    provenance: provenance(context.filePath, label)
  });
  const before = snapshotDeclarationChange(kind, resolvedName, model);
  apply();
  return transitionsAfter(before, provenance(context.filePath, label), model);
}

/** Reports a change entry the checker refuses to apply, naming the entry by `label`. */
function pushInvalidChange(
  change: ChangeDecl,
  label: string,
  reason: string,
  context: LoweringContext,
  model: Model
): void {
  model.diagnostics.push({
    kind: "invalid_change",
    change: change.name,
    reason,
    filePath: context.filePath,
    causedBy: [describeProvenance(provenance(context.filePath, label))]
  });
}

/**
 * Reports a modify or remove entry whose target does not exist. Otherwise a
 * misspelled `remove rule` would do nothing and a misspelled `modify` would add
 * a new declaration, while the entry reads as an edit to an existing one.
 */
function pushMissingTarget(
  change: ChangeDecl,
  verb: "modify" | "remove",
  kind: string,
  resolvedName: string,
  context: LoweringContext,
  model: Model
): void {
  const advice = verb === "modify" ? `; use add ${kind} to declare a new one` : "";
  pushInvalidChange(
    change,
    `change ${change.name} ${verb} ${kind} ${resolvedName}`,
    `${verb} ${kind} ${displaySymbol(resolvedName)} names no existing ${kind}${advice}`,
    context,
    model
  );
}

function declarationExists(
  kind: RemoveDeclarationChange["kind"],
  resolvedName: string,
  model: Model
): boolean {
  switch (kind) {
    case "resource":
      return model.resources.has(resolvedName);
    case "trait":
      return model.traits.has(resolvedName);
    case "component":
      return model.components.has(resolvedName);
    case "relation":
      return model.hypergraph.edges.has(resolvedName);
    case "implementation":
      return model.implementations.some((implementation) => implementation.name === resolvedName);
    case "binding":
      return model.bindings.has(resolvedName);
    case "rule":
      return model.rules.some((rule) => rule.name === resolvedName);
  }
}

type DeclarationChangeSnapshot = {
  target: ShapeTarget;
  before: ChangeTargetSnapshot;
}[];

/**
 * The guard-relevant state before a declaration entry: the target itself for a
 * component, resource, relation, rule, or implementation, and for a component
 * also each of its functions, so a guard on a function fires when a component entry rewrites
 * or drops it.
 */
function snapshotDeclarationChange(
  kind: RemoveDeclarationChange["kind"],
  resolvedName: string,
  model: Model
): { snapshots: DeclarationChangeSnapshot; functions: Map<string, string> } {
  const target = guardedDeclarationTarget(kind, resolvedName);
  if (!target) {
    return { snapshots: [], functions: new Map() };
  }
  const component = kind === "component" ? model.components.get(resolvedName) : undefined;
  const functionTargets = [...(component?.functions.keys() ?? [])].map((name) =>
    functionTarget(resolvedName, name)
  );
  return {
    snapshots: [target, ...functionTargets].map((each) => ({
      target: each,
      before: snapshotChangeTarget(model, each)
    })),
    functions: new Map(
      [...(component?.functions.values() ?? [])].map((fn) => [fn.name, functionContentKey(fn)])
    )
  };
}

/**
 * The transitions a declaration entry produced: always the declaration
 * target, and each function of a component that the entry dropped or whose
 * claims differ afterwards. An unchanged function emits nothing, so its guards
 * stay quiet.
 */
function transitionsAfter(
  before: ReturnType<typeof snapshotDeclarationChange>,
  provenanceInfo: Provenance,
  model: Model
): ChangeTransition[] {
  return before.snapshots.flatMap(({ target, before: snapshot }) => {
    if (target.kind === "fn") {
      const [componentName, functionName] = splitFunctionTarget(target.name);
      const after =
        componentName && functionName
          ? model.components.get(componentName)?.functions.get(functionName)
          : undefined;
      if (
        after &&
        functionName &&
        before.functions.get(functionName) === functionContentKey(after)
      ) {
        return [];
      }
    }
    return [transitionAfter(target, snapshot, [], provenanceInfo, model)];
  });
}

/**
 * A function's claims without where they were written, so the same function
 * restated in a change entry compares equal to the declaration it replaces.
 * Effect entries are compared as a set, so listing them in another order is
 * not a change.
 */
function functionContentKey(fn: FunctionInfo): string {
  const effects =
    fn.effects.kind === "complete"
      ? fn.effects.entries.map(claimContentKey).sort(compareCodepointStrings)
      : fn.effects.kind;
  return claimContentKey({ ...fn, effects });
}

function claimContentKey(value: unknown): string {
  return JSON.stringify(value, (key, each: unknown) => {
    if (key === "provenance") {
      return undefined;
    }
    if (each instanceof Map) {
      return [...each.keys()].sort(compareCodepointStrings);
    }
    return each;
  });
}

function changesRelation(entry: ChangeDecl["entries"][number]): boolean {
  if (isAddDeclarationChange(entry) || isModifyDeclarationChange(entry)) {
    return isRelationDecl(entry.declaration);
  }
  return isRemoveDeclarationChange(entry) && entry.kind === "relation";
}

function applyFunctionChangeEntry(
  change: ChangeDecl,
  entry: AddFunctionChange | ModifyFunctionChange,
  context: LoweringContext,
  model: Model
): ChangeTransition | undefined {
  const [componentName, functionName] = resolveFunctionTargetParts(entry.target, context, model);
  if (!componentName || !functionName) {
    model.diagnostics.push({
      kind: "unknown_name",
      nameKind: "component",
      name: entry.target,
      filePath: context.filePath,
      causedBy: [
        describeProvenance(
          provenance(context.filePath, `change ${change.name} ${entry.$type} ${entry.target}`)
        )
      ]
    });
    return undefined;
  }
  if (
    isAddFunctionChange(entry) &&
    model.components.get(componentName)?.functions.has(functionName) === true
  ) {
    const target = functionKey(componentName, functionName);
    pushInvalidChange(
      change,
      `change ${change.name} add fn ${target}`,
      `add fn ${displaySymbol(target)} names an existing function; use modify fn so its guards apply`,
      context,
      model
    );
    return undefined;
  }
  if (
    isModifyFunctionChange(entry) &&
    model.components.has(componentName) &&
    model.components.get(componentName)?.functions.has(functionName) !== true
  ) {
    pushMissingTarget(
      change,
      "modify",
      "fn",
      functionKey(componentName, functionName),
      context,
      model
    );
    return undefined;
  }
  const component = stageComponentForFunctionChange(model, componentName);
  if (!component) {
    model.diagnostics.push({
      kind: "unknown_name",
      nameKind: "component",
      name: componentName,
      filePath: context.filePath,
      causedBy: [
        describeProvenance(
          provenance(
            context.filePath,
            `change ${change.name} ${entry.$type} ${componentName}.${functionName}`
          )
        )
      ]
    });
    return undefined;
  }

  const target = functionTarget(componentName, functionName);
  const before = snapshotChangeTarget(model, target);
  const fn = lowerFunction(entry, componentName, context, model, `change ${change.name}`);
  removeFunctionFacts(model, componentName, functionName);
  component.functions.set(fn.name, fn);
  emitFunctionFacts(fn, model);
  return isModifyFunctionChange(entry)
    ? transitionAfter(
        target,
        before,
        entry.transforms?.labels ?? [],
        provenance(
          context.filePath,
          `change ${change.name} modify fn ${componentName}.${functionName}`
        ),
        model
      )
    : undefined;
}

function applyRemoveFunctionChangeEntry(
  change: ChangeDecl,
  entry: RemoveFunctionChange,
  context: LoweringContext,
  model: Model
): ChangeTransition | undefined {
  const [componentName, functionName] = resolveFunctionTargetParts(entry.target, context, model);
  if (!componentName || !functionName) {
    model.diagnostics.push({
      kind: "unknown_name",
      nameKind: "component",
      name: entry.target,
      filePath: context.filePath,
      causedBy: [
        describeProvenance(
          provenance(context.filePath, `change ${change.name} remove fn ${entry.target}`)
        )
      ]
    });
    return undefined;
  }
  if (model.components.get(componentName)?.functions.has(functionName) !== true) {
    pushMissingTarget(
      change,
      "remove",
      "fn",
      functionKey(componentName, functionName),
      context,
      model
    );
    return undefined;
  }
  const target = functionTarget(componentName, functionName);
  const before = snapshotChangeTarget(model, target);
  const component = stageComponentForFunctionChange(model, componentName);
  removeFunctionFacts(model, componentName, functionName);
  component?.functions.delete(functionName);
  return transitionAfter(
    target,
    before,
    [],
    provenance(
      context.filePath,
      `change ${change.name} remove fn ${componentName}.${functionName}`
    ),
    model
  );
}

export function resolveFunctionTargetParts(
  target: string,
  context: LoweringContext,
  model: Model
): [string | undefined, string | undefined] {
  return splitFunctionTarget(resolveFunctionTargetName(target, context, model));
}

function stageComponentForFunctionChange(
  model: Model,
  componentName: string
): ComponentInfo | undefined {
  const component = model.components.get(componentName);
  if (!component) {
    return undefined;
  }
  const stagedComponent = {
    ...component,
    functions: new Map(component.functions)
  };
  model.components.set(componentName, stagedComponent);
  return stagedComponent;
}

function transitionAfter(
  target: ShapeTarget,
  before: ChangeTargetSnapshot,
  transforms: readonly string[],
  provenanceInfo: Provenance,
  model: Model
): ChangeTransition {
  return {
    target,
    before,
    after: snapshotChangeTarget(model, target),
    transforms,
    provenance: provenanceInfo
  };
}

function guardedDeclarationTarget(
  kind: RemoveDeclarationChange["kind"],
  resolvedName: string
): ShapeTarget | undefined {
  if (
    kind === "component" ||
    kind === "resource" ||
    kind === "relation" ||
    kind === "rule" ||
    kind === "implementation"
  ) {
    return { kind, name: resolvedName };
  }
  return undefined;
}

export function contextForDeclarationChange(
  kind: RemoveDeclarationChange["kind"],
  name: string,
  context: LoweringContext,
  model: Model
): LoweringContext {
  const resolvedName = resolveDeclName(name, kind, context, model);
  const qualified = splitQualifiedName(resolvedName);
  if (!qualified.moduleName) {
    return context;
  }
  return {
    ...context,
    name: qualified.moduleName,
    imports: model.modules.get(qualified.moduleName)?.imports ?? []
  };
}

export function lowerDeclaration(
  declaration: AddDeclarationChange["declaration"] | ModifyDeclarationChange["declaration"],
  context: LoweringContext,
  model: Model
): void {
  if (isResourceDecl(declaration)) {
    lowerResource(declaration, context, model);
  } else if (isTraitDecl(declaration)) {
    lowerTrait(declaration, context, model);
  } else if (isComponentDecl(declaration)) {
    lowerComponent(declaration, context, model);
  } else if (isRelationDecl(declaration)) {
    lowerRelation(declaration, context, model);
  } else if (isImplementationDecl(declaration)) {
    lowerImplementation(declaration, context, model);
  } else if (isBindingDecl(declaration)) {
    lowerBinding(declaration, context, model);
  } else if (isAttestationDecl(declaration)) {
    lowerAttestation(declaration, context, model);
  } else if (isRuleDecl(declaration)) {
    lowerRule(declaration, context, model);
  }
}

export function removeDeclaration(
  kind: RemoveDeclarationChange["kind"],
  name: string,
  context: LoweringContext,
  model: Model
): void {
  const resolvedName = resolveDeclName(name, kind, context, model);
  removeDeclarationFacts(model, kind, resolvedName);
  if (kind === "resource") {
    model.resources.delete(resolvedName);
  } else if (kind === "trait") {
    // Obligations live on the trait, so deleting it drops them automatically.
    model.traits.delete(resolvedName);
  } else if (kind === "component") {
    model.components.delete(resolvedName);
  } else if (kind === "relation") {
    removeRelation(resolvedName, model);
  } else if (kind === "implementation") {
    model.implementations = model.implementations.filter(
      (implementation) => implementation.name !== resolvedName
    );
  } else if (kind === "binding") {
    model.bindings.delete(resolvedName);
  } else if (kind === "rule") {
    model.rules = model.rules.filter((rule) => rule.name !== resolvedName);
  }
}

export function declarationKind(
  declaration: AddDeclarationChange["declaration"] | ModifyDeclarationChange["declaration"]
): RemoveDeclarationChange["kind"] | "attestation" {
  if (isResourceDecl(declaration)) {
    return "resource";
  }
  if (isTraitDecl(declaration)) {
    return "trait";
  }
  if (isComponentDecl(declaration)) {
    return "component";
  }
  if (isRelationDecl(declaration)) {
    return "relation";
  }
  if (isImplementationDecl(declaration)) {
    return "implementation";
  }
  if (isBindingDecl(declaration)) {
    return "binding";
  }
  if (isAttestationDecl(declaration)) {
    return "attestation";
  }
  return "rule";
}

export function declarationName(
  declaration: AddDeclarationChange["declaration"] | ModifyDeclarationChange["declaration"]
): string {
  if (isAttestationDecl(declaration)) {
    return declaration.kind;
  }
  return declaration.name;
}
