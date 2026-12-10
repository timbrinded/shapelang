// What a generated AST module may declare. The generator writes code facts
// only: anchor resources, candidate components and their functions, relations,
// implementations that map paths without a coverage obligation, effect
// candidates, and the two member-less marker traits. Decisions and edits to
// other declarations belong in authored files, where review treats them as
// contract; in a generated file they would change the verdict while CI and
// reviewers skip the file as machine output.
import type { Declaration } from "../../language/generated/ast.ts";
import {
  isAttestationDecl,
  isCandidateEffectDecl,
  isComponentDecl,
  isImplementationDecl,
  isOnChangeDecl,
  isRelationDecl,
  isResourceDecl,
  isTraitDecl
} from "../../language/generated/ast.ts";
import type { LoweringContext, Model } from "../model.ts";
import { KNOWN_PRELUDE_TRAITS } from "../../prelude.ts";
import { describeProvenance, provenance } from "../provenance.ts";

/**
 * The declarations of a module that lowering applies. For a generated AST
 * module, each declaration outside the allowed set is reported as
 * invalid_generated_declaration and left out; authored modules keep all.
 */
export function applicableDeclarations(
  declarations: readonly Declaration[],
  context: LoweringContext,
  model: Model
): Declaration[] {
  if (!context.generatedAst) {
    return [...declarations];
  }
  return declarations.filter((declaration) => {
    const label = disallowedGeneratedDeclaration(declaration);
    if (label === undefined) {
      return true;
    }
    model.diagnostics.push({
      kind: "invalid_generated_declaration",
      module: context.name,
      declaration: label,
      filePath: context.filePath,
      causedBy: [describeProvenance(provenance(context.filePath, label))]
    });
    return false;
  });
}

/** How a declaration a generated module may not hold is named, or undefined when it is allowed. */
function disallowedGeneratedDeclaration(declaration: Declaration): string | undefined {
  if (
    isResourceDecl(declaration) ||
    isComponentDecl(declaration) ||
    isRelationDecl(declaration) ||
    isCandidateEffectDecl(declaration)
  ) {
    return undefined;
  }
  if (isImplementationDecl(declaration)) {
    return declaration.members.some(isOnChangeDecl)
      ? `implementation ${declaration.name} with on_change`
      : undefined;
  }
  if (isTraitDecl(declaration)) {
    if (KNOWN_PRELUDE_TRAITS.has(declaration.name)) {
      return `trait ${declaration.name}, the name of a prelude trait`;
    }
    return declaration.members.length > 0 ? `trait ${declaration.name} with members` : undefined;
  }
  if (isAttestationDecl(declaration)) {
    return `attest ${declaration.kind}`;
  }
  return `${DECLARATION_KEYWORDS[declaration.$type]} ${declaration.name}`;
}

/** The keyword each declaration starts with, as a diagnostic names it. */
const DECLARATION_KEYWORDS: Record<Declaration["$type"], string> = {
  AttestationDecl: "attest",
  BindingDecl: "binding",
  CandidateEffectDecl: "effect candidate",
  ChangeDecl: "change",
  ComponentDecl: "component",
  ImplementationDecl: "implementation",
  MemoryDecl: "memory",
  PolicyDecl: "policy",
  RationaleDecl: "rationale",
  ReevaluationDecl: "reevaluation",
  RelationDecl: "relation",
  ResourceDecl: "resource",
  RoleDecl: "role",
  RuleDecl: "rule",
  TraitDecl: "trait"
};
