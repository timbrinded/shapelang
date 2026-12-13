// Module namespaces and name resolution: the checker's small binder/symbol
// layer. It indexes declarations per module and resolves authored references
// (declarations, relation endpoints, function targets, context objects) into
// module-qualified keys, recording ambiguous-name diagnostics on the model. It
// does not lower declarations or evaluate semantic rules.
import { posix } from "node:path";
import type { ShapeModule } from "../language/generated/ast.ts";
import {
  isAttestationDecl,
  isBindingDecl,
  isCandidateEffectDecl,
  isChangeDecl,
  isComponentDecl,
  isImplementationDecl,
  isMemoryDecl,
  isRationaleDecl,
  isReevaluationDecl,
  isRelationDecl,
  isResourceDecl,
  isRuleDecl,
  isTraitDecl
} from "../language/generated/ast.ts";
import type {
  CheckModuleInput,
  CheckModuleOrigin,
  DeclarationIndex,
  DeclarationKind,
  LoweringContext,
  Model,
  ResolutionResult,
  ShapeTarget
} from "./model.ts";
import { resolveModuleReference } from "../module-resolution.ts";
import { KNOWN_PRELUDE_TRAITS, type ContextKind } from "../prelude.ts";
import { functionKey, splitFunctionTarget, splitQualifiedName } from "./display.ts";
import { describeProvenance, provenance } from "./provenance.ts";
import { GENERATED_AST_DIR, normalizeGeneratedAstPath } from "../generated-ast-policy.ts";

export function emptyDeclarationIndex(): DeclarationIndex {
  return {
    resource: new Map(),
    component: new Map(),
    trait: new Map(),
    relation: new Map(),
    candidate_effect: new Map(),
    implementation: new Map(),
    binding: new Map(),
    rationale: new Map(),
    memory: new Map(),
    reevaluation: new Map(),
    rule: new Map()
  };
}

export function moduleContext(input: CheckModuleInput): LoweringContext {
  const name = input.module.name ?? "";
  return {
    name,
    imports: input.module.imports.map((item) => item.path),
    filePath: input.filePath,
    generatedAst: input.origin === "generated_ast"
  };
}

/**
 * A file under shape/generated/ast is generated whatever module it names.
 * Reviewers and the CI review jobs skip that directory by path, so the checker
 * decides by path too: a declaration there that only an authored file may hold
 * is reported, not applied.
 */
export function moduleOriginForShapeFile(
  filePath: string,
  normalizationRoot: string
): CheckModuleOrigin {
  return posix
    .normalize(normalizeGeneratedAstPath(filePath, normalizationRoot))
    .startsWith(`${GENERATED_AST_DIR}/`)
    ? "generated_ast"
    : "authored";
}

export function indexModuleDeclarations(
  declarations: readonly ShapeModule["declarations"][number][],
  context: LoweringContext,
  model: Model
): void {
  for (const declaration of declarations) {
    const kind = declarationIndexKind(declaration);
    if (!kind) {
      continue;
    }
    const names = model.declarations[kind].get(context.name) ?? new Set<string>();
    names.add(declarationNameForIndex(declaration));
    model.declarations[kind].set(context.name, names);
  }
}

function declarationNameForIndex(declaration: ShapeModule["declarations"][number]): string {
  if (isAttestationDecl(declaration)) {
    return declaration.kind;
  }
  if (isChangeDecl(declaration)) {
    return declaration.name;
  }
  return "name" in declaration ? declaration.name : "";
}

function declarationIndexKind(
  declaration: ShapeModule["declarations"][number]
): DeclarationKind | undefined {
  if (isResourceDecl(declaration)) {
    return "resource";
  }
  if (isComponentDecl(declaration)) {
    return "component";
  }
  if (isTraitDecl(declaration)) {
    return "trait";
  }
  if (isRelationDecl(declaration)) {
    return "relation";
  }
  if (isCandidateEffectDecl(declaration)) {
    return "candidate_effect";
  }
  if (isImplementationDecl(declaration)) {
    return "implementation";
  }
  if (isBindingDecl(declaration)) {
    return "binding";
  }
  if (isRationaleDecl(declaration)) {
    return "rationale";
  }
  if (isMemoryDecl(declaration)) {
    return "memory";
  }
  if (isReevaluationDecl(declaration)) {
    return "reevaluation";
  }
  if (isRuleDecl(declaration)) {
    return "rule";
  }
  return undefined;
}

function declaredLocally(
  model: Model,
  kind: DeclarationKind,
  moduleName: string,
  localName: string
): boolean {
  return model.declarations[kind].get(moduleName)?.has(localName) === true;
}

export function resolveDeclName(
  name: string,
  kind: DeclarationKind,
  context: LoweringContext,
  model: Model
): string {
  const result = resolveDeclReference(name, kind, context, model);
  if (result.kind === "ambiguous") {
    model.diagnostics.push({
      kind: "ambiguous_name",
      nameKind: kind,
      name,
      matches: result.matches,
      filePath: context.filePath,
      causedBy: [describeProvenance(provenance(context.filePath, `${kind} reference ${name}`))]
    });
  }
  return result.name;
}

export function resolveDeclReference(
  name: string,
  kind: DeclarationKind,
  context: LoweringContext,
  model: Model
): ResolutionResult {
  const qualified = splitQualifiedName(name);
  if (
    qualified.moduleName === undefined &&
    kind === "trait" &&
    KNOWN_PRELUDE_TRAITS.has(name) &&
    !declaredLocally(model, kind, context.name, name)
  ) {
    return { kind: "resolved", name };
  }
  return resolveModuleReference(
    name,
    { moduleName: context.name, imports: context.imports },
    (moduleName, localName) => declaredLocally(model, kind, moduleName ?? "", localName)
  );
}

export function resolveVertexName(name: string, context: LoweringContext, model: Model): string {
  const result = resolveVertexReference(name, context, model);
  if (result.kind === "ambiguous") {
    model.diagnostics.push({
      kind: "ambiguous_name",
      nameKind: "relation_endpoint",
      name,
      matches: result.matches,
      filePath: context.filePath,
      causedBy: [
        describeProvenance(provenance(context.filePath, `relation endpoint reference ${name}`))
      ]
    });
  }
  return result.name;
}

export function resolveVertexReference(
  name: string,
  context: LoweringContext,
  model: Model
): ResolutionResult {
  return resolveModuleReference(
    name,
    { moduleName: context.name, imports: [...new Set(context.imports)] },
    (moduleName, localName) =>
      declaredLocally(model, "component", moduleName ?? "", localName) ||
      declaredLocally(model, "resource", moduleName ?? "", localName)
  );
}

export function resolveTargetName(
  target: ShapeTarget,
  context: LoweringContext,
  model: Model
): ShapeTarget {
  if (target.kind === "fn") {
    return { kind: target.kind, name: resolveFunctionTargetName(target.name, context, model) };
  }
  const kind =
    target.kind === "relation"
      ? "relation"
      : target.kind === "implementation"
        ? "implementation"
        : target.kind === "rule"
          ? "rule"
          : target.kind;
  return {
    kind: target.kind,
    name: resolveDeclName(target.name, kind, context, model)
  };
}

export function resolveFunctionTargetName(
  value: string,
  context: LoweringContext,
  model: Model
): string {
  const [componentName, functionName] = splitFunctionTarget(value);
  if (!componentName || !functionName) {
    return value;
  }
  return functionKey(resolveDeclName(componentName, "component", context, model), functionName);
}

export function resolveContextObjectName(
  kind: ContextKind,
  name: string,
  context: LoweringContext,
  model: Model
): string {
  return resolveDeclName(name, kind, context, model);
}
