// Checker data model: the effective-model and fact/diagnostic shapes the rest
// of the checker reads and writes. This module is deliberately behavior-free —
// it defines data shapes only. Lowering, rules, diagnostics, and query output
// all import their types from here so there is a single source of truth for the
// model and no behavioral module owns the shared vocabulary.
import type {
  AddFunctionChange,
  FunctionSummary,
  ModifyFunctionChange,
  ShapeModule,
  TargetKind
} from "../language/generated/ast.ts";
import type { SourceRelationHint } from "../analyzer-bindings.ts";
import type { AnalyzerHint } from "../analyzer-types.ts";
import type { ContextKind, TraitTypeParameter } from "../prelude.ts";
import type { ParseDiagnostic } from "../parser.ts";
import type { ChangeTrigger, Provenance, ShapeTarget } from "../shape-domain.ts";
import type { ModuleReferenceResolution } from "../module-resolution.ts";
import type { IsoDateString } from "./iso-date.ts";

export type { ChangeTrigger, Provenance, ShapeTarget } from "../shape-domain.ts";

export type SemanticDiagnostic =
  | {
      kind: "final_forbidden_effect";
      component: string;
      functionName: string;
      effect: string;
      target: string;
      trait: string;
      /** The rule that declares the final forbid, when a rule rather than a trait does. */
      rule?: string;
      evidence?: string;
      /** The recorded decisions behind the rule or resource, filled in after the checks run. */
      decisions?: DecisionText[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "forbidden_effect_in_source";
      /** The changed source file, repository-relative. */
      sourcePath: string;
      line: number;
      effect: string;
      /** The protected resource the target names. */
      target: string;
      /** The table or model name as the source writes it. */
      sourceTarget: string;
      /** Whether the source target matched a `storage` value or the resource name. */
      matchedBy: "storage" | "name";
      trait: string;
      /** The rule that declares the final forbid, when a rule rather than a trait does. */
      rule?: string;
      /** The source text the analyzer matched. */
      evidence: string;
      /** The recorded decisions behind the rule or resource, filled in after the checks run. */
      decisions?: DecisionText[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "ungoverned_changed_files";
      /** How many changed files outside `.shape` the list names. */
      changedFileCount: number;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "missing_grant";
      component: string;
      functionName: string;
      effect: string;
      target: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "unknown_effects";
      component: string;
      functionName: string;
      severity: "error" | "warning";
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "unknown_name";
      nameKind: "resource" | "component" | "trait" | "relation_endpoint";
      name: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "ambiguous_name";
      nameKind: DeclarationKind | "relation_endpoint";
      name: string;
      matches: string[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "invalid_rule";
      rule: string;
      reason: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "duplicate_declaration";
      declarationKind:
        | "resource"
        | "component"
        | "trait"
        | "relation"
        | "candidate_effect"
        | "binding"
        | "rationale"
        | "memory"
        | "reevaluation"
        | "fn";
      name: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      /** A trait named after a prelude trait that drops one of its final forbids. */
      kind: "weakened_prelude_trait";
      trait: string;
      preludeTrait: string;
      /** The prelude's final forbids the trait does not restate, as `Effect<T>`. */
      missing: string[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      /** A change entry the checker refuses to apply. */
      kind: "invalid_change";
      change: string;
      reason: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      /** Two or more change entries name one target, so none of them is applied. */
      kind: "conflicting_change";
      /** The declaration kind the entries change: fn, component, trait, rule, and so on. */
      targetKind: string;
      target: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      /** A declaration a generated AST module may not hold; it is not applied. */
      kind: "invalid_generated_declaration";
      module: string;
      declaration: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "duplicate_fingerprint";
      resource: string;
      provider: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "missing_shape_update";
      changedFile: string;
      implementation: string;
      glob: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "missing_bound_docs_change";
      binding: string;
      changedFile: string;
      requiredPaths: string[];
      attestationKinds: string[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "forbidden_hypercycle";
      rule: string;
      vertices: string[];
      hyperedges: { name: string; kind: string }[];
      /** The recorded decisions behind the rule or resource, filled in after the checks run. */
      decisions?: DecisionText[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "forbidden_path";
      rule: string;
      source: string;
      target: string;
      kinds: string[];
      /**
       * The witness steps in order. A step of kind `effect` comes from a
       * function's declared effect rather than a relation: `relation` names the
       * function as `Component.fn`, and `effect` the effect it declares.
       */
      steps: { from: string; to: string; relation: string; kind: string; effect?: string }[];
      /** The recorded decisions behind the rule or resource, filled in after the checks run. */
      decisions?: DecisionText[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "forbidden_provides";
      rule: string;
      provider: string;
      target: string;
      hyperedge: string;
      allowedComponent?: string;
      /** The recorded decisions behind the rule or resource, filled in after the checks run. */
      decisions?: DecisionText[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "fingerprint_mismatch";
      relation: string;
      endpoint: string;
      provider: string;
      expected: string;
      actual?: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "candidate_pin_fingerprint_mismatch";
      candidateEffect: string;
      anchor: string;
      provider: string;
      expected: string;
      actual?: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "invalid_candidate_effect";
      name: string;
      reason: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "unsafe_effects";
      component: string;
      functionName: string;
      missing: string[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "missing_required_context";
      targetKind: TargetKind;
      target: string;
      requiredContext: string;
      requiredBy: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "invalid_context_target";
      contextKind: ContextKind;
      name: string;
      targetKind: TargetKind;
      target: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "context_target_mismatch";
      contextKind: ContextKind;
      name: string;
      declaredTarget: ShapeTarget;
      appliesToTarget: ShapeTarget;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "missing_required_description";
      targetKind: TargetKind;
      target: string;
      requiredBy: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "guarded_shape_changed";
      guardKind: ContextKind;
      guard: string;
      targetKind: TargetKind;
      target: string;
      changedProperty?: string;
      changeKind?: "property" | "transform";
      missingReevaluation: string;
      /** The guarding rationale or memory, filled in after the checks run. */
      decisions?: DecisionText[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "guarded_source_changed";
      guardKind: ContextKind;
      guard: string;
      targetKind: TargetKind;
      target: string;
      changedFile: string;
      /**
       * What ties the changed file to the guard: the guarded function's
       * `source` (at the head or the base), or an `enforced_by` test.
       */
      trigger: "source" | "enforcing_test";
      missingReevaluation: string;
      /** The guarding rationale or memory, filled in after the checks run. */
      decisions?: DecisionText[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "guarded_function_without_source";
      guardKind: ContextKind;
      guard: string;
      target: string;
      /** The change entry that restated the function without a `source`, when one did. */
      restatedBy?: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "unmatched_path_glob";
      /** `implementation` or `binding`. */
      declarationKind: string;
      declaration: string;
      glob: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "invalid_reevaluation";
      name: string;
      reason: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      /** A `review_by` value that is not a `YYYY-MM-DD` calendar date. */
      kind: "invalid_review_by";
      guardKind: ContextKind;
      guard: string;
      /** The value as written. */
      value: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      /**
       * A trait that constrains resources, through a final forbid or a
       * `Resource`-bound type parameter, attached to a component or a function,
       * where it constrains nothing.
       */
      kind: "invalid_trait_application";
      trait: string;
      targetKind: "component" | "fn";
      target: string;
      /** Why the trait applies only to resources, completing "trait T ...". */
      reason: string;
      /** A resource the target owns, to name in the fix, when it owns one. */
      suggestedResource?: string;
      /** Whether the trait also requires context of a target of this kind. */
      setsObligations: boolean;
      filePath?: string;
      causedBy: string[];
    }
  | {
      /** A trait declaration that cannot take effect as written. */
      kind: "invalid_trait";
      trait: string;
      reason: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      /**
       * A function whose `source` lies outside every implementation that
       * conforms to its component, so it may borrow the component's grants.
       */
      kind: "function_outside_implementation";
      component: string;
      functionName: string;
      source: string;
      /** The implementations that conform to the component, each with its path globs. */
      implementations: { name: string; globs: string[] }[];
      /** Implementations of other components whose paths match the source. */
      otherImplementations: { name: string; component: string }[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "stale_memory";
      guardKind: ContextKind;
      guard: string;
      targetKind: TargetKind;
      target: string;
      reviewBy: string;
      asOf: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "invalid_relation";
      name: string;
      reason: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "invalid_require_context";
      trait: string;
      contextType: string;
      typeParam: string;
      reason: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "invalid_implementation";
      name: string;
      reason: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "stale_attestation";
      attestationKind: string;
      path: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "missing_cited_path";
      path: string;
      filePath?: string;
      causedBy: string[];
    }
  | {
      kind: "rule_loosening";
      /** What the change did to the rule, completing "This change ...". */
      edit: string;
      /**
       * For a relation the change gives a custom kind: how it was read to find
       * the silenced errors, as "read as provides". Absent when the edit was
       * reverted to its base version.
       */
      reading?: string;
      /** The errors the model reports once that edit is reverted to the base. */
      silenced: SemanticDiagnostic[];
      filePath?: string;
      causedBy: string[];
    }
  | {
      /** A change to a recorded decision relative to the base model. */
      kind: "decision_edit";
      /** What the change did, completing "This change ..."; ends with the declaration's name. */
      edit: string;
      /** The base and head versions of what changed, one indented line each. */
      details: string[];
      /** The rationales and memories behind the edited rule or resource, as the base records them. */
      decisions?: DecisionText[];
      filePath?: string;
      causedBy: string[];
    };

/**
 * What a recorded decision says and who owns it, as a diagnostic quotes it: the
 * rationale or memory's name, its `why` (rationales only), its owner, and its
 * summary.
 */
export type DecisionText = {
  kind: ContextKind;
  name: string;
  why?: string;
  owner?: string;
  summary?: string;
};

export type ShapeDiagnostic = ParseDiagnostic | SemanticDiagnostic;

export type CheckResult = {
  ok: boolean;
  exitCode: 0 | 1 | 2;
  diagnostics: ShapeDiagnostic[];
  facts?: Fact[];
  /**
   * With `checkLoosening`: decision changes relative to the base that are
   * reported but do not fail the check, such as added grants, rules, and
   * reevaluations, and moved review dates. One sorted line each.
   */
  decisionChanges?: string[];
};

export type CheckOptions = {
  /**
   * Treat `effects unknown` as a non-fatal warning for draft validation.
   * Every other parse and semantic diagnostic remains blocking.
   */
  allowUnknownEffects?: boolean;
  /**
   * The model at the change's comparison base, such as the merge base of a pull
   * request. When set, an attestation satisfies coverage or bindings only if no
   * attestation with the same kind, path, and reason exists in the base, and
   * attestations identical to the base are reported as stale warnings. When
   * absent, an attestation counts when its declaring `.shape` file is in the
   * changed-file input.
   */
  baseModules?: ShapeModule[] | CheckModuleInput[];
  /**
   * Requires `baseModules`. Reverts each edit to the rule layer (traits, rules,
   * design memory, rationale, implementations, bindings, roles, policies, the
   * trait lists on resources, components, and functions, and resource storage)
   * to its base version and
   * checks again; an edit that silences an error is reported as
   * `rule_loosening`. It also compares the lowered base and head models and
   * reports every removed or narrowed rule, lost final forbid, and rewritten
   * rationale or memory as `decision_edit`, and lists the other decision
   * changes in `CheckResult.decisionChanges`. Full and incremental checks
   * use the same comparison.
   */
  checkLoosening?: boolean;
  /**
   * With `checkLoosening`, compare decision edits only for the base files at
   * the paths of the checked modules. For a check of named files, so the
   * decisions in a base file the check does not name are not reported as
   * removed. Attestations are still compared against every base module.
   */
  compareHeadFilesOnly?: boolean;
  changedFiles?: string[];
  /**
   * The entries of `changedFiles` that no longer exist in the working tree. With
   * a base model, coverage treats a governed path in this list as moved when a
   * function whose `source` named it at the base now names another changed
   * path; a path that still exists needs its own Shape update or attestation.
   */
  deletedFiles?: string[];
  enforceBindings?: boolean;
  includeFacts?: boolean;
  /**
   * Every file in the repository, relative to `repoRoot`. When set, each source
   * and evidence path the model cites (attestation sources excepted) must be in
   * this list, so a renamed or deleted file cannot leave a dangling citation.
   */
  repositoryFiles?: string[];
  /**
   * Destructive-operation hints the analyzer found in the changed source files,
   * as `shp check --check-source-effects` passes them. A hint whose static target
   * names a resource, by its `storage` value or its name, is reported as
   * `forbidden_effect_in_source` when a final forbid on that resource rules out
   * the hint's effect, whatever the model says about the code. The checker never
   * opens source files; the caller analyzes them and passes the hints here.
   */
  sourceEffectHints?: AnalyzerHint[];
  /** Direct calls and HTTP registrations observed in changed JS/TS. Only used by graph rules. */
  sourceRelationHints?: SourceRelationHint[];
  /**
   * Repository root used to normalize absolute changed-file and provenance
   * paths before coverage and binding matching. Defaults to the current working
   * directory.
   */
  repoRoot?: string;
  /**
   * When set to an ISO `YYYY-MM-DD` date, design memory whose `review_by` is
   * strictly before this date is reported as stale. Absent disables freshness
   * checking. The checker never reads the system clock; callers inject the date
   * so checking stays deterministic.
   */
  freshnessDate?: IsoDateString;
};

export type NormalizedCheckOptions = CheckOptions & {
  repoRoot: string;
  /** Present only when `baseModules` is set. */
  base?: BaseModel;
};

/** What checks need from the base model, derived once from `baseModules`. */
export type BaseModel = {
  /** Identity keys of every attestation in the base. */
  attestationKeys: ReadonlySet<string>;
  /** Each base `.shape` file's source with its attestations removed. */
  attestationFreeTexts: ReadonlyMap<string, string>;
  /** Every base reevaluation's summary, as `reevaluationSummaryKey` values. */
  reevaluationSummaries: ReadonlySet<string>;
  /** `kind:name` of every rationale and memory in the base. */
  contextKeys: ReadonlySet<string>;
  /** Each authored base function's `source` path, keyed by `Component.fn`. */
  functionSources: ReadonlyMap<string, BasePath>;
  /** Every trait in the base, prelude traits included. */
  traitNames: ReadonlySet<string>;
  /** Identity of every `change` entry in the base that emitted a change event. */
  changeEntryKeys: ReadonlySet<string>;
  /** Each base rationale or memory's `enforced_by` paths, keyed by `kind:name`. */
  enforcedBy: ReadonlyMap<string, readonly BasePath[]>;
};

/** A repository path a base declaration names, with the `.shape` file that declares it. */
export type BasePath = { path: string; declaredIn: string };

export type Fact =
  | { kind: "resource"; name: string; provenance: Provenance }
  | { kind: "resource_trait"; resource: string; trait: string; provenance: Provenance }
  | {
      kind: "resource_fingerprint";
      resource: string;
      provider: string;
      value: string;
      provenance: Provenance;
    }
  | {
      kind: "trait_final_forbid";
      trait: string;
      effect: string;
      target: string;
      provenance: Provenance;
    }
  | { kind: "component"; name: string; provenance: Provenance }
  | { kind: "owns"; component: string; resource: string; provenance: Provenance }
  | { kind: "grants"; component: string; effect: string; target: string; provenance: Provenance }
  | {
      kind: "hyperedge";
      name: string;
      relationKind: string;
      ordered: boolean;
      provenance: Provenance;
    }
  | {
      kind: "hyperedge_member";
      hyperedge: string;
      endpoint: string;
      index: number;
      role?: string;
      provenance: Provenance;
    }
  | {
      kind: "hyperedge_fingerprint_expectation";
      hyperedge: string;
      endpoint: string;
      provider: string;
      value: string;
      provenance: Provenance;
    }
  | { kind: "function"; component: string; name: string; provenance: Provenance }
  | {
      kind: "effect";
      component: string;
      functionName: string;
      effect: string;
      target: string;
      provenance: Provenance;
    }
  | { kind: "effect_unknown"; component: string; functionName: string; provenance: Provenance }
  | {
      kind: "candidate_effect";
      name: string;
      functionTarget: string;
      effect: string;
      target: string;
      source?: SourceRefInfo;
      confidence?: string;
      anchor?: string;
      fingerprintProvider?: string;
      fingerprintValue?: string;
      provenance: Provenance;
    }
  | {
      kind: "shape_trait";
      targetKind: TargetKind;
      target: string;
      trait: string;
      provenance: Provenance;
    }
  | {
      kind: "description";
      targetKind: TargetKind;
      target: string;
      required: boolean;
      summary: string;
      provenance: Provenance;
    }
  | {
      kind: "context_required";
      targetKind: TargetKind;
      target: string;
      contextType: string;
      requiredBy: string;
      provenance: Provenance;
    }
  | {
      kind: "rationale";
      name: string;
      contextType: string;
      targetKind: TargetKind;
      target: string;
      provenance: Provenance;
    }
  | {
      kind: "memory";
      name: string;
      contextType: string;
      targetKind: TargetKind;
      target: string;
      provenance: Provenance;
    }
  | {
      kind: "reevaluation";
      name: string;
      satisfiesKind: ContextKind;
      satisfies: string;
      provenance: Provenance;
    }
  | {
      kind: "protected_shape";
      guardKind: ContextKind;
      guard: string;
      targetKind: TargetKind;
      target: string;
      propertyKind: string;
      propertyValue: string;
      provenance: Provenance;
    }
  | {
      kind: "guard_requires_reevaluation";
      guardKind: ContextKind;
      guard: string;
      targetKind: TargetKind;
      target: string;
      provenance: Provenance;
    }
  | { kind: "implementation"; name: string; provenance: Provenance }
  | { kind: "implementation_path"; implementation: string; glob: string; provenance: Provenance }
  | { kind: "conforms_to"; implementation: string; component: string; provenance: Provenance }
  | { kind: "binding"; name: string; provenance: Provenance }
  | { kind: "binding_when_changed"; binding: string; glob: string; provenance: Provenance }
  | { kind: "binding_require_changed"; binding: string; glob: string; provenance: Provenance }
  | { kind: "binding_allow_attest"; binding: string; kindName: string; provenance: Provenance }
  | { kind: "shape_update_for"; path: string; provenance: Provenance }
  | { kind: "attestation"; kindName: string; path: string; reason: string; provenance: Provenance }
  | { kind: "rule"; name: string; provenance: Provenance };

export type CheckModuleOrigin = "authored" | "generated_ast";

export type CheckModuleInput = {
  module: ShapeModule;
  filePath?: string;
  origin?: CheckModuleOrigin;
};

export type ModuleInfo = {
  name: string;
  imports: string[];
  filePath?: string;
  generatedAst: boolean;
};

export type LoweringContext = ModuleInfo;

export type DeclarationKind =
  | "resource"
  | "component"
  | "trait"
  | "relation"
  | "candidate_effect"
  | "implementation"
  | "binding"
  | "rationale"
  | "memory"
  | "reevaluation"
  | "rule";

export type DeclarationIndex = Record<DeclarationKind, Map<string, Set<string>>>;

export type ResolutionResult = ModuleReferenceResolution;

export type TermInfo = {
  name: string;
  target?: string;
};

export type EffectEntryInfo = {
  term: TermInfo;
  evidence?: SourceRefInfo;
  provenance: Provenance;
};

export type EffectSummaryInfo =
  | {
      kind: "complete";
      entries: EffectEntryInfo[];
    }
  | {
      kind: "unknown";
    };

export type DescriptionInfo = {
  required: boolean;
  summary: string;
  provenance: Provenance;
};

export type ProtectedProperty = {
  kind: string;
  value: string;
  // For `protects shape <trait>`, the trait name resolved into the same key
  // space as classifier and `shape_trait_removed` events (module-qualified
  // where applicable), so property-level guard matching can compare like for
  // like. Undefined for non-shape properties; free-form `shape` labels resolve
  // to a name that matches no declared trait and so stay coarse.
  resolvedValue?: string;
  provenance: Provenance;
};

export type GuardInfo = {
  requirement: string;
  provenance: Provenance;
};

export type TransformGuardInfo = {
  label: string;
  provenance: Provenance;
};

export type PolicyInfo = {
  name: string;
  requiresApprover: boolean;
  provenance: Provenance;
};

/**
 * A context obligation a trait imposes on its bearer. Built-in obligations are
 * seeded onto prelude traits with a "standard prelude" provenance; user traits
 * populate these from their `require_context` members. Storing them on the
 * trait (rather than a global sidecar) means obligations follow the trait
 * through declare/modify/remove, and a same-named user trait shadows a built-in
 * simply by replacing the trait entry — no merge or scrub special-case.
 */
export type TraitContextRequirement = {
  targetKind: TargetKind;
  contextType: string;
  satisfiedBy: ContextKind[];
  requiresDescription: boolean;
  provenance: Provenance;
};

/** A trait context requirement resolved against a bearer, tagged with the
 *  owning trait name for diagnostics. */
export type ContextRequirement = TraitContextRequirement & { trait: string };

export type RationaleInfo = {
  name: string;
  contextType: string;
  target: ShapeTarget;
  appliesTo?: ShapeTarget;
  why?: string;
  summary?: string;
  owner?: string;
  reviewBy?: string;
  protects: ProtectedProperty[];
  guards: GuardInfo[];
  forbiddenTransforms: TransformGuardInfo[];
  evidence: SourceRefInfo[];
  /** `enforced_by` tests: editing one fires the context's reevaluation guard. */
  enforcedBy: SourceRefInfo[];
  provenance: Provenance;
};

export type MemoryInfo = {
  name: string;
  contextType: string;
  target: ShapeTarget;
  appliesTo?: ShapeTarget;
  status?: string;
  confidence?: string;
  summary?: string;
  owner?: string;
  reviewBy?: string;
  sensitive: boolean;
  protects: ProtectedProperty[];
  guards: GuardInfo[];
  forbiddenTransforms: TransformGuardInfo[];
  observed: SourceRefInfo[];
  evidence: SourceRefInfo[];
  /** `enforced_by` tests: editing one fires the context's reevaluation guard. */
  enforcedBy: SourceRefInfo[];
  provenance: Provenance;
};

export type ContextObjectInfo = {
  name: string;
  contextType: string;
  target: ShapeTarget;
  appliesTo?: ShapeTarget;
  summary?: string;
  owner?: string;
  reviewBy?: string;
  protects: ProtectedProperty[];
  guards: GuardInfo[];
  forbiddenTransforms: TransformGuardInfo[];
  evidence: SourceRefInfo[];
  enforcedBy: SourceRefInfo[];
  provenance: Provenance;
};

export type ReevaluationInfo = {
  name: string;
  satisfiesKind?: ContextKind;
  satisfiesName?: string;
  outcome?: string;
  summary?: string;
  evidence: SourceRefInfo[];
  reviewer?: string;
  approver?: string;
  decidedOn?: string;
  provenance: Provenance;
};

// Observed changes use the ChangeTrigger shape from shape-domain.ts that
// memory-guards matches against; the checker emits them while lowering `change`
// declarations. `entryKey` identifies the change entry that emitted the event,
// so a guard can tell an entry carried over from the base from one this change
// adds.
export type ChangeEvent = ChangeTrigger & { entryKey: string };

export type FunctionInfo = {
  component: string;
  name: string;
  source?: SourceRefInfo;
  unsafe: boolean;
  effects: EffectSummaryInfo;
  requires: TermInfo[];
  reason?: string;
  expires?: string;
  shapeTraits: Map<string, Provenance>;
  description?: DescriptionInfo;
  generatedAstCandidate: boolean;
  provenance: Provenance;
};

export type ResourceInfo = {
  name: string;
  traits: Map<string, Provenance>;
  fingerprints: Map<string, FingerprintInfo>;
  /** The resource's `storage` declarations, such as `postgres.table("revisions")`. */
  storage: FingerprintInfo[];
  generatedAstCandidate: boolean;
  provenance: Provenance;
};

export type FingerprintInfo = {
  provider: string;
  value: string;
  provenance: Provenance;
};

export type TraitInfo = {
  name: string;
  typeParams: TraitTypeParameter[];
  finalForbids: FinalForbidPattern[];
  contextRequirements: TraitContextRequirement[];
  provenance: Provenance;
};

export type FinalForbidPattern = {
  effect: string;
  target?: string;
  targetBinding: "omitted" | "generic" | "concrete" | "ambiguous";
  final: boolean;
  provenance: Provenance;
};

export type ComponentInfo = {
  name: string;
  classifiers: Map<string, Provenance>;
  grants: Map<string, Provenance>;
  owns: Map<string, Provenance>;
  functions: Map<string, FunctionInfo>;
  generatedAstCandidate: boolean;
  provenance: Provenance;
};

export type ImplementationInfo = {
  name: string;
  paths: { glob: string; provenance: Provenance }[];
  conformsTo?: string;
  onChangeRequirement?: string;
  provenance: Provenance;
};

export type BindingInfo = {
  name: string;
  whenChanged: { glob: string; provenance: Provenance }[];
  requireChanged: { glob: string; provenance: Provenance }[];
  allowAttestations: { kind: string; provenance: Provenance }[];
  provenance: Provenance;
};

export type RuleInfo = {
  name: string;
  whenHas: {
    subject: string;
    trait: string;
    traitResolution: ResolutionResult["kind"];
    provenance: Provenance;
  }[];
  finalForbidSubject?: string;
  forbidEffects: FinalForbidPattern[];
  forbidProvides: {
    target: string;
    except?: string;
    provenance: Provenance;
  }[];
  forbidHypercycles: {
    kinds: string[];
    provenance: Provenance;
  }[];
  forbidPaths: {
    source: string;
    sourceResolution: ResolutionResult["kind"];
    target: string;
    targetResolution: ResolutionResult["kind"];
    kinds: string[];
    provenance: Provenance;
  }[];
  provenance: Provenance;
};

export type SourceRefInfo = {
  language: string;
  path: string;
};

export type HyperedgeMember = {
  endpoint: string;
  index: number;
  role?: string;
};

export type HyperedgeInfo = {
  name: string;
  kind: string;
  ordered: boolean;
  members: HyperedgeMember[];
  fingerprintExpectations: FingerprintExpectationInfo[];
  summary?: string;
  provenance: Provenance;
};

export type FingerprintExpectationInfo = {
  endpoint: string;
  provider: string;
  value: string;
  provenance: Provenance;
};

export type Hypergraph = {
  edges: Map<string, HyperedgeInfo>;
  /** vertex name -> hyperedge names incident to that vertex */
  incidence: Map<string, string[]>;
};

export type Model = {
  modules: Map<string, ModuleInfo>;
  /**
   * Each input file's source with its attestations removed, by file path. Kept
   * per file because module names are optional and may repeat. A module built
   * in code has no source text and no entry.
   */
  attestationFreeTexts: Map<string, string>;
  declarations: DeclarationIndex;
  resources: Map<string, ResourceInfo>;
  traits: Map<string, TraitInfo>;
  components: Map<string, ComponentInfo>;
  hypergraph: Hypergraph;
  candidateEffects: Map<string, CandidateEffectInfo>;
  implementations: ImplementationInfo[];
  bindings: Map<string, BindingInfo>;
  rules: RuleInfo[];
  rationales: Map<string, RationaleInfo>;
  memories: Map<string, MemoryInfo>;
  reevaluations: Map<string, ReevaluationInfo>;
  roles: Map<string, Provenance>;
  policies: Map<string, PolicyInfo>;
  attestations: { kind: string; path: string; reason: string; provenance: Provenance }[];
  shapeUpdatePaths: Map<string, Provenance[]>;
  changeEvents: ChangeEvent[];
  /**
   * Each change entry that modified or removed a declaration, by the
   * declaration's kind and resolved name, so a report about an edited
   * declaration can name the entry that edited it.
   */
  changeEntries: { kind: string; name: string; provenance: Provenance }[];
  facts: Fact[];
  diagnostics: SemanticDiagnostic[];
};

export type CandidateEffectInfo = {
  name: string;
  functionTarget?: string;
  term?: TermInfo;
  source?: SourceRefInfo;
  confidence?: string;
  anchor?: string;
  fingerprintProvider?: string;
  fingerprintValue?: string;
  provenance: Provenance;
};

export type FunctionAst = FunctionSummary | AddFunctionChange | ModifyFunctionChange;

export type ChangedFileContext = {
  files: string[];
  set: Set<string>;
};

export type AttestationInfo = Model["attestations"][number];
