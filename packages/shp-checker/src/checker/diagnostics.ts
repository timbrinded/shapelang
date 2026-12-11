// Diagnostic formatting: the product surface that renders a CheckResult and its
// individual diagnostics to the byte-for-byte text reviewers and CI read. This
// module depends on the model (diagnostic shapes) and the shared model-display
// helpers (checker/display.ts); nothing here lowers declarations or evaluates
// rules, so lowering and query code never import from diagnostics.
import type { CheckResult, DecisionText, SemanticDiagnostic, ShapeDiagnostic } from "./model.ts";
import type { ParseDiagnostic } from "../parser.ts";
import { compareCodepointStrings } from "../shape-strings.ts";
import { displaySymbol, formatDecisionLine, formatTarget, formatTerm } from "./display.ts";

/**
 * Errors that a recorded decision raises, by kind, with the title each prints:
 * a rule, a final forbid, or a guard rejects the change, or the change loosened
 * one of them. Missing grants are not included, because adding a grant is the
 * right fix when the component should have it.
 */
const DECISION_DIAGNOSTIC_TITLES: ReadonlyMap<ShapeDiagnostic["kind"], string> = new Map([
  ["final_forbidden_effect", "forbidden effect"],
  ["forbidden_effect_in_source", "forbidden effect in source"],
  ["forbidden_hypercycle", "forbidden hypercycle"],
  ["forbidden_path", "forbidden path"],
  ["forbidden_provides", "forbidden provides"],
  ["guarded_shape_changed", "guarded shape changed"],
  ["guarded_source_changed", "guarded source changed"],
  ["function_outside_implementation", "function outside its implementation"],
  ["rule_loosening", "rule loosening"],
  ["decision_edit", "decision edit"]
]);

/**
 * The line printed once after the diagnostics when any of them comes from a
 * decision. It names those errors by title, so the other errors in the same
 * output (a coverage or effect-list error, say) keep the fix their own
 * Required line gives. Adding a reevaluation, a grant, an attestation, or
 * matching effects is not weakening a decision, so it is not forbidden here.
 */
function formatDecisionClosingLine(diagnostics: readonly ShapeDiagnostic[]): string | undefined {
  const titles = [
    ...new Set(
      diagnostics.flatMap((diagnostic) => DECISION_DIAGNOSTIC_TITLES.get(diagnostic.kind) ?? [])
    )
  ];
  if (titles.length === 0) {
    return undefined;
  }
  return `Errors from recorded decisions: ${titles.join(", ")}. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.`;
}

export function formatDiagnostics(result: CheckResult): string {
  const changes = formatDecisionChanges(result.decisionChanges);
  if (result.diagnostics.length === 0) {
    return [...changes, "Shape check passed.\n"].join("\n\n");
  }

  const diagnostics = result.diagnostics.map(formatDiagnostic).join("\n\n");
  if (result.ok) {
    return [diagnostics, ...changes, "Shape check passed with warnings.\n"].join("\n\n");
  }
  const closingLine = formatDecisionClosingLine(result.diagnostics);
  return `${[diagnostics, ...changes, ...(closingLine === undefined ? [] : [closingLine])].join("\n\n")}\n`;
}

/** The decision changes that do not fail the check, as one block, or nothing. */
function formatDecisionChanges(changes: readonly string[] | undefined): string[] {
  if (changes === undefined || changes.length === 0) {
    return [];
  }
  return [
    ["Decisions changed in this change:", ...changes.map((line) => `  - ${line}`)].join("\n")
  ];
}

// Canonical diagnostic order: by kind, then by rendered text. Checker output
// must be deterministic over the input set, not its source declaration order,
// so rule evaluation order is never allowed to leak into the diagnostics list.
export function compareShapeDiagnostics(left: ShapeDiagnostic, right: ShapeDiagnostic): number {
  const byKind = compareCodepointStrings(left.kind, right.kind);
  if (byKind !== 0) {
    return byKind;
  }
  // Source-effect reports in one file read in line order, not text order.
  if (left.kind === "forbidden_effect_in_source" && right.kind === "forbidden_effect_in_source") {
    const byLocation =
      compareCodepointStrings(left.sourcePath, right.sourcePath) || left.line - right.line;
    if (byLocation !== 0) {
      return byLocation;
    }
  }
  return compareCodepointStrings(formatDiagnostic(left), formatDiagnostic(right));
}

function formatDiagnostic(diagnostic: ShapeDiagnostic): string {
  switch (diagnostic.kind) {
    case "parse":
      return formatParseDiagnostic(diagnostic);
    case "final_forbidden_effect":
      return formatFinalForbiddenDiagnostic(diagnostic);
    case "forbidden_effect_in_source":
      return formatForbiddenEffectInSourceDiagnostic(diagnostic);
    case "ungoverned_changed_files":
      return formatUngovernedChangedFilesDiagnostic(diagnostic);
    case "missing_grant":
      return formatMissingGrantDiagnostic(diagnostic);
    case "unknown_effects":
      return formatUnknownEffectsDiagnostic(diagnostic);
    case "unknown_name":
      return formatUnknownNameDiagnostic(diagnostic);
    case "ambiguous_name":
      return formatAmbiguousNameDiagnostic(diagnostic);
    case "invalid_rule":
      return formatInvalidRuleDiagnostic(diagnostic);
    case "duplicate_declaration":
      return formatDuplicateDeclarationDiagnostic(diagnostic);
    case "weakened_prelude_trait":
      return formatWeakenedPreludeTraitDiagnostic(diagnostic);
    case "invalid_change":
      return formatInvalidChangeDiagnostic(diagnostic);
    case "conflicting_change":
      return formatConflictingChangeDiagnostic(diagnostic);
    case "invalid_generated_declaration":
      return formatInvalidGeneratedDeclarationDiagnostic(diagnostic);
    case "duplicate_fingerprint":
      return formatDuplicateFingerprintDiagnostic(diagnostic);
    case "missing_shape_update":
      return formatMissingShapeUpdateDiagnostic(diagnostic);
    case "missing_bound_docs_change":
      return formatMissingBoundDocsChangeDiagnostic(diagnostic);
    case "forbidden_path":
      return formatForbiddenPathDiagnostic(diagnostic);
    case "forbidden_hypercycle":
      return formatForbiddenHypercycleDiagnostic(diagnostic);
    case "forbidden_provides":
      return formatForbiddenProvidesDiagnostic(diagnostic);
    case "fingerprint_mismatch":
      return formatFingerprintMismatchDiagnostic(diagnostic);
    case "candidate_pin_fingerprint_mismatch":
      return formatCandidatePinFingerprintMismatchDiagnostic(diagnostic);
    case "invalid_candidate_effect":
      return formatInvalidCandidateEffectDiagnostic(diagnostic);
    case "unsafe_effects":
      return formatUnsafeEffectsDiagnostic(diagnostic);
    case "missing_required_context":
      return formatMissingRequiredContextDiagnostic(diagnostic);
    case "invalid_context_target":
      return formatInvalidContextTargetDiagnostic(diagnostic);
    case "context_target_mismatch":
      return formatContextTargetMismatchDiagnostic(diagnostic);
    case "missing_required_description":
      return formatMissingRequiredDescriptionDiagnostic(diagnostic);
    case "guarded_shape_changed":
      return formatGuardedShapeChangedDiagnostic(diagnostic);
    case "guarded_source_changed":
      return formatGuardedSourceChangedDiagnostic(diagnostic);
    case "guarded_function_without_source":
      return formatGuardedFunctionWithoutSourceDiagnostic(diagnostic);
    case "unmatched_path_glob":
      return formatUnmatchedPathGlobDiagnostic(diagnostic);
    case "invalid_reevaluation":
      return formatInvalidReevaluationDiagnostic(diagnostic);
    case "stale_memory":
      return formatStaleMemoryDiagnostic(diagnostic);
    case "invalid_review_by":
      return formatInvalidReviewByDiagnostic(diagnostic);
    case "invalid_trait_application":
      return formatInvalidTraitApplicationDiagnostic(diagnostic);
    case "invalid_trait":
      return formatInvalidTraitDiagnostic(diagnostic);
    case "function_outside_implementation":
      return formatFunctionOutsideImplementationDiagnostic(diagnostic);
    case "invalid_relation":
      return formatInvalidRelationDiagnostic(diagnostic);
    case "invalid_require_context":
      return formatInvalidRequireContextDiagnostic(diagnostic);
    case "invalid_implementation":
      return formatInvalidImplementationDiagnostic(diagnostic);
    case "stale_attestation":
      return formatStaleAttestationDiagnostic(diagnostic);
    case "missing_cited_path":
      return formatMissingCitedPathDiagnostic(diagnostic);
    case "rule_loosening":
      return formatRuleLooseningDiagnostic(diagnostic);
    case "decision_edit":
      return formatDecisionEditDiagnostic(diagnostic);
  }
}

function formatParseDiagnostic(diagnostic: ParseDiagnostic): string {
  const location = formatLocation(diagnostic.filePath, diagnostic.line, diagnostic.column);
  return `error: parse error\n\n${location} ${diagnostic.message}`;
}

function formatFinalForbiddenDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "final_forbidden_effect" }>
): string {
  const evidence = diagnostic.evidence ? `\nevidence: ${diagnostic.evidence}` : "";
  return [
    "error: forbidden effect",
    "",
    `${displaySymbol(diagnostic.component)}.${diagnostic.functionName} emits ${formatTerm(diagnostic.effect, diagnostic.target)}.`,
    `${displaySymbol(diagnostic.target)} has trait ${displaySymbol(diagnostic.trait)}.`,
    `${displaySymbol(diagnostic.trait)} forbids final ${formatTerm(diagnostic.effect, diagnostic.target)}.${evidence}`,
    ...formatDecisionLines(diagnostic.decisions),
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

/**
 * The "This change ..." sentence names the resource last, so a pull request
 * can give the report a reason line the same way as a rule loosening.
 */
function formatForbiddenEffectInSourceDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "forbidden_effect_in_source" }>
): string {
  const resource = displaySymbol(diagnostic.target);
  const matched =
    diagnostic.matchedBy === "storage" ? `the storage of ${resource}` : `the name of ${resource}`;
  return [
    "error: forbidden effect in source",
    "",
    `This change touches ${diagnostic.sourcePath}, which performs ${diagnostic.effect} on resource ${resource}.`,
    `${diagnostic.sourcePath}:${diagnostic.line} targets ${diagnostic.sourceTarget}, ${matched}.`,
    `${resource} has trait ${displaySymbol(diagnostic.trait)}.`,
    `${displaySymbol(diagnostic.trait)} forbids final ${formatTerm(diagnostic.effect, diagnostic.target)}.`,
    `evidence: ${diagnostic.evidence}`,
    ...formatDecisionLines(diagnostic.decisions),
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatUngovernedChangedFilesDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "ungoverned_changed_files" }>
): string {
  const count = diagnostic.changedFileCount;
  const files =
    count === 1 ? "1 file other than a .shape file" : `${count} files other than .shape files`;
  return [
    "warning: no implementation governs source paths",
    "",
    `The changed-file list names ${files}, but no implementation declares on_change require shape_update, so coverage does not check ${count === 1 ? "it" : "them"} against this model.`
  ].join("\n");
}

function formatMissingGrantDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "missing_grant" }>
): string {
  return [
    "error: missing grant",
    "",
    `${displaySymbol(diagnostic.component)}.${diagnostic.functionName} emits ${formatTerm(diagnostic.effect, diagnostic.target)}.`,
    `${displaySymbol(diagnostic.component)} does not grant ${formatTerm(diagnostic.effect, diagnostic.target)}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatUnknownEffectsDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "unknown_effects" }>
): string {
  return [
    `${diagnostic.severity}: unknown effects`,
    "",
    `${displaySymbol(diagnostic.component)}.${diagnostic.functionName} declares effects unknown.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatUnknownNameDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "unknown_name" }>
): string {
  return [
    `error: unknown ${diagnostic.nameKind}`,
    "",
    `${diagnostic.nameKind} ${displaySymbol(diagnostic.name)} is referenced but not declared.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatAmbiguousNameDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "ambiguous_name" }>
): string {
  return [
    `error: ambiguous ${diagnostic.nameKind}`,
    "",
    `${diagnostic.nameKind} ${diagnostic.name} matches more than one imported declaration.`,
    "Use a module-qualified reference.",
    `matches: ${diagnostic.matches.join(", ")}`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidRuleDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_rule" }>
): string {
  return [
    "error: invalid rule",
    "",
    `rule ${displaySymbol(diagnostic.rule)} is invalid: ${diagnostic.reason}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatDuplicateDeclarationDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "duplicate_declaration" }>
): string {
  return [
    `error: duplicate ${diagnostic.declarationKind}`,
    "",
    `${diagnostic.declarationKind} ${displaySymbol(diagnostic.name)} is declared more than once.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatWeakenedPreludeTraitDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "weakened_prelude_trait" }>
): string {
  return [
    "error: weakened prelude trait",
    "",
    `trait ${displaySymbol(diagnostic.trait)} takes the name of the prelude trait ${diagnostic.preludeTrait} but leaves out its final forbids ${diagnostic.missing.join(", ")}.`,
    "A trait with a prelude name may add final forbids but never drop one, so the left-out forbids still apply.",
    "Rename the trait, or restate the forbids.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidChangeDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_change" }>
): string {
  return [
    "error: invalid change",
    "",
    `An entry of change ${diagnostic.change} is not applied: ${diagnostic.reason}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatConflictingChangeDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "conflicting_change" }>
): string {
  return [
    "error: conflicting change",
    "",
    `More than one change entry names ${diagnostic.targetKind} ${displaySymbol(diagnostic.target)}, so the result would depend on file and entry order.`,
    "None of these entries is applied.",
    "Keep one entry per target: merge the entries into one, or fold an older change into the declaration.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidGeneratedDeclarationDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_generated_declaration" }>
): string {
  return [
    "error: invalid generated declaration",
    "",
    `Generated AST module ${diagnostic.module} declares ${diagnostic.declaration}, which only an authored Shape file may declare. It is not applied.`,
    "Move it to an authored file under shape/, outside shape/generated/ast.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatDuplicateFingerprintDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "duplicate_fingerprint" }>
): string {
  return [
    "error: duplicate fingerprint",
    "",
    `resource ${displaySymbol(diagnostic.resource)} declares fingerprint provider ${diagnostic.provider} more than once.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatMissingShapeUpdateDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "missing_shape_update" }>
): string {
  return [
    "error: governed source changed without current Shape update",
    "",
    `Changed file: ${diagnostic.changedFile}`,
    `Governed by: ${diagnostic.implementation}`,
    `Matched path: ${diagnostic.glob}`,
    "Required: if the architecture changed, update the Shape claims that cite this file in a changed .shape file; if it did not, add a no_shape_change attestation naming this file with a reason written for this change.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatMissingBoundDocsChangeDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "missing_bound_docs_change" }>
): string {
  const attest =
    diagnostic.attestationKinds.length > 0
      ? `, or add ${diagnostic.attestationKinds.map((kind) => `attest ${kind}`).join(" or ")}`
      : "";
  return [
    "error: bound docs change missing",
    "",
    `binding ${diagnostic.binding} was triggered by ${diagnostic.changedFile}.`,
    `Required: change one of ${diagnostic.requiredPaths.join(", ")}${attest}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatForbiddenHypercycleDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "forbidden_hypercycle" }>
): string {
  return [
    "error: forbidden hypercycle",
    "",
    `rule ${displaySymbol(diagnostic.rule)} rejects this hypercycle:`,
    ...diagnostic.hyperedges.map((edge) => `  ${edge.kind} ${displaySymbol(edge.name)}`),
    `witness: ${diagnostic.vertices.map(displaySymbol).join(" -> ")}`,
    ...formatDecisionLines(diagnostic.decisions),
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatForbiddenPathDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "forbidden_path" }>
): string {
  const displayVertex = collisionAwareDisplay([
    diagnostic.source,
    diagnostic.target,
    ...diagnostic.steps.flatMap((step) => [step.from, step.to])
  ]);
  const displayRelation = collisionAwareDisplay(diagnostic.steps.map((step) => step.relation));
  return [
    "error: forbidden path",
    "",
    `rule ${displaySymbol(diagnostic.rule)} rejects this dependency path:`,
    ...diagnostic.steps.map((step) =>
      step.effect === undefined
        ? `  ${step.kind} ${displayRelation(step.relation)}: ${displayVertex(step.from)} -> ${displayVertex(step.to)}`
        : `  effect ${displayVertex(step.from)}.${functionName(step.relation)} declares ${step.effect}`
    ),
    `witness: ${[diagnostic.source, ...diagnostic.steps.map((step) => step.to)]
      .map(displayVertex)
      .join(" -> ")}`,
    ...formatDecisionLines(diagnostic.decisions),
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

/** The function name of a `Component.fn` key, whose component may be module-qualified. */
function functionName(key: string): string {
  return key.slice(key.lastIndexOf(".") + 1);
}

function collisionAwareDisplay(names: string[]): (name: string) => string {
  const canonicalNamesByLocalName = new Map<string, Set<string>>();
  for (const name of names) {
    const localName = displaySymbol(name);
    const canonicalNames = canonicalNamesByLocalName.get(localName) ?? new Set<string>();
    canonicalNames.add(name);
    canonicalNamesByLocalName.set(localName, canonicalNames);
  }
  return (name) =>
    (canonicalNamesByLocalName.get(displaySymbol(name))?.size ?? 0) > 1
      ? name
      : displaySymbol(name);
}

function formatForbiddenProvidesDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "forbidden_provides" }>
): string {
  const allowed = diagnostic.allowedComponent
    ? ` except ${displaySymbol(diagnostic.allowedComponent)}`
    : "";
  return [
    "error: forbidden provides",
    "",
    `${displaySymbol(diagnostic.provider)} provides ${displaySymbol(diagnostic.target)} via relation ${displaySymbol(diagnostic.hyperedge)}.`,
    `rule ${displaySymbol(diagnostic.rule)} forbids provides ${displaySymbol(diagnostic.target)}${allowed}.`,
    ...formatDecisionLines(diagnostic.decisions),
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatFingerprintMismatchDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "fingerprint_mismatch" }>
): string {
  const actual = diagnostic.actual ?? "missing";
  return [
    "error: stale fingerprint expectation",
    "",
    `relation ${displaySymbol(diagnostic.relation)} expects ${displaySymbol(diagnostic.endpoint)} fingerprint ${diagnostic.provider}.`,
    `expected: ${diagnostic.expected}`,
    `actual: ${actual}`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatCandidatePinFingerprintMismatchDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "candidate_pin_fingerprint_mismatch" }>
): string {
  const actual = diagnostic.actual ?? "missing";
  return [
    "error: stale candidate effect pin",
    "",
    `candidate effect ${displaySymbol(diagnostic.candidateEffect)} pins ${displaySymbol(diagnostic.anchor)} fingerprint ${diagnostic.provider}.`,
    `expected: ${diagnostic.expected}`,
    `actual: ${actual}`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidCandidateEffectDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_candidate_effect" }>
): string {
  return [
    "error: invalid candidate effect",
    "",
    `candidate effect ${diagnostic.name}: ${diagnostic.reason}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatUnsafeEffectsDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "unsafe_effects" }>
): string {
  return [
    "error: unsafe effects missing policy metadata",
    "",
    `${displaySymbol(diagnostic.component)}.${diagnostic.functionName} declares unsafe effects.`,
    `Missing: ${diagnostic.missing.join(", ")}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatMissingRequiredContextDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "missing_required_context" }>
): string {
  return [
    "error: missing required context",
    "",
    `${diagnostic.targetKind} ${displaySymbol(diagnostic.target)} has shape ${displaySymbol(diagnostic.requiredBy)}.`,
    `${displaySymbol(diagnostic.requiredBy)} requires ${diagnostic.requiredContext}.`,
    "",
    "No matching rationale or memory found.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidContextTargetDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_context_target" }>
): string {
  return [
    "error: invalid context target",
    "",
    `${diagnostic.contextKind} ${displaySymbol(diagnostic.name)} applies to ${diagnostic.targetKind} ${displaySymbol(diagnostic.target)},`,
    "but that target is not declared.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatContextTargetMismatchDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "context_target_mismatch" }>
): string {
  return [
    "error: context target mismatch",
    "",
    `${diagnostic.contextKind} ${diagnostic.name} declares ${formatTarget(diagnostic.declaredTarget)},`,
    `but applies_to references ${formatTarget(diagnostic.appliesToTarget)}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatMissingRequiredDescriptionDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "missing_required_description" }>
): string {
  return [
    "error: missing required description",
    "",
    `${diagnostic.targetKind} ${displaySymbol(diagnostic.target)} has shape ${displaySymbol(diagnostic.requiredBy)}.`,
    `${displaySymbol(diagnostic.requiredBy)} requires a description.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function guardedShapeChangeSummary(
  diagnostic: Extract<SemanticDiagnostic, { kind: "guarded_shape_changed" }>
): string {
  if (diagnostic.changeKind === "transform" && diagnostic.changedProperty) {
    return `This change applies the ${diagnostic.changedProperty} transform to the guarded target.`;
  }
  if (diagnostic.changeKind === "property" && diagnostic.changedProperty) {
    return `This change removes ${diagnostic.changedProperty} from the guarded target.`;
  }
  return "This change modifies the guarded target.";
}

function formatGuardedShapeChangedDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "guarded_shape_changed" }>
): string {
  return [
    "error: guarded shape changed",
    "",
    `${diagnostic.targetKind} ${displaySymbol(diagnostic.target)} is protected by ${diagnostic.guardKind} ${displaySymbol(diagnostic.guard)}.`,
    ...formatDecisionLines(diagnostic.decisions),
    guardedShapeChangeSummary(diagnostic),
    "",
    ...formatGuardRequired("keep the protected shape", diagnostic),
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatGuardedSourceChangedDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "guarded_source_changed" }>
): string {
  const guard = `${diagnostic.guardKind} ${displaySymbol(diagnostic.guard)}`;
  const target = `${diagnostic.targetKind} ${displaySymbol(diagnostic.target)}`;
  const enforcingTest = diagnostic.trigger === "enforcing_test";
  return [
    "error: guarded source changed",
    "",
    enforcingTest
      ? `${diagnostic.changedFile} changed. It is a test that enforces ${guard}, which protects ${target}.`
      : `${diagnostic.changedFile} changed. It is the source of ${target}, which is protected by ${guard}.`,
    ...formatDecisionLines(diagnostic.decisions),
    "",
    ...formatGuardRequired(
      enforcingTest
        ? `keep the test checking what the decision says, or leave ${diagnostic.changedFile} unchanged`
        : `keep this behaviour, or leave ${diagnostic.changedFile} unchanged`,
      diagnostic
    ),
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatGuardedFunctionWithoutSourceDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "guarded_function_without_source" }>
): string {
  return [
    "error: guarded function has no source",
    "",
    `fn ${displaySymbol(diagnostic.target)} is protected by ${diagnostic.guardKind} ${displaySymbol(diagnostic.guard)}, but it names no source file, so editing its code cannot fire the guard.`,
    "",
    "Required:",
    diagnostic.restatedBy === undefined
      ? `  add a source line to fn ${displaySymbol(diagnostic.target)} that names the file holding its code.`
      : `  restate the source line in the change entry that rewrites fn ${displaySymbol(diagnostic.target)}, since the entry replaces the whole function (${diagnostic.restatedBy}).`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatUnmatchedPathGlobDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "unmatched_path_glob" }>
): string {
  return [
    "error: unmatched path glob",
    "",
    `${diagnostic.declarationKind} ${displaySymbol(diagnostic.declaration)} names "${diagnostic.glob}", which matches no file in the repository, so it governs nothing.`,
    "Fix the path, or remove it if the files were deleted.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

/**
 * The fix for a guarded change, code first: keep what the decision protects; a
 * reevaluation only records a change that still keeps the decision; dropping
 * the decision is the owner's call.
 */
function formatGuardRequired(
  keep: string,
  diagnostic: Extract<
    SemanticDiagnostic,
    { kind: "guarded_shape_changed" | "guarded_source_changed" }
  >
): string[] {
  const owner = diagnostic.decisions?.[0]?.owner ?? "the decision's owner";
  return [
    "Required:",
    `  ${keep};`,
    `  if the change keeps the decision, add a ${diagnostic.missingReevaluation}, written for this change, whose summary says how;`,
    `  if it drops the decision, stop and ask ${owner}.`
  ];
}

function formatDecisionLines(decisions: readonly DecisionText[] | undefined): string[] {
  return (decisions ?? []).map(formatDecisionLine);
}

function formatInvalidReevaluationDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_reevaluation" }>
): string {
  return [
    "error: invalid reevaluation",
    "",
    `reevaluation ${diagnostic.name} is invalid: ${diagnostic.reason}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatStaleMemoryDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "stale_memory" }>
): string {
  return [
    "error: stale design memory",
    "",
    `${diagnostic.guardKind} ${displaySymbol(diagnostic.guard)} protects ${diagnostic.targetKind} ${displaySymbol(diagnostic.target)}.`,
    `Its review_by date ${diagnostic.reviewBy} is before ${diagnostic.asOf}.`,
    "",
    "Required:",
    "  review the design memory and update review_by, or replace it with a reevaluation.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidReviewByDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_review_by" }>
): string {
  return [
    "error: invalid review_by",
    "",
    `${diagnostic.guardKind} ${displaySymbol(diagnostic.guard)} has review_by ${JSON.stringify(diagnostic.value)}, which is not a YYYY-MM-DD calendar date, so it would never fall due.`,
    'Write the date as YYYY-MM-DD, for example "2026-08-18".',
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidTraitApplicationDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_trait_application" }>
): string {
  const trait = displaySymbol(diagnostic.trait);
  const noun = diagnostic.targetKind === "fn" ? "function" : "component";
  const resource =
    diagnostic.suggestedResource === undefined
      ? "the resource it protects"
      : `resource ${displaySymbol(diagnostic.suggestedResource)}`;
  const example =
    diagnostic.suggestedResource === undefined
      ? `resource Name : ${trait}`
      : `resource ${displaySymbol(diagnostic.suggestedResource)} : ${trait}`;
  return [
    "error: invalid trait application",
    "",
    `${diagnostic.targetKind} ${displaySymbol(diagnostic.target)} has trait ${trait}, but ${trait} ${diagnostic.reason}, so on a ${noun} it constrains nothing.`,
    diagnostic.setsObligations
      ? `Attach it to ${resource} instead (${example}). It also sets obligations for a ${noun}, so split it into two traits.`
      : `Attach it to ${resource} instead (${example}).`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidTraitDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_trait" }>
): string {
  return [
    "error: invalid trait",
    "",
    `trait ${displaySymbol(diagnostic.trait)} is invalid: ${diagnostic.reason}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatFunctionOutsideImplementationDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "function_outside_implementation" }>
): string {
  const component = displaySymbol(diagnostic.component);
  const governed = diagnostic.implementations
    .map(
      (implementation) =>
        `${displaySymbol(implementation.name)} (${implementation.globs.map((glob) => `"${glob}"`).join(", ")})`
    )
    .join(", ");
  const owners = diagnostic.otherImplementations.map(
    (implementation) =>
      `${displaySymbol(implementation.component)} (${displaySymbol(implementation.name)})`
  );
  const fix =
    owners.length === 0
      ? `Declare the function under the component whose code is in that file, or fix its source path. If the file is ${component}'s code, add it to the paths of an implementation that conforms to ${component}.`
      : `${diagnostic.source} is the code of ${owners.join(", ")}. Declare the function there, or fix its source path.`;
  return [
    "error: function outside its implementation",
    "",
    `fn ${component}.${diagnostic.functionName} names source ${diagnostic.source}, which matches none of the paths of ${component}'s implementations.`,
    `${component}'s code is in ${governed}, so a function in another file cannot use ${component}'s grants.`,
    fix,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidRelationDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_relation" }>
): string {
  return [
    "error: invalid relation",
    "",
    `relation ${diagnostic.name} is invalid: ${diagnostic.reason}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidRequireContextDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_require_context" }>
): string {
  return [
    "error: invalid require_context",
    "",
    `trait ${displaySymbol(diagnostic.trait)} require_context ${diagnostic.contextType}<${diagnostic.typeParam}> is invalid: ${diagnostic.reason}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatInvalidImplementationDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "invalid_implementation" }>
): string {
  return [
    "error: invalid implementation",
    "",
    `implementation ${displaySymbol(diagnostic.name)} is invalid: ${diagnostic.reason}.`,
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatMissingCitedPathDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "missing_cited_path" }>
): string {
  return [
    "error: missing cited path",
    "",
    `${diagnostic.path} is cited by the model but is not in the repository.`,
    "Update the citation to the file's new path, or remove it if the file is gone.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatRuleLooseningDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "rule_loosening" }>
): string {
  const silenced = diagnostic.silenced.map((item) => indent(formatDiagnostic(item))).join("\n\n");
  if (diagnostic.reading !== undefined) {
    const rules = [
      ...new Set(
        diagnostic.silenced.flatMap((item) => ("rule" in item && item.rule ? [item.rule] : []))
      )
    ]
      .map((rule) => `rule ${displaySymbol(rule)}`)
      .join(", ");
    return [
      "error: rule loosening",
      "",
      `This change ${diagnostic.edit}.`,
      `${capitalize(diagnostic.reading)}, it breaks ${rules}:`,
      "",
      silenced,
      "",
      "Path, provider, and cycle rules do not follow a custom kind. If the code still has this dependency, keep the kind the base recorded and change the code so the rule holds. If the relation no longer stands for a dependency, ask the rule's owner to accept the change and record their reason as your CI requires.",
      formatCausedBy(diagnostic.causedBy)
    ].join("\n");
  }
  return [
    "error: rule loosening",
    "",
    `This change ${diagnostic.edit}.`,
    "With the base version restored, the check fails:",
    "",
    silenced,
    "",
    "Restore the base version and change the code. If the owner asked for this loosening, record their reason as your CI requires.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatDecisionEditDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "decision_edit" }>
): string {
  return [
    "error: decision edit",
    "",
    `This change ${diagnostic.edit}.`,
    ...diagnostic.details,
    ...formatDecisionLines(diagnostic.decisions),
    "",
    "Restore the base version and change the code. If the decision's owner asked for this edit, record their reason as your CI requires.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function capitalize(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

function indent(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.length === 0 ? line : `  ${line}`))
    .join("\n");
}

function formatStaleAttestationDiagnostic(
  diagnostic: Extract<SemanticDiagnostic, { kind: "stale_attestation" }>
): string {
  return [
    "warning: stale attestation",
    "",
    `attest ${diagnostic.attestationKind} for ${diagnostic.path} is unchanged from the base model, so it no longer satisfies coverage or bindings.`,
    "Remove it with `shp attest prune`; git history keeps the decision.",
    formatCausedBy(diagnostic.causedBy)
  ].join("\n");
}

function formatCausedBy(causedBy: string[]): string {
  const lines = causedBy.filter((line) => line.length > 0);
  if (lines.length === 0) {
    return "";
  }
  return ["", "caused by:", ...lines.map((line) => `  - ${line}`)].join("\n");
}

function formatLocation(filePath: string, line?: number, column?: number): string {
  if (line === undefined) {
    return `${filePath}:`;
  }
  if (column === undefined) {
    return `${filePath}:${line}:`;
  }
  return `${filePath}:${line}:${column}:`;
}
