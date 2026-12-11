// Recorded decisions as diagnostics and query output quote them. A decision is
// a rationale or memory; its text is the summary (and, for a rationale, the
// `why`) and its authority is the owner. The checks report violations by name
// only, and attachDecisions fills in the text afterwards, so no rule has to
// read context declarations it does not otherwise need.
import type { ContextKind } from "../prelude.ts";
import type {
  DecisionText,
  MemoryInfo,
  Model,
  RationaleInfo,
  SemanticDiagnostic,
  ShapeTarget
} from "./model.ts";
import { compareKindName } from "./sort.ts";
import { targetsEqual } from "../targets.ts";
import { allContexts } from "./rules/context.ts";

export function decisionText(kind: ContextKind, info: RationaleInfo | MemoryInfo): DecisionText {
  return {
    kind,
    name: info.name,
    why: "why" in info ? info.why : undefined,
    owner: info.owner,
    summary: info.summary
  };
}

/** Every rationale and memory whose `applies_to` (or declared target) is `target`, sorted. */
export function decisionsForTarget(target: ShapeTarget, model: Model): DecisionText[] {
  return allContexts(model)
    .filter(({ info }) => targetsEqual(info.appliesTo ?? info.target, target))
    .map(({ kind, info }) => decisionText(kind, info))
    .sort(compareKindName);
}

function contextDecision(model: Model, kind: ContextKind, name: string): DecisionText[] {
  const info = kind === "rationale" ? model.rationales.get(name) : model.memories.get(name);
  return info ? [decisionText(kind, info)] : [];
}

/**
 * Adds the text of the decisions behind a violation: the guarding context for a
 * guarded change, the contexts that apply to the rule for a rule violation, and
 * for a final forbidden effect, declared or found in source, the contexts that
 * apply to the resource and, when a rule declares the forbid, to that rule.
 * Other diagnostics are returned unchanged.
 */
export function attachDecisions(model: Model, diagnostic: SemanticDiagnostic): SemanticDiagnostic {
  switch (diagnostic.kind) {
    case "guarded_shape_changed":
    case "guarded_source_changed":
    case "guarded_function_without_source":
      return {
        ...diagnostic,
        decisions: contextDecision(model, diagnostic.guardKind, diagnostic.guard)
      };
    case "forbidden_path":
    case "forbidden_provides":
    case "forbidden_hypercycle":
      return {
        ...diagnostic,
        decisions: decisionsForTarget({ kind: "rule", name: diagnostic.rule }, model)
      };
    case "final_forbidden_effect":
    case "forbidden_effect_in_source":
      return {
        ...diagnostic,
        decisions: [
          ...decisionsForTarget({ kind: "resource", name: diagnostic.target }, model),
          ...(diagnostic.rule === undefined
            ? []
            : decisionsForTarget({ kind: "rule", name: diagnostic.rule }, model))
        ].sort(compareKindName)
      };
    default:
      return diagnostic;
  }
}
