// Lowering orchestrator: the deterministic two-pass pipeline that turns parsed
// modules into the effective Model. Declarations from every module are indexed
// before any lowering. Pass 1 then lowers regular declarations, and pass 2
// applies change declarations, leaving out entries that share a target with
// another entry. A generated AST module contributes only the declarations
// lowering/generated.ts allows. Finally, shape-update paths are rebuilt and
// derived facts emitted. Domain-specific lowerers live in checker/lowering/*;
// this module drives them, and they never import it.
import type { Declaration, ShapeModule } from "../language/generated/ast.ts";
import {
  isAttestationDecl,
  isBindingDecl,
  isCandidateEffectDecl,
  isChangeDecl,
  isComponentDecl,
  isImplementationDecl,
  isMemoryDecl,
  isPolicyDecl,
  isRationaleDecl,
  isReevaluationDecl,
  isRelationDecl,
  isResourceDecl,
  isRoleDecl,
  isRuleDecl,
  isTraitDecl
} from "../language/generated/ast.ts";
import type { CheckModuleInput, LoweringContext, Model } from "./model.ts";
import { attestationFreeText } from "./attestation-text.ts";
import { preludeTraitSeed } from "./prelude-seed.ts";
import { emptyDeclarationIndex, indexModuleDeclarations, moduleContext } from "./symbols.ts";
import { collectShapeUpdatePathsFromFunction, emitDerivedFacts } from "./lowering/facts.ts";
import {
  lowerAttestation,
  lowerBinding,
  lowerCandidateEffect,
  lowerComponent,
  lowerImplementation,
  lowerResource,
  lowerRule,
  lowerTrait
} from "./lowering/declarations.ts";
import { lowerRelation } from "./lowering/relations.ts";
import {
  lowerMemory,
  lowerPolicy,
  lowerRationale,
  lowerReevaluation,
  lowerRole
} from "./lowering/context.ts";
import { findConflictingChangeEntries, lowerChange } from "./lowering/changes.ts";
import { applicableDeclarations } from "./lowering/generated.ts";

export function lowerShapeModules(modules: ShapeModule[] | CheckModuleInput[]): Model {
  const inputs = normalizeModuleInputs(modules);
  const model: Model = {
    modules: new Map(),
    attestationFreeTexts: new Map(),
    declarations: emptyDeclarationIndex(),
    resources: new Map(),
    traits: preludeTraitSeed(),
    components: new Map(),
    hypergraph: {
      edges: new Map(),
      incidence: new Map()
    },
    candidateEffects: new Map(),
    implementations: [],
    bindings: new Map(),
    rules: [],
    rationales: new Map(),
    memories: new Map(),
    reevaluations: new Map(),
    roles: new Map(),
    policies: new Map(),
    attestations: [],
    shapeUpdatePaths: new Map(),
    changeEvents: [],
    changeEntries: [],
    facts: [],
    diagnostics: []
  };

  const lowered: { context: LoweringContext; declarations: Declaration[] }[] = [];
  for (const input of inputs) {
    const context = moduleContext(input);
    model.modules.set(context.name, context);
    const text = attestationFreeText(input.module);
    if (input.filePath !== undefined && text !== undefined) {
      model.attestationFreeTexts.set(input.filePath, text);
    }
    const declarations = applicableDeclarations(input.module.declarations, context, model);
    lowered.push({ context, declarations });
    indexModuleDeclarations(declarations, context, model);
  }

  for (const { context, declarations } of lowered) {
    for (const declaration of declarations) {
      if (isResourceDecl(declaration)) {
        lowerResource(declaration, context, model);
      } else if (isTraitDecl(declaration)) {
        lowerTrait(declaration, context, model);
      } else if (isComponentDecl(declaration)) {
        lowerComponent(declaration, context, model);
      } else if (isRelationDecl(declaration)) {
        lowerRelation(declaration, context, model);
      } else if (isCandidateEffectDecl(declaration)) {
        lowerCandidateEffect(declaration, context, model);
      } else if (isImplementationDecl(declaration)) {
        lowerImplementation(declaration, context, model);
      } else if (isBindingDecl(declaration)) {
        lowerBinding(declaration, context, model);
      } else if (isAttestationDecl(declaration)) {
        lowerAttestation(declaration, context, model);
      } else if (isRuleDecl(declaration)) {
        lowerRule(declaration, context, model);
      } else if (isRationaleDecl(declaration)) {
        lowerRationale(declaration, context, model);
      } else if (isMemoryDecl(declaration)) {
        lowerMemory(declaration, context, model);
      } else if (isReevaluationDecl(declaration)) {
        lowerReevaluation(declaration, context, model);
      } else if (isRoleDecl(declaration)) {
        lowerRole(declaration, context, model);
      } else if (isPolicyDecl(declaration)) {
        lowerPolicy(declaration, context, model);
      }
    }
  }

  const changes = lowered.flatMap(({ context, declarations }) =>
    declarations.filter(isChangeDecl).map((change) => ({ change, context }))
  );
  const conflictingEntries = findConflictingChangeEntries(changes, model);
  for (const { change, context } of changes) {
    lowerChange(change, context, model, conflictingEntries);
  }

  rebuildShapeUpdatePaths(model);
  emitDerivedFacts(model);
  return model;
}

function rebuildShapeUpdatePaths(model: Model): void {
  model.shapeUpdatePaths = new Map();
  model.facts = model.facts.filter((fact) => fact.kind !== "shape_update_for");

  for (const component of model.components.values()) {
    for (const fn of component.functions.values()) {
      collectShapeUpdatePathsFromFunction(fn, model);
    }
  }
}

export function normalizeModuleInputs(
  modules: ShapeModule[] | CheckModuleInput[]
): CheckModuleInput[] {
  return modules.map((input) => {
    if ("module" in input) {
      return input;
    }
    return { module: input };
  });
}
