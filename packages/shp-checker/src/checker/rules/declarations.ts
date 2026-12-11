import type { ComponentInfo, FinalForbidPattern, Model, SemanticDiagnostic } from "../model.ts";
import { compareCodepointStrings } from "../../shape-strings.ts";
import { resourceRuleConditionCompatibility } from "../derivations.ts";
import { formatTerm } from "../display.ts";
import { isPreludeTrait } from "../prelude-seed.ts";
import { describeProvenance } from "../provenance.ts";

/**
 * Why a plain `forbid Effect<T>` is reported: only `forbid final` is enforced,
 * so a plain one reads as a protection and does nothing.
 */
function plainForbidReason(forbid: FinalForbidPattern): string {
  return `plain forbid ${formatTerm(forbid.effect, forbid.target ?? "")} is not enforced; write forbid final or remove it`;
}

export function checkRules(model: Model): SemanticDiagnostic[] {
  const diagnostics: SemanticDiagnostic[] = [];

  for (const rule of model.rules) {
    for (const forbid of rule.forbidEffects) {
      if (!forbid.final) {
        diagnostics.push({
          kind: "invalid_rule",
          rule: rule.name,
          reason: plainForbidReason(forbid),
          filePath: forbid.provenance.filePath,
          causedBy: [describeProvenance(forbid.provenance)]
        });
      }
    }
    const hasFinalForbid = rule.forbidEffects.some((forbid) => forbid.final);
    if (!hasFinalForbid) {
      continue;
    }

    const subjects = [...new Set(rule.whenHas.map((when) => when.subject))].sort(
      compareCodepointStrings
    );
    if (subjects.length === 0) {
      diagnostics.push({
        kind: "invalid_rule",
        rule: rule.name,
        reason: "final effect forbids require exactly one when subject",
        filePath: rule.provenance.filePath,
        causedBy: [describeProvenance(rule.provenance)]
      });
      continue;
    }
    if (subjects.length > 1) {
      diagnostics.push({
        kind: "invalid_rule",
        rule: rule.name,
        reason: `final effect forbids may bind only one subject, but found ${subjects.join(", ")}`,
        filePath: rule.provenance.filePath,
        causedBy: [describeProvenance(rule.provenance)]
      });
      continue;
    }

    for (const condition of rule.whenHas) {
      const compatibility = resourceRuleConditionCompatibility(condition, model);
      if (compatibility.kind !== "invalid") {
        continue;
      }
      diagnostics.push({
        kind: "invalid_rule",
        rule: rule.name,
        reason: compatibility.reason,
        filePath: condition.provenance.filePath,
        causedBy: [
          describeProvenance(condition.provenance),
          describeProvenance(compatibility.traitProvenance)
        ]
      });
    }
  }

  return diagnostics;
}

/** Reports each plain `forbid` in a trait the model declares. */
export function checkTraits(model: Model): SemanticDiagnostic[] {
  const diagnostics: SemanticDiagnostic[] = [];
  for (const trait of model.traits.values()) {
    if (isPreludeTrait(trait)) {
      continue;
    }
    for (const forbid of trait.finalForbids) {
      if (!forbid.final) {
        diagnostics.push({
          kind: "invalid_trait",
          trait: trait.name,
          reason: plainForbidReason(forbid),
          filePath: forbid.provenance.filePath,
          causedBy: [describeProvenance(forbid.provenance)]
        });
      }
    }
  }
  return diagnostics;
}

/**
 * Reports a trait on a component or a function that only constrains resources:
 * one with a final forbid, which applies to the resource that bears the trait,
 * or with a `Resource`-bound type parameter. On a component or a function such
 * a trait would read as a protection and constrain nothing.
 */
export function checkTraitApplications(model: Model): SemanticDiagnostic[] {
  const diagnostics: SemanticDiagnostic[] = [];
  for (const component of model.components.values()) {
    for (const [traitName, traitProvenance] of component.classifiers) {
      const reason = resourceOnlyReason(traitName, model);
      if (reason !== undefined) {
        diagnostics.push({
          kind: "invalid_trait_application",
          trait: traitName,
          targetKind: "component",
          target: component.name,
          reason,
          suggestedResource: ownedResource(component),
          filePath: traitProvenance.filePath,
          causedBy: [describeProvenance(traitProvenance)]
        });
      }
    }
    for (const fn of component.functions.values()) {
      for (const [traitName, traitProvenance] of fn.shapeTraits) {
        const reason = resourceOnlyReason(traitName, model);
        if (reason !== undefined) {
          diagnostics.push({
            kind: "invalid_trait_application",
            trait: traitName,
            targetKind: "fn",
            target: `${component.name}.${fn.name}`,
            reason,
            suggestedResource: ownedResource(component),
            filePath: traitProvenance.filePath,
            causedBy: [describeProvenance(traitProvenance)]
          });
        }
      }
    }
  }
  return diagnostics;
}

function resourceOnlyReason(traitName: string, model: Model): string | undefined {
  const trait = model.traits.get(traitName);
  if (trait === undefined) {
    return undefined;
  }
  const forbids = trait.finalForbids.filter((forbid) => forbid.final);
  if (forbids.length > 0) {
    return `forbids ${forbids.map((forbid) => formatTerm(forbid.effect, forbid.target ?? "")).join(", ")} on the resource that has it`;
  }
  const resourceParameter = trait.typeParams.find(
    (param) => param.bound?.toLowerCase() === "resource"
  );
  return resourceParameter === undefined
    ? undefined
    : `takes a Resource type parameter ${resourceParameter.name}`;
}

/** The first resource a component owns in name order, to name in a fix. */
function ownedResource(component: ComponentInfo): string | undefined {
  return [...component.owns.keys()].toSorted(compareCodepointStrings)[0];
}
