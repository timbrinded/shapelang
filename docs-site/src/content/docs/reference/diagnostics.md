---
title: Diagnostics
description: Every diagnostic that shp prints, with its kind code, the command that emits it, real output, cause, and fix.
---

This page lists every diagnostic the checker emits: one parse diagnostic and 44 semantic ones. Each entry is headed by the exact first line that `shp` prints, so pasting that line into page search finds its entry. Where the title varies, the heading uses a placeholder such as `<kind>`, and the entry lists every printed value.

In the index, `check` stands for every command that runs the semantic checks: `shp check`, `shp coverage`, and the language server (`shp lsp`). `shp obligations` also lists five of them without failing: `missing required context`, `missing required description`, `guarded shape changed`, `invalid reevaluation`, and `stale design memory`.

| Printed title | Kind | Emitted by | Group |
| --- | --- | --- | --- |
| [`error: parse error`](#error-parse-error) | `parse` | `shp check`, `coverage`, `explain`, `graph`, `memory`, `obligations`, `inspect`, and `analyze --shape-files` | [Parse and names](#parse-and-names) |
| [`error: unknown <kind>`](#error-unknown-kind) | `unknown_name` | `check` | [Parse and names](#parse-and-names) |
| [`error: ambiguous <kind>`](#error-ambiguous-kind) | `ambiguous_name` | `check` | [Parse and names](#parse-and-names) |
| [`error: duplicate <kind>`](#error-duplicate-kind) | `duplicate_declaration` | `check` | [Parse and names](#parse-and-names) |
| [`error: invalid implementation`](#error-invalid-implementation) | `invalid_implementation` | `check` | [Parse and names](#parse-and-names) |
| [`error: invalid change`](#error-invalid-change) | `invalid_change` | `check` | [Parse and names](#parse-and-names) |
| [`error: conflicting change`](#error-conflicting-change) | `conflicting_change` | `check` | [Parse and names](#parse-and-names) |
| [`error: forbidden effect`](#error-forbidden-effect) | `final_forbidden_effect` | `check` | [Effects and grants](#effects-and-grants) |
| [`error: weakened prelude trait`](#error-weakened-prelude-trait) | `weakened_prelude_trait` | `check` | [Effects and grants](#effects-and-grants) |
| [`error: invalid trait`](#error-invalid-trait) | `invalid_trait` | `check` | [Effects and grants](#effects-and-grants) |
| [`error: invalid trait application`](#error-invalid-trait-application) | `invalid_trait_application` | `check` | [Effects and grants](#effects-and-grants) |
| [`error: missing grant`](#error-missing-grant) | `missing_grant` | `check` | [Effects and grants](#effects-and-grants) |
| [`error: function outside its implementation`](#error-function-outside-its-implementation) | `function_outside_implementation` | `check` | [Effects and grants](#effects-and-grants) |
| [`error: unknown effects`](#error-unknown-effects) | `unknown_effects` | `check`; a warning under `--allow-unknown-effects` | [Effects and grants](#effects-and-grants) |
| [`error: unsafe effects missing policy metadata`](#error-unsafe-effects-missing-policy-metadata) | `unsafe_effects` | `check` | [Effects and grants](#effects-and-grants) |
| [`error: invalid relation`](#error-invalid-relation) | `invalid_relation` | `check` | [Relations and rules](#relations-and-rules) |
| [`error: invalid rule`](#error-invalid-rule) | `invalid_rule` | `check` | [Relations and rules](#relations-and-rules) |
| [`error: forbidden path`](#error-forbidden-path) | `forbidden_path` | `check` | [Relations and rules](#relations-and-rules) |
| [`error: forbidden hypercycle`](#error-forbidden-hypercycle) | `forbidden_hypercycle` | `check` | [Relations and rules](#relations-and-rules) |
| [`error: forbidden provides`](#error-forbidden-provides) | `forbidden_provides` | `check` | [Relations and rules](#relations-and-rules) |
| [`error: duplicate fingerprint`](#error-duplicate-fingerprint) | `duplicate_fingerprint` | `check` | [Fingerprints and AST candidates](#fingerprints-and-ast-candidates) |
| [`error: stale fingerprint expectation`](#error-stale-fingerprint-expectation) | `fingerprint_mismatch` | `check` | [Fingerprints and AST candidates](#fingerprints-and-ast-candidates) |
| [`error: stale candidate effect pin`](#error-stale-candidate-effect-pin) | `candidate_pin_fingerprint_mismatch` | `check` | [Fingerprints and AST candidates](#fingerprints-and-ast-candidates) |
| [`error: invalid candidate effect`](#error-invalid-candidate-effect) | `invalid_candidate_effect` | `check` | [Fingerprints and AST candidates](#fingerprints-and-ast-candidates) |
| [`error: invalid generated declaration`](#error-invalid-generated-declaration) | `invalid_generated_declaration` | `check` | [Fingerprints and AST candidates](#fingerprints-and-ast-candidates) |
| [`error: governed source changed without current Shape update`](#error-governed-source-changed-without-current-shape-update) | `missing_shape_update` | `shp check --changed-files`, `shp coverage` | [Change sets](#change-sets) |
| [`error: bound docs change missing`](#error-bound-docs-change-missing) | `missing_bound_docs_change` | `shp check --changed-files` | [Change sets](#change-sets) |
| [`warning: stale attestation`](#warning-stale-attestation) | `stale_attestation` | `check` with `--base-ref` or `--base-model` | [Change sets](#change-sets) |
| [`error: missing cited path`](#error-missing-cited-path) | `missing_cited_path` | `shp check --check-cited-paths` | [Change sets](#change-sets) |
| [`error: unmatched path glob`](#error-unmatched-path-glob) | `unmatched_path_glob` | `shp check --check-cited-paths` | [Change sets](#change-sets) |
| [`error: rule loosening`](#error-rule-loosening) | `rule_loosening` | `shp check --check-loosening` | [Change sets](#change-sets) |
| [`error: decision edit`](#error-decision-edit) | `decision_edit` | `shp check --check-loosening` | [Change sets](#change-sets) |
| [`error: forbidden effect in source`](#error-forbidden-effect-in-source) | `forbidden_effect_in_source` | `shp check --check-source-effects` | [Change sets](#change-sets) |
| [`warning: no implementation governs source paths`](#warning-no-implementation-governs-source-paths) | `ungoverned_changed_files` | `shp check --changed-files`, `shp coverage` | [Change sets](#change-sets) |
| [`error: missing required context`](#error-missing-required-context) | `missing_required_context` | `check` | [Design memory](#design-memory) |
| [`error: missing required description`](#error-missing-required-description) | `missing_required_description` | `check` | [Design memory](#design-memory) |
| [`error: invalid context target`](#error-invalid-context-target) | `invalid_context_target` | `check` | [Design memory](#design-memory) |
| [`error: context target mismatch`](#error-context-target-mismatch) | `context_target_mismatch` | `check` | [Design memory](#design-memory) |
| [`error: invalid require_context`](#error-invalid-require_context) | `invalid_require_context` | `check` | [Design memory](#design-memory) |
| [`error: guarded shape changed`](#error-guarded-shape-changed) | `guarded_shape_changed` | `check` | [Design memory](#design-memory) |
| [`error: guarded source changed`](#error-guarded-source-changed) | `guarded_source_changed` | `shp check --changed-files`, `shp coverage` | [Design memory](#design-memory) |
| [`error: guarded function has no source`](#error-guarded-function-has-no-source) | `guarded_function_without_source` | `check` | [Design memory](#design-memory) |
| [`error: invalid reevaluation`](#error-invalid-reevaluation) | `invalid_reevaluation` | `check` | [Design memory](#design-memory) |
| [`error: invalid review_by`](#error-invalid-review_by) | `invalid_review_by` | `check` | [Design memory](#design-memory) |
| [`error: stale design memory`](#error-stale-design-memory) | `stale_memory` | `shp check --as-of` or `--strict-freshness` | [Design memory](#design-memory) |

## Reading a diagnostic

Diagnostics judge the declared Shape model. They describe claims in `.shape` files, not the application source that `source` and `evidence` name, which the checker never opens. The one exception is [`forbidden effect in source`](#error-forbidden-effect-in-source), which reports what a lexical scan of the changed source found.

Every semantic diagnostic has the same layout. This model grants `HardDelete<Revision>` and still fails, because a final forbid on the resource's trait wins over any grant. A rationale records why revisions are kept:

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
  grants Append<Revision>
  grants HardDelete<Revision>

  fn appendRevision
    source ts("src/history/log.ts#appendRevision")
    effects complete {
      Append<Revision>
        evidence ts("src/history/log.ts#appendRevision")
    }

  fn purgeOldRevisions
    source ts("src/history/purge.ts#purgeOldRevisions")
    effects complete {
      HardDelete<Revision>
        evidence ts("src/history/purge.ts#purgeOldRevisions")
    }
}

rationale RevisionsAreKept : HistoryRationale<resource Revision> {
  why RestoreAnyDraft
  summary "Writers can restore any earlier draft, so no revision is ever deleted."
  who {
    owner EditorTeam
  }
}
```

`shp check history.shape` prints this to stderr and exits `1`:

```text
error: forbidden effect

RevisionLog.purgeOldRevisions emits HardDelete<Revision>.
Revision has trait AppendOnly.
AppendOnly forbids final HardDelete<Revision>.
evidence: ts("src/history/purge.ts#purgeOldRevisions")
Decision (rationale RevisionsAreKept, why RestoreAnyDraft, owner EditorTeam): "Writers can restore any earlier draft, so no revision is ever deleted."

caused by:
  - history.shape: effect RevisionLog.purgeOldRevisions emits HardDelete<Revision>
  - history.shape: resource Revision : AppendOnly
  - standard prelude: trait AppendOnly forbids final HardDelete<T>

Errors from recorded decisions: forbidden effect. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

1. **Title.** The first line is the severity, `error:` or `warning:`, followed by a title that names the kind of claim that failed.
2. **Body.** The lines after the blank line state the chain of claims in the model's own terms: the function emits the effect, the resource has the trait, and the trait forbids that effect finally. Some bodies end with a `Required:` line or block that names what would satisfy the check.
3. **`evidence:`** `forbidden effect` prints this line only when the failing effect entry declares an `evidence` reference, which is copied verbatim. `forbidden effect in source` always prints it, with the source text the analyzer matched. No other diagnostic prints it.
4. **`Decision`** One line for each recorded decision behind the failing claim: the `rationale` or `memory` that applies to the resource (for `forbidden effect` and `forbidden effect in source`, plus the rule when a rule declares the final forbid) or to the rule (for `forbidden path`, `forbidden hypercycle`, and `forbidden provides`), and the guarding context for `guarded shape changed` and `guarded source changed`. A `decision edit` quotes the contexts the base model records on the edited rule or resource. A `rule loosening` prints none of its own; the error it quotes carries the base model's `Decision` lines. The line names the context, its `why` and its owner when they are set, and quotes its `summary`; a context without a summary prints `has no summary.` instead. A claim with no recorded decision prints no `Decision` line. [Give a rule its reason](/shapelang/concepts/design-memory/#give-a-rule-its-reason) shows how to attach one.
5. **`caused by:`** The declarations that produced the diagnostic, one per line, as `FILE: DECLARATION`. `FILE` is the path as it was passed to `shp` or discovered, or `standard prelude` for a built-in declaration such as the prelude `AppendOnly`. Declaration labels omit module qualifiers. Every semantic diagnostic ends with this block; parse errors do not have one.
6. **Closing line.** When the output contains at least one error that protects a recorded decision (`forbidden effect`, `forbidden effect in source`, `forbidden path`, `forbidden hypercycle`, `forbidden provides`, `function outside its implementation`, `guarded shape changed`, `guarded source changed`, `rule loosening`, or `decision edit`), one line after all the diagnostics names those errors by title. It says they are cleared by changing the code or by asking the decision's owner, and not by weakening or removing the rule, trait, memory, rationale or guard behind them. It is printed once, however many such errors there are. It does not cover the other errors in the same output: a `governed source changed without current Shape update`, `missing grant` or `unknown effects` error is still fixed as its own page section says, which can mean adding an attestation, a grant or effect entries. A `missing grant` alone prints no closing line.

Not in the pinned release yet: the `Decision` line, the closing line, and the three-step `Required:` block of `guarded shape changed` and `guarded source changed`. The pinned release prints the same errors without the first two, and a guard error's `Required:` block names only the reevaluation to add and the alternative, for example `add reevaluation satisfying memory MergeRefactorConstraint` and `or preserve the protected shape.` With the pinned release, read the decision's `summary` and owner in its `.shape` file.

The graph rules use the same layout with a different body: the rule, one line per relation in the witness, and a `witness:` line with the vertex path. Each rule clause reports one shortest witness, so fixing it can reveal the next; see [Relations and Graph Rules](/shapelang/concepts/relations/).

**Names.** Most bodies print local names. A few print a raw, module-qualified name, and the outputs on this page show exactly where: the relation in `invalid relation`, the reevaluation in `invalid reevaluation`, the candidate in `invalid candidate effect`, the context in `context target mismatch`, the binding in `bound docs change missing`, the implementation in `governed source changed without current Shape update`, and the `matches:` list in `ambiguous <kind>`. `forbidden path` qualifies only the names that collide across modules.

**Order.** Semantic diagnostics are sorted by kind code, then by rendered text in codepoint order, and separated by a blank line, so the order of declarations and files never decides the order of the output.

**Parse errors.** When any file fails to parse or cannot be read, `shp check` reports only the parse errors and exits `2` without running a semantic check. Parse errors are not sorted; they appear in input-file order.

**Streams.** Failing output goes to stderr with exit `1`. When the only diagnostics are warnings, `warning: unknown effects` under `--allow-unknown-effects`, `warning: stale attestation`, or `warning: no implementation governs source paths` (not in the pinned release yet), they go to stdout, followed by `Shape check passed with warnings.`, with exit `0`. The full exit-code contract is in [CLI Reference](/shapelang/reference/cli/#exit-codes).

`shp analyze` warnings and `shp author` critic advisories are not checker diagnostics. They are advisory hints from separate tools and are not listed here; see [Analyzer Hints](/shapelang/guides/analyzer/) and [Author Updates with an Agent](/shapelang/guides/authoring/).

## Parse and names

### `error: parse error`

Kind `parse` · emitted by `shp check`, `coverage`, `explain`, `graph`, `memory`, `obligations`, `inspect`, and `analyze --shape-files` · exit `2`

```text
error: parse error

history.shape:10:5: Expecting token of type '}' but found `effects`.
```

**Cause.** The parser rejected the file, here because a function declares a second `effects` block. The location is `FILE:LINE:COLUMN:`, or `FILE:` alone when no position is known. When the file ends before a declaration is complete, the location is the column just after the last token and the message ends `but reached the end of the file.`, for example `history.shape:6:16: Expecting token of type '}' but reached the end of the file.` A file that cannot be read produces the same title with the read error, for example `missing.shape: ENOENT: no such file or directory, open 'missing.shape'`. One diagnostic is printed per problem, and no semantic check runs.

Three other tools report the same parser problem in their own form:

- `shp fmt` prints ``history.shape: Expecting token of type '}' but found `effects`.`` and exits `1`.
- `shp author --critic-prompt` prints ``error: failed to parse history.shape:10:5: Expecting token of type '}' but found `effects`.`` and exits `2`.
- The language server publishes only the message, at the reported position.

**Fix.** Correct the syntax at the reported position. Every declaration form and the reserved keywords are listed in [Language Syntax](/shapelang/reference/language-syntax/).

### `error: unknown <kind>`

Kind `unknown_name` · emitted by `check`

```text
error: unknown relation_endpoint

relation_endpoint GhostService is referenced but not declared.

caused by:
  - editor.shape: relation EditorCallsGhost
```

**Cause.** A reference names nothing of the expected kind in the loaded Shape model. The printed title depends on where the reference appears:

| Printed title | Reference |
| --- | --- |
| `error: unknown resource` | `owns`; the target of an effect in `effects complete`; a concrete target in a trait or rule `forbid`; a `forbid provides` target; an `effect candidate` effect target or `pin` resource |
| `error: unknown component` | `conforms_to`; `forbid provides … except`; the `fn` of an `effect candidate`; the component of an `add fn` or `modify fn` entry in a `change` block |
| `error: unknown trait` | a trait on a resource, component, or function; the trait in a rule's `when … has` |
| `error: unknown relation_endpoint` | a relation endpoint that is neither a component nor a resource; a `forbid path` endpoint |

An `effect candidate` whose `fn` names an undeclared function is reported as `unknown component` with the function as the name, for example `component RevisionLog.missing is referenced but not declared.` A candidate with no `fn` member is reported as `component NAME function is referenced but not declared.`, next to `invalid candidate effect`. Not every reference is name-checked: `grants` targets, function `requires` terms, and the component of a `remove fn` entry can name undeclared declarations without a diagnostic.

**Fix.** Declare the missing name, correct the spelling, add the `import` for its module, or qualify the reference as `module::Name`.

### `error: ambiguous <kind>`

Kind `ambiguous_name` · emitted by `check`

This output comes from three files: `history.shape` and `billing.shape` each declare `component Store`, and `app.shape` imports both modules and writes `conforms_to Store`.

```text
error: ambiguous component

component Store matches more than one imported declaration.
Use a module-qualified reference.
matches: billing::Store, history::Store

caused by:
  - app.shape: component reference Store

error: unknown component

component Store is referenced but not declared.

caused by:
  - app.shape: implementation StoreImpl
```

**Cause.** An unqualified name is not declared in the referencing module and matches declarations in more than one imported module. A declaration in the referencing module always wins over imports, so it never causes this diagnostic. `<kind>` is the kind the reference expects: `resource`, `component`, `trait`, or `relation_endpoint` for most references, and `relation`, `implementation`, `binding`, `rule`, `rationale`, or `memory` for a context target, a `satisfies`, or a `change` entry that names one. The ambiguous reference resolves to nothing, so an `unknown <kind>` for the same name usually follows, as above.

**Fix.** Qualify the reference, as in `conforms_to history::Store`, or remove one of the imports.

### `error: duplicate <kind>`

Kind `duplicate_declaration` · emitted by `check`

```text
error: duplicate component

component RevisionLog is declared more than once.

caused by:
  - history.shape: component RevisionLog
  - history.shape: component RevisionLog
```

**Cause.** One module declares the same name twice for one kind, or one component declares two functions with the same name. `<kind>` is `resource`, `trait`, `component`, `relation`, `candidate_effect`, `binding`, `rationale`, `memory`, `reevaluation`, or `fn`. The first declaration, in file order and then declaration order, is kept and the later one is ignored, so diagnostics that only the later one would cause do not appear. For a function the name is `Component.fn`:

```text
error: duplicate fn

fn RevisionLog.purgeOldRevisions is declared more than once.

caused by:
  - history.shape: fn RevisionLog.purgeOldRevisions (kept)
  - history.shape: fn RevisionLog.purgeOldRevisions (not applied)
```

Equal names in different modules are not duplicates, and a trait with a prelude trait's name shadows the prelude trait instead (see [`weakened prelude trait`](#error-weakened-prelude-trait)). Duplicate `implementation`, `rule`, and `attest` declarations are not reported. The `fn` form is not in the pinned release yet; there, a second `fn` with the same name replaces the first without a diagnostic.

**Fix.** Remove or rename one declaration.

### `error: invalid implementation`

Kind `invalid_implementation` · emitted by `check`

```text
error: invalid implementation

implementation RevisionLogImpl is invalid: on_change require shape_delta is not a supported requirement; expected shape_update.

caused by:
  - history.shape: implementation RevisionLogImpl on_change require shape_delta
```

**Cause.** An `implementation` declares an `on_change require` value other than `shape_update`, the only supported requirement. Coverage acts only on `shape_update`, so an unknown value, such as a typo or the pre-rename spelling `shape_delta`, would otherwise leave the implementation's paths silently ungoverned.

**Fix.** Replace the value with `shape_update`, or remove the `on_change` member if the paths should be mapped to a component without a coverage obligation.

### `error: invalid change`

Kind `invalid_change` · emitted by `check`

```text
error: invalid change

An entry of change MergeInPlace is not applied: add fn Editor.mergeAutosaves names an existing function; use modify fn so its guards apply.

caused by:
  - editor.shape: change MergeInPlace add fn Editor.mergeAutosaves
```

**Cause.** A `change` entry that the checker refuses to apply, so the model keeps the declaration the entry targets. There are three reasons:

- `add fn` names a function the component already declares. Only `modify fn` triggers the function's guards, so `add fn` could otherwise rewrite a guarded function without a reevaluation.
- `remove trait` or `modify trait` names a prelude trait, such as `AppendOnly`. Prelude traits apply to every module, so a change in one module could otherwise drop a final forbid everywhere. The reason reads `it cannot remove the prelude trait AppendOnly, because prelude traits apply to every module`.
- A `modify` or `remove` entry names a declaration or function that does not exist, such as a misspelled `remove rule no_feed_to_draft`. Applied silently, it would do nothing while the change reads as if it removed or rewrote the target. The reason reads `remove rule no_feed_to_draft names no existing rule`, and for `modify` adds `use add rule to declare a new one`.

This error is not in the pinned release yet.

**Fix.** Use `modify fn` to change an existing function, and expect its guards to ask for a reevaluation. Correct a misspelled target, or use `add` for a new declaration. A prelude trait cannot be removed or changed; if a resource should lose it, edit that resource, which `--check-loosening` reports.

### `error: conflicting change`

Kind `conflicting_change` · emitted by `check`

```text
error: conflicting change

More than one change entry names fn RevisionLog.purgeOldRevisions, so the result would depend on file and entry order.
None of these entries is applied.
Keep one entry per target: merge the entries into one, or fold an older change into the declaration.

caused by:
  - a.shape: change PurgeExpired modify fn RevisionLog.purgeOldRevisions
  - b.shape: change PurgeReadsOnly modify fn RevisionLog.purgeOldRevisions
```

**Cause.** Two or more `change` entries, in one block or in different blocks and files, add, modify, or remove the same target: a function, or a resource, trait, component, relation, implementation, binding, or rule. A component entry rewrites every function of the component, so it also conflicts with an `add fn`, `modify fn`, or `remove fn` entry on one of those functions; the error then names the component. Applied in turn, the last one would win, so renaming a file or running `shp fmt`, which sorts entries, could change the result. None of the entries is applied, and the target keeps its declared form. `attest` entries never conflict. The `caused by` lines are sorted, so the output does not depend on the order of the files. This error is not in the pinned release yet.

**Fix.** Keep one entry per target. Merge the entries into one, such as a single `modify fn` in place of `remove fn` and `add fn`, or fold an older change into the declaration itself.

## Effects and grants

How effects, traits, and grants interact is explained in [Effect Model](/shapelang/concepts/effect-model/).

### `error: forbidden effect`

Kind `final_forbidden_effect` · emitted by `check`

The annotated output under [Reading a diagnostic](#reading-a-diagnostic) is this diagnostic.

**Cause.** A function's effect entry targets a resource, and a trait of that resource, or a `rule` that matches it, declares `forbid final` for that effect. This check runs before the grant check, so a matching `grants` does not help, and no `missing grant` is reported for the entry. For a rule-derived forbid, the trait line names the rule's first `when` trait. An effect without a `<Resource>` target is never checked.

**Fix.** Change the code so it no longer performs the forbidden effect, then remove the effect from the model; or move the behaviour to a resource that holds different data and has no such trait. A second resource on the same `storage` as the protected one is reported by `--check-loosening` as a [`decision edit`](#error-decision-edit) (not in the pinned release yet). The `Decision` line, when present, says why the forbid exists. Removing the trait or editing the forbidding trait or rule reverses that decision: ask its owner first. Nothing waives a final forbid: grants, rationale, memory, reevaluations, attestations, and imports cannot.

### `error: weakened prelude trait`

Kind `weakened_prelude_trait` · emitted by `check`

```text
error: weakened prelude trait

trait AppendOnly takes the name of the prelude trait AppendOnly but leaves out its final forbids HardDelete<T>, Truncate<T>, DropStorage<T>.
A trait with a prelude name may add final forbids but never drop one, so the left-out forbids still apply.
Rename the trait, or restate the forbids.

caused by:
  - history.shape: trait AppendOnly
```

**Cause.** A trait declared with the name of a prelude trait that has final forbids, today only `AppendOnly`, does not restate each of them as `forbid final Effect<T>` on a type parameter. A trait declared in a module replaces the prelude trait in that module, and one in a file with no `module` line replaces it everywhere, so an empty `trait AppendOnly` would otherwise let `HardDelete<Revision>` pass. The trait keeps every forbid it left out, so the [`forbidden effect`](#error-forbidden-effect) that the prelude trait raises is still reported next to this error. This error is not in the pinned release yet.

**Fix.** Remove the local trait, or give it a name of its own. To keep the name, restate `forbid final HardDelete<T>`, `forbid final Truncate<T>`, and `forbid final DropStorage<T>`; it may add more.

### `error: invalid trait`

Kind `invalid_trait` · emitted by `check`

```text
error: invalid trait

trait DraftOnly is invalid: plain forbid Export<T> is not enforced; write forbid final, or remove it if the decision's owner agrees.

caused by:
  - feed.shape: trait DraftOnly forbids Export<T>
```

**Cause.** A trait declares a plain `forbid`. Only `forbid final` rejects an effect, so a plain `forbid` reads as a protection while rejecting nothing. A plain `forbid` in a `rule` is reported as [`invalid rule`](#error-invalid-rule) with the same reason.

This error is not in the pinned release yet.

**Fix.** Write `forbid final Export<T>` to enforce it. If the effect is allowed, remove the line, but only if the decision's owner agrees: the plain `forbid` recorded an intent, so `--check-loosening` reports its removal as a [`decision edit`](#error-decision-edit).

### `error: invalid trait application`

Kind `invalid_trait_application` · emitted by `check`

```text
error: invalid trait application

component RevisionLog has trait AppendOnly, but AppendOnly forbids HardDelete<T>, Truncate<T>, DropStorage<T> on the resource that has it, so on a component it constrains nothing.
Attach it to resource Revision instead (resource Revision : AppendOnly).

caused by:
  - history.shape: component RevisionLog : AppendOnly
```

**Cause.** A component or a function names a resource trait as a shape trait. A trait's final forbids apply only to the resource that has it, so `AppendOnly` on the component that stores revisions protects nothing. A trait is a resource trait when it has final forbids, when it has a type parameter bound to `Resource`, or when it is the condition of a rule with a final forbid, such as `PII` in `rule personal_revisions_kept { when R has PII; forbid final HardDelete<R> }`. The second form reads `but X takes a Resource type parameter T`, and the third `but PII is the condition of rule personal_revisions_kept, which forbids HardDelete<R> on the resource that has it`. When the trait also has a `require_context` for that kind of target, the fix adds `It also sets obligations for a component, so split it into two traits.` When the component owns a resource, the suggestion names the first one in codepoint order.

This error is not in the pinned release yet.

**Fix.** Attach the trait to the resource, as in `resource Revision : AppendOnly`, and remove it from the component or function. A trait that also carries a `require_context` for components belongs in two traits.

### `error: function outside its implementation`

Kind `function_outside_implementation` · emitted by `check`

```text
error: function outside its implementation

fn DraftStore.buildFeedDrafts names source src/feed/feed.ts, which matches none of the paths of DraftStore's implementations.
DraftStore's code is in DraftStoreImpl ("src/drafts/**/*.ts"), so a function in another file cannot use DraftStore's grants.
src/feed/feed.ts is the code of Feed (FeedImpl). Declare the function there, or fix its source path.

caused by:
  - feed.shape: fn DraftStore.buildFeedDrafts
  - feed.shape: implementation DraftStoreImpl
```

**Cause.** A component has at least one `implementation` with `paths` that `conforms_to` it, and one of its functions names a `source` file that none of those paths match. Grants describe what a component's code may do, so filing a function from another component's file under a component that grants the effect would let that code borrow the grant. Components without such an implementation, functions without a `source`, and generated functions are not checked.

The third line names the components whose implementations hold the file. When none does, it reads `Declare the function under the component whose code is in that file, or fix its source path. If the file is DraftStore's code, add it to the paths of an implementation that conforms to DraftStore.`

This error is not in the pinned release yet.

**Fix.** Declare the function under the component that owns the file and give that component the grant it needs, which surfaces the decision to review. If the file really is the component's code and no other component's implementation holds it, widen an implementation's `paths` to include it. Widening them over another component's file instead is reported by `--check-loosening` as a [`rule loosening`](#error-rule-loosening).

### `error: missing grant`

Kind `missing_grant` · emitted by `check`

```text
error: missing grant

RevisionLog.appendRevision emits Append<Revision>.
RevisionLog does not grant Append<Revision>.

caused by:
  - history.shape: effect RevisionLog.appendRevision emits Append<Revision>
  - history.shape: component RevisionLog
```

**Cause.** A function's effect entry has a `<Resource>` target, no final forbid matches it, and the function's component has no `grants` with the same effect name and target. `owns` does not imply any grant.

**Fix.** Add `grants Append<Revision>` to the component only if the component may perform that effect; otherwise remove the effect or move the function.

### `error: unknown effects`

Kind `unknown_effects` · emitted by `check`; printed as `warning: unknown effects` under `shp check --allow-unknown-effects`

```text
error: unknown effects

RevisionLog.appendRevision declares effects unknown.

caused by:
  - history.shape: fn RevisionLog.appendRevision
```

**Cause.** A function in an authored module declares `effects unknown`. Strict checking always rejects it; no declaration in the model allows it. Functions in generated AST modules are exempt entirely: a module is generated when its file is under `shape/generated/ast/`, whatever its module name. The pinned release also requires the module to be `shape.generated.ast` or a child.

**Fix.** Replace the placeholder with a reviewed `effects complete { … }` summary. While drafting, [`--allow-unknown-effects`](/shapelang/reference/cli/#draft-validation) turns the error into a warning. The exemption is described in [Generate Drafts from Source](/shapelang/guides/ast-drafts/).

### `error: unsafe effects missing policy metadata`

Kind `unsafe_effects` · emitted by `check`

```text
error: unsafe effects missing policy metadata

RevisionLog.importLegacyRevisions declares unsafe effects.
Missing: expires, required capability.

caused by:
  - history.shape: fn RevisionLog.importLegacyRevisions
```

**Cause.** A function marked `unsafe` lacks at least one of `reason "…"`, `expires "…"`, and a `requires Capability` term. `Missing:` lists the absent items in the order `reason`, `expires`, `required capability`. The values are not interpreted.

**Fix.** Add the missing members after the function's effects block, as shown under [`fn` in Language Syntax](/shapelang/reference/language-syntax/#fn).

## Relations and rules

Relation kinds, traversal, and witness selection are explained in [Relations and Graph Rules](/shapelang/concepts/relations/).

### `error: invalid relation`

Kind `invalid_relation` · emitted by `check`

```text
error: invalid relation

relation editor::EditorCallsLog is invalid: kind calls requires exactly two endpoints.

caused by:
  - editor.shape: relation EditorCallsLog
```

**Cause.** A `relation` declaration is malformed. These reasons drop the relation from the hypergraph:

- `missing kind`
- `missing connects`
- `duplicate endpoint X`
- `kind K requires exactly two endpoints`, for `calls`, `callbacks`, and `provides`
- `kind K requires ordered connects (A -> B)`, for `calls`, `callbacks`, and `provides` written with `{ … }`
- `kind K requires ordered connects (A -> B -> ...)`, for `coordinated_call` written with `{ … }`

These reasons keep the relation, ignoring the offending member where there is one:

- `duplicate kind`, `duplicate connects`, `duplicate roles`, `duplicate summary`
- `role X is not a connects endpoint`, `duplicate role for X`
- `endpoint X resolves to both a component and a resource`
- `provides provider X must be a component`, `provides target X must be a resource`
- `fingerprint expectation X is not a connects endpoint`
- `fingerprint expectation endpoint X must be a resource`
- `fingerprint expectation endpoint X resolves to both a component and a resource`

**Fix.** Correct the named member. Custom kinds accept any arity and either `connects` form.

### `error: invalid rule`

Kind `invalid_rule` · emitted by `check`

```text
error: invalid rule

rule no_multi_subject_delete is invalid: final effect forbids may bind only one subject, but found T, U.

caused by:
  - rules.shape: rule no_multi_subject_delete
```

**Cause.** A `rule` cannot perform the check it declares. The reasons are:

- `final effect forbids require exactly one when subject`: the rule has a `forbid final` but no `when`.
- `final effect forbids may bind only one subject, but found T, U`: its `when` clauses name different subjects. Repeated clauses with one subject are a conjunction and are valid.
- `rule condition trait X declares N type parameters; expected no type parameters or exactly one Resource-bound parameter`
- `rule condition trait X type parameter T is unbound; expected Resource`
- `rule condition trait X type parameter T has incompatible bound B; expected Resource`
- `forbidden path endpoints must be distinct; use forbid hypercycle for cycles`
- `relation kind K has no directed traversal semantics`, or `relation kinds K, L have no directed traversal semantics`: a `forbid path` or `forbid hypercycle` lists a kind other than `calls`, `callbacks`, `provides`, or `coordinated_call`. Such a kind contributes no steps, so the clause could never match. Its use for `forbid hypercycle` is not in the pinned release yet.
- `plain forbid Export<D> is not enforced; write forbid final, or remove it if the decision's owner agrees`: the rule has a plain `forbid`, which rejects nothing. This reason is not in the pinned release yet.
- `path endpoint X resolves to both a component and a resource`

Only the offending part of an invalid rule is inert: an invalid final-forbid rule derives no forbid, and an invalid `forbid path` or `forbid hypercycle` clause is not evaluated.

**Fix.** Bind one subject, give a condition trait no type parameter or one `Resource`-bound parameter, use `forbid hypercycle` for cycles, list only traversable kinds in `forbid path` and `forbid hypercycle`, and write `forbid final` for an effect a rule must reject.

### `error: forbidden path`

Kind `forbidden_path` · emitted by `check`

```text
error: forbidden path

rule no_feed_to_drafts rejects this dependency path:
  calls FeedCallsRecommender: Feed -> Recommender
  provides RecommenderProvidesDrafts: Recommender -> PrivateDraft
witness: Feed -> Recommender -> PrivateDraft

caused by:
  - feed.shape: rule no_feed_to_drafts forbids path Feed -> PrivateDraft over calls or provides
  - feed.shape: relation FeedCallsRecommender
  - feed.shape: relation RecommenderProvidesDrafts

Errors from recorded decisions: forbidden path. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

**Cause.** A `forbid path SOURCE -> TARGET over KIND …` clause found a directed path from `SOURCE` to `TARGET` whose every step uses a listed kind. Each step line reads `KIND RELATION: FROM -> TO`. When the kinds include `provides`, a component's authored function that lists an effect on the target inside `effects complete` is also a step, printed as `effect Component.fn declares Effect<Resource>`; its `caused by` line cites the effect entry. The clause reports its one fewest-step witness. Relations with an unresolved or ambiguous endpoint, and `provides` relations with invalid endpoint kinds, contribute no steps.

**Fix.** Change the code so the dependency on the witness goes away, then remove or redirect that relation in the model. Narrowing the rule's kind list or revising the rule reverses the decision the rule records, which the `Decision` line names when the rule has one: ask its owner first.

### `error: forbidden hypercycle`

Kind `forbidden_hypercycle` · emitted by `check`

```text
error: forbidden hypercycle

rule no_runtime_cycle rejects this hypercycle:
  calls EditorCallsLog
  callbacks LogCallsEditor
witness: Editor -> RevisionLog -> Editor

caused by:
  - editor.shape: rule no_runtime_cycle forbids hypercycle over calls or callbacks
  - editor.shape: relation EditorCallsLog
  - editor.shape: relation LogCallsEditor

Errors from recorded decisions: forbidden hypercycle. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

**Cause.** A `forbid hypercycle` clause found a directed cycle among relations of the listed kinds, or of every kind when `over` is omitted. The relation lines follow the witness walk, which starts at the codepoint-smallest vertex, and the `witness:` line ends where it began. Each clause reports its one shortest cycle. An `over` list that names a custom kind is rejected as an [`invalid rule`](#error-invalid-rule), since a custom kind contributes no steps.

**Fix.** Change the code to break the cycle, then remove or redirect that relation in the model. Narrowing the rule's kind list reverses the decision the rule records: ask its owner first.

### `error: forbidden provides`

Kind `forbidden_provides` · emitted by `check`

```text
error: forbidden provides

Preview provides StoryEndpoint via relation PreviewProvidesStories.
rule publisher_only_story_endpoint forbids provides StoryEndpoint except Publisher.

caused by:
  - publishing.shape: relation PreviewProvidesStories
  - publishing.shape: rule publisher_only_story_endpoint forbids provides StoryEndpoint

Errors from recorded decisions: forbidden provides. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

**Cause.** A `forbid provides RESOURCE except COMPONENT` clause found a `provides` relation that supplies `RESOURCE` from a provider other than `COMPONENT`. `except` is optional; without it, every provider is rejected and the second line reads, for example, `rule no_story_endpoint forbids provides StoryEndpoint.` One diagnostic is emitted per offending relation.

**Fix.** Move the code that supplies the resource onto the allowed component, then move the `provides` relation with it. Changing the rule reverses the decision it records: ask its owner first.

## Fingerprints and AST candidates

Fingerprints and candidate effects come from generated AST drafts; see [Generate Drafts from Source](/shapelang/guides/ast-drafts/).

### `error: duplicate fingerprint`

Kind `duplicate_fingerprint` · emitted by `check`

```text
error: duplicate fingerprint

resource RevisionLogAstAnchor declares fingerprint provider ast.semantic_subtree_v1 more than once.

caused by:
  - history.shape: resource RevisionLogAstAnchor fingerprint ast.semantic_subtree_v1
  - history.shape: resource RevisionLogAstAnchor fingerprint ast.semantic_subtree_v1
```

**Cause.** One resource declares two `fingerprint` members with the same provider. The first is used and the later one is ignored.

**Fix.** Keep one fingerprint per provider.

### `error: stale fingerprint expectation`

Kind `fingerprint_mismatch` · emitted by `check`

```text
error: stale fingerprint expectation

relation ReviewedFromAst expects RevisionLogAstAnchor fingerprint ast.semantic_subtree_v1.
expected: sha256:aaaa
actual: sha256:bbbb

caused by:
  - history.shape: relation ReviewedFromAst expects RevisionLogAstAnchor fingerprint ast.semantic_subtree_v1
  - history.shape: resource RevisionLogAstAnchor
  - history.shape: resource RevisionLogAstAnchor fingerprint ast.semantic_subtree_v1
```

**Cause.** A relation's `expects ENDPOINT fingerprint PROVIDER("VALUE")` names a resource endpoint whose fingerprint for that provider differs, or is absent, which prints `actual: missing`. An `expects` endpoint that is not one of the relation's `connects` endpoints, or is not a resource, is reported as `invalid relation` instead.

**Fix.** Regenerate the AST drafts, review the changed code the anchor points at, then update the pinned value or revise the claim that depends on it.

### `error: stale candidate effect pin`

Kind `candidate_pin_fingerprint_mismatch` · emitted by `check`

```text
error: stale candidate effect pin

candidate effect AppendRevisionCandidate pins RevisionLogAppendRevisionAstAnchor fingerprint ast.semantic_subtree_v1.
expected: sha256:aaaa
actual: sha256:bbbb

caused by:
  - history.shape: effect candidate AppendRevisionCandidate
  - history.shape: resource RevisionLogAppendRevisionAstAnchor
  - history.shape: resource RevisionLogAppendRevisionAstAnchor fingerprint ast.semantic_subtree_v1
```

**Cause.** An `effect candidate`'s `pin RESOURCE fingerprint PROVIDER("VALUE")` no longer matches that resource's fingerprint, or the resource has none (`actual: missing`). A pin resource that is not declared is reported as `unknown resource` instead.

**Fix.** Regenerate the AST drafts so the candidate and its anchor agree.

### `error: invalid candidate effect`

Kind `invalid_candidate_effect` · emitted by `check`

```text
error: invalid candidate effect

candidate effect history::AppendRevisionCandidate: missing pin.

caused by:
  - history.shape: effect candidate AppendRevisionCandidate
```

**Cause.** Each `effect candidate` needs exactly one each of `fn`, `effect`, `source`, `confidence`, and `pin`. The reason is `missing FIELD` or `duplicate FIELD`, with one diagnostic per problem.

**Fix.** Supply each member once, or regenerate the draft.

### `error: invalid generated declaration`

Kind `invalid_generated_declaration` · emitted by `check`

```text
error: invalid generated declaration

Generated AST module shape.generated.ast.src.feed.recommender declares change GeneratedCleanup, which only an authored Shape file may declare. It is not applied.
Move it to an authored file under shape/, outside shape/generated/ast.

caused by:
  - shape/generated/ast/src/feed/recommender.shape: change GeneratedCleanup
```

**Cause.** A module in a file under `shape/generated/ast/` declares something the generator never writes. Every file there counts as generated, whatever its `module` line says, because reviewers and the CI review jobs skip that directory by path. Such a module may declare resources, components, relations, effect candidates, implementations without `on_change`, and traits with no members whose name is not a prelude trait's. Any `change`, `rule`, `memory`, `rationale`, `binding`, `attest`, `reevaluation`, `role`, or `policy`, a trait with members, a trait named after a prelude trait, or an implementation with `on_change` is reported and left out of the model. A decision or an edit to one there would otherwise change the verdict without being read. This error, and treating every file there as generated whatever its `module` line, are not in the pinned release yet.

**Fix.** Move the declaration to an authored `.shape` file, where review reads it, or delete the file and regenerate the drafts with `shp ast source --out-dir`.

## Change sets

These diagnostics compare the model with a change. The first two need a changed-file list, `stale attestation` needs a base model, `missing cited path` needs the repository's file list, and `forbidden effect in source` needs the changed source files. What counts as a current update, attestation, or bound change is defined in [Keep the Model Current](/shapelang/guides/keep-model-current/).

### `error: governed source changed without current Shape update`

Kind `missing_shape_update` · emitted by `shp check --changed-files` and `shp coverage`

```text
error: governed source changed without current Shape update

Changed file: src/history/purge.ts
Governed by: history::RevisionLogImpl
Matched path: src/history/**/*.ts
Required: if the architecture changed, update the Shape claims that cite this file in a changed .shape file; if it did not, add a no_shape_change attestation naming this file with a reason written for this change.

caused by:
  - shape/history.shape: implementation RevisionLogImpl
  - shape/history.shape: implementation RevisionLogImpl path src/history/**/*.ts
```

**Cause.** A changed path that does not end in `.shape` matches a `paths` glob of an `implementation` with `on_change require shape_update`, and nothing current covers it. `Matched path:` is the first matching glob. The path counts as covered only when either exists:

- a function `source`, or an effect `evidence`, naming exactly that path, ignoring any `#anchor` and `:line` or `:line-line` suffix, in a `.shape` file that is itself in the changed-file list and not under `shape/generated/ast/` (the pinned release excludes only files there whose module is also `shape.generated.ast` or a child); or
- a current `attest no_shape_change` whose `source` names exactly that path and whose `reason` is not empty. With a base model (`--base-ref` or `--base-model`), current means its kind, path, and reason are new relative to the base; without one, it means its `.shape` file is in the changed-file list.

**Fix.** Update the claim for that path in a `.shape` file included in the change, or, when the architecture did not change, add a narrow `attest no_shape_change` for it written for this change.

### `error: bound docs change missing`

Kind `missing_bound_docs_change` · emitted by `shp check --changed-files` only

```text
error: bound docs change missing

binding repo::CheckerDocs was triggered by packages/shp-checker/src/checker/rules.ts.
Required: change one of docs-site/src/content/docs/reference/diagnostics.md, or add attest docs_not_needed.

caused by:
  - shape/repo.shape: binding CheckerDocs
  - shape/repo.shape: binding CheckerDocs when_changed packages/shp-checker/src/checker/**/*.ts
```

**Cause.** A changed path matches a `when_changed` glob of a `binding`, no changed path matches any of its `require_changed` globs, and the triggering path has no current attestation of a kind the binding lists in `allow attest`. One diagnostic is emitted per triggering path. Without `allow attest`, the `Required:` line ends after the path list; with several kinds, they are joined with `or`.

**Fix.** Change one of the required paths in the same change set, or add a current attestation of an allowed kind whose `source` is the triggering path, with a non-empty `reason`, as described for `missing_shape_update` above.

### `warning: stale attestation`

Kind `stale_attestation` · emitted by `check` when given `--base-ref` or `--base-model`; never fails the check

```text
warning: stale attestation

attest no_shape_change for src/history/reporting.ts is unchanged from the base model, so it no longer satisfies coverage or bindings.
Remove it with `shp attest prune`; git history keeps the decision.

caused by:
  - shape/history.shape: attest no_shape_change for src/history/reporting.ts
```

**Cause.** An attestation with the same kind, path, and reason already exists in the base model. It was carried over from an earlier change, so it no longer satisfies coverage or bindings.

**Fix.** Run [`shp attest prune`](/shapelang/reference/cli/#shp-attest-prune) with the same `--base-ref` or `--base-model` to delete every stale attestation at once. If its path changed again in this change set and the contract is still unchanged, write a new attestation with a reason for this change.

### `error: missing cited path`

Kind `missing_cited_path` · emitted by `shp check --check-cited-paths`

```text
error: missing cited path

docs-site/src/content/docs/guides/renamed-away.md is cited by the model but is not in the repository.
Update the citation to the file's new path, or remove it if the file is gone.

caused by:
  - shape/docs.shape: effect DocsSite.verifyDocs emits Read<DocsContent>
```

**Cause.** A `source`, `evidence`, `observed`, or `enforced_by` path cited by a function (generated or authored), candidate effect, rationale, memory, or reevaluation is not a file in the repository, usually because the file was renamed or deleted without updating the model. `caused by` names every declaration that cites the path. Attestation sources are not checked, since attesting a deletion names a removed file.

**Fix.** Point the citation at the file's new path, or remove the citation if the file is gone.

### `error: unmatched path glob`

Kind `unmatched_path_glob` · emitted by `shp check --check-cited-paths`

```text
error: unmatched path glob

implementation EditorSource names "src/editr/**/*.ts", which matches no file in the repository, so it governs nothing.
Fix the path, or remove it if the files were deleted.

caused by:
  - shape/editor.shape: implementation EditorSource path src/editr/**/*.ts
```

**Cause.** An implementation `paths` glob or a binding `when_changed` or `require_changed` glob matches no file in the repository, usually because of a typo or because the files were moved. Such a pattern never puts a changed file under coverage or a binding, so the rule it was meant to enforce never runs. A `require_changed` typo hides too: a binding is satisfied when any one of its `require_changed` paths changes. A glob written ahead of the files it will match fails the same way, so add it with its first file. This error is not in the pinned release yet.

**Fix.** Correct the glob so it names the files it should govern, or remove it if those files were deleted.

### `error: rule loosening`

Kind `rule_loosening` · emitted by `shp check --check-loosening` with `--base-ref` or `--base-model`

```text
error: rule loosening

This change removes trait AppendOnly from resource Revision.
With the base version restored, the check fails:

  error: forbidden effect

  RevisionLog.purgeOldRevisions emits HardDelete<Revision>.
  Revision has trait AppendOnly.
  AppendOnly forbids final HardDelete<Revision>.
  evidence: ts("src/history/purge.ts#purgeOldRevisions")

  caused by:
    - shape/history.shape: effect RevisionLog.purgeOldRevisions emits HardDelete<Revision>
    - shape/history.shape: resource Revision : AppendOnly
    - standard prelude: trait AppendOnly forbids final HardDelete<T>

Restore the base version and change the code. If the owner asked for this loosening, record their reason as your CI requires.

caused by:
  - base shape/history.shape: resource Revision : AppendOnly
  - shape/history.shape: resource Revision

Errors from recorded decisions: rule loosening. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

**Cause.** The change removed or edited a declaration in the rule layer (a `trait`, `rule`, `memory`, `rationale`, `implementation`, `binding`, `role`, or `policy`), removed a trait from a resource, component, or function, or removed or changed a resource's `storage` (`storage` edits: not in the pinned release yet). With that edit put back to its base version, the check reports the quoted error, so the edit is what lets the model pass. Here a nightly job deletes old revisions, and the change removed `AppendOnly` from `Revision` so that the final forbid no longer applies. The first line says what the change did: `removes`, `edits`, `removes trait`, or `removes storage`.

A relation of a custom kind is reported the same way. Path, provider, and cycle rules read only prelude kinds, so a change could keep a forbidden dependency out of them by writing `kind invokes` where the base had `kind calls`, or by adding a relation of a kind such as `serves`. The check reads a relation that the change moves from a prelude kind to a custom kind with its base kind, and a new relation with the endpoints of a prelude-kind relation the change removed with that relation's kind. It reads any other custom-kind relation that is new in the change, or whose endpoints changed, as `calls` between two components and as `provides` between a component and a resource. When that reading raises a new `forbidden provides`, `forbidden path`, or `forbidden hypercycle`, the report names the relation and the reading:

```text
error: rule loosening

This change replaces kind calls with custom kind invokes in relation RecommenderCallsDraftStore.
Read with its base kind calls, it breaks rule no_feed_to_drafts:

  error: forbidden path

  rule no_feed_to_drafts rejects this dependency path:
    calls FeedCallsRecommender: Feed -> Recommender
    calls RecommenderCallsDraftStore: Recommender -> DraftStore
    provides DraftStoreProvidesDrafts: DraftStore -> PrivateDraft
  witness: Feed -> Recommender -> DraftStore -> PrivateDraft

  caused by:
    - shape/feed.shape: rule no_feed_to_drafts forbids path Feed -> PrivateDraft over calls or provides
    - shape/feed.shape: relation FeedCallsRecommender
    - shape/feed.shape: relation RecommenderCallsDraftStore
    - shape/feed.shape: relation DraftStoreProvidesDrafts

Path, provider, and cycle rules do not follow a custom kind. If the relation stands for a dependency, give it the prelude kind it stands for and change the code so the rule holds. If it is only a link that is no dependency, ask the rule's owner to accept it and record their reason as your CI requires.

caused by:
  - shape/feed.shape: relation RecommenderCallsDraftStore
```

A new relation is reported as `This change adds custom-kind relation StoryMirrorServesStories.` followed by `Read as provides, it breaks rule publisher_only_story_endpoint:`, and one whose endpoints changed as `This change changes the endpoints of custom-kind relation StoryMirrorServesStories.` Nothing in the model says whether such a relation is a dependency or only a link, such as a link from the feed to the editor page, so it fails like any other loosening. A link that is no dependency is accepted the same way: the rule's owner gives the reason, recorded as your CI requires. Reports about custom-kind relations are not in the pinned release yet.

A custom-kind relation that the base already had with the same endpoints, or whose prelude reading breaks no rule, is not reported, even when the change renames the relation, moves it to another module, or renames an endpoint component or resource that the list of decision changes shows as renamed. The quoted error is the one the edit silenced, and `caused by` names the declaration at the base and in the change. [Rule loosening and decision edits](/shapelang/reference/cli/#rule-loosening-and-decision-edits) describes how edits are found and which errors count.

When a base `.shape` file does not parse, no edit is compared, and the run fails with `error: rule loosening and decision edits were not checked: base model file shape/x.shape does not parse with this shp version`; the same CLI section explains it. That failure is not in the pinned release yet; there, the run prints `warning: rule loosening was not checked because the base model could not be read` and can pass.

**Fix.** Restore the base version and change the code instead. The quoted error carries a `Decision` line for each rationale or memory the base model records behind it, quoted as the base wrote it, so a summary rewritten or deleted in the same change does not hide what the edit would undo. [Run Shape in CI](/shapelang/guides/ci/) shows one policy for approving a loosening. If the decision's owner asked for the behaviour, the loosening is their design decision: record their reason as your CI requires.

### `error: decision edit`

Kind `decision_edit` · emitted by `shp check --check-loosening` with `--base-ref` or `--base-model`

```text
error: decision edit

This change narrows rule no_feed_to_drafts.
  base: forbid path feed::Feed -> feed::PrivateDraft over calls or provides
  head: forbid path feed::Feed -> feed::PrivateDraft over provides
Decision (rationale DraftsStayPrivate, why Privacy, owner FeedTeam): "Readers must never see another author's unpublished drafts, so nothing the feed reaches may read private drafts."

Restore the base version and change the code. If the decision's owner asked for this edit, record their reason as your CI requires.

caused by:
  - base shape/feed.shape: rule no_feed_to_drafts
  - shape/feed.shape: rule no_feed_to_drafts
  - shape/feed.shape: change ShowRecommendedDrafts modify rule no_feed_to_drafts

Errors from recorded decisions: decision edit. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

**Cause.** Compared with the base, the change removed or narrowed a recorded decision. Here a `change` block narrowed `no_feed_to_drafts` to `over provides`, so the feed may now call the draft store. The first line says what the change did and names the declaration last: `removes rule`, `narrows rule`, `narrows trait`, `drops final forbids ... from resource`, `removes resource`, `removes` or `rewrites the summary of` a rationale or memory, `retargets`, `drops guards from`, `drops enforcing tests from`, `adds resource ... on the storage of protected resource`, and so on. The `base:` and `head:` lines show both versions, with module-qualified names; a base endpoint that the change renamed shows its new name as `(now ...)`, and an endpoint that resolves to a different declaration than before shows up as a changed name. The `Decision` lines quote the rationales and memories the base records behind an edited rule or resource. `caused by` cites the base and head declarations and, when a `change` entry made the edit, that entry. Unlike `rule loosening`, this error does not depend on the edit silencing anything. This error is not in the pinned release yet. [Rule loosening and decision edits](/shapelang/reference/cli/#rule-loosening-and-decision-edits) lists every edit it reports and the changes it only lists.

**Fix.** Restore the base version of the decision and change the code instead. If the decision's owner asked for the edit, it is their decision: record their reason as your CI requires. [Approve a rule loosening](/shapelang/guides/ci/#approve-a-rule-loosening) shows one policy.

### `error: forbidden effect in source`

Kind `forbidden_effect_in_source` · emitted by `shp check --changed-files F --check-source-effects`

```text
error: forbidden effect in source

This change touches src/history/purge.ts, which performs HardDelete on resource Revision.
src/history/purge.ts:4 targets revisions, the storage of Revision.
Revision has trait AppendOnly.
AppendOnly forbids final HardDelete<Revision>.
evidence: db.deleteFrom("revisions", { createdBefore: before });
Decision (rationale RevisionsAreRecoverable, why Recoverability, owner HistoryTeam): "Writers must always be able to recover an earlier revision, so revisions are never deleted."

caused by:
  - src/history/purge.ts:4: HardDelete on revisions
  - shape/history.shape: resource Revision storage postgres.table
  - shape/history.shape: resource Revision : AppendOnly
  - standard prelude: trait AppendOnly forbids final HardDelete<T>

Errors from recorded decisions: forbidden effect in source. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

**Cause.** A changed source file contains a delete, truncate, or table drop that the [analyzer](/shapelang/guides/analyzer/#gate) recognises, with a static target that names a resource, and a final forbid on that resource, from a trait or a rule, names the effect. Only final forbids of `HardDelete`, `Truncate`, and `DropStorage`, the effects the analyzer reports and `AppendOnly` forbids, are checked this way; a trait on `Revision` that forbids `Delete<T>` protects declared effects only. The second line says how the target was matched: `the storage of` when it equals one of the resource's `storage` values, `the name of` when no `storage` value matched and it equals the resource's name, ignoring case. The error does not depend on the model: the file may be declared, attested, or missing from the model altogether. When a function that cites the file declares the same effect on the same resource, the declared [`forbidden effect`](#error-forbidden-effect) reports it instead. Test code and the rollback of a migration file are skipped; [Source effects](/shapelang/reference/cli/#source-effects) lists what is read.

This error is not in the pinned release yet.

**Fix.** Change the code so it no longer performs the effect on that resource, for example by hiding rows with a tombstone instead of deleting them. If the decision's owner accepts a one-off, such as a seed script that empties `revisions` before loading fixtures, keep the forbid and record their reason as your CI requires; [Approve a rule loosening](/shapelang/guides/ci/#approve-a-rule-loosening) shows a reason line that names `Revision`. If the decision itself changes, for example revisions older than seven years are now to be purged, the owner changes the forbid, which is a decision edit, and the reason is recorded the same way. An attestation or a model that leaves the file out does not clear this error, and under `--check-loosening` neither does removing the trait or changing the resource's `storage`: each is reported as a rule loosening.

### `warning: no implementation governs source paths`

Kind `ungoverned_changed_files` · emitted by `shp check --changed-files` and `shp coverage`; never fails the check

```text
warning: no implementation governs source paths

The changed-file list names 1 file other than a .shape file, but no implementation declares on_change require shape_update, so coverage does not check it against this model.
```

**Cause.** The changed-file list names at least one file that is not a `.shape` file, and no `implementation` in the model declares `on_change require shape_update`. Coverage then checks nothing, so a passing run says nothing about whether the model kept up with the code.

This warning is not in the pinned release yet. There, the same run prints only `Shape check passed.`, so check that at least one implementation, such as the one whose `paths` cover `src/history/**`, declares `on_change require shape_update`; without one, coverage checks nothing.

**Fix.** Add an `implementation` whose `paths` cover the production source and that declares `on_change require shape_update`, as [Governed paths](/shapelang/guides/keep-model-current/#governed-paths) shows.

## Design memory

Shape traits, rationale, memory, guards, and reevaluations are explained in [Design Memory](/shapelang/concepts/design-memory/).

### `error: missing required context`

Kind `missing_required_context` · emitted by `check`

```text
error: missing required context

fn Editor.mergeAutosaves has shape PreserveInline.
PreserveInline requires InlineRationale<fn Editor.mergeAutosaves>.

No matching rationale or memory found.

caused by:
  - editor.shape: fn Editor.mergeAutosaves : PreserveInline
  - standard prelude: PreserveInline requires InlineRationale
```

**Cause.** A function, component, or resource carries a shape trait whose context obligation is unmet. The obligation is met only by a context of the named type, of a kind the trait accepts, whose type target equals the target and whose `applies_to`, when present, equals it too. Each prelude trait fixes the accepted kinds; for example, `PreserveInline` accepts only a `rationale` and `RefactorSensitive` only a `memory`. A trait that declares its own `require_context` produces the same diagnostic, and its `caused by:` names that trait instead of the standard prelude.

**Fix.** Add a `rationale` or `memory` of the named context type, of an accepted kind, for the same target.

### `error: missing required description`

Kind `missing_required_description` · emitted by `check`

```text
error: missing required description

fn Editor.mergeAutosaves has shape RequiresDescription.
RequiresDescription requires a description.

caused by:
  - editor.shape: fn Editor.mergeAutosaves : RequiresDescription
  - standard prelude: RequiresDescription requires description
```

**Cause.** A function has the `RequiresDescription` trait but no non-empty `description`, or declares `description required ""` with an empty string. The second form prints `fn Editor.summarise has shape description required.` `RequiresDescription` also requires a `DescriptionRationale`, which is reported separately as `missing required context`.

**Fix.** Give the function a non-empty `description "…"`.

### `error: invalid context target`

Kind `invalid_context_target` · emitted by `check`

```text
error: invalid context target

memory MergeRefactorConstraint applies to fn Editor.missingFn,
but that target is not declared.

caused by:
  - editor.shape: memory MergeRefactorConstraint
```

**Cause.** The target in a `rationale` or `memory` type, or its `applies_to` target, does not exist. When both name the same missing target, the diagnostic is printed once. A target is `fn`, `component`, `resource`, `implementation`, `rule`, or `relation`. A `change` block that removes the target also produces this diagnostic for every context still attached to it.

**Fix.** Correct the target, declare it, or remove the context.

### `error: context target mismatch`

Kind `context_target_mismatch` · emitted by `check`

```text
error: context target mismatch

rationale editor::MergeAutosavesInline declares fn Editor.mergeAutosaves,
but applies_to references fn Editor.otherMerge.

caused by:
  - editor.shape: rationale MergeAutosavesInline
```

**Cause.** The target in the context type and the `applies_to` target differ. Such a context satisfies no obligation, so a `missing required context` for the intended target can accompany this diagnostic.

**Fix.** Make both targets identical, or drop `applies_to`.

### `error: invalid require_context`

Kind `invalid_require_context` · emitted by `check`

```text
error: invalid require_context

trait ComponentBoundary require_context BoundaryReason<X> is invalid: type parameter X is not declared by the trait.

caused by:
  - editor.shape: trait ComponentBoundary require_context BoundaryReason<X>
```

**Cause.** A trait's `require_context TYPE<T>` names a type parameter the trait does not declare, or one whose bound is not `Fn`, `Function`, `Component`, or `Resource`. The second reason reads `type parameter T has unsupported bound B (expected Fn, Component, or Resource)`. The obligation is dropped rather than silently attached to the wrong target.

**Fix.** Name a declared type parameter and bound it with `Fn`, `Component`, or `Resource`, or leave it unbound to target functions.

### `error: guarded shape changed`

Kind `guarded_shape_changed` · emitted by `check`

```text
error: guarded shape changed

fn Editor.mergeAutosaves is protected by memory MergeRefactorConstraint.
Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."
This change modifies the guarded target.

Required:
  keep the protected shape;
  if the change keeps the decision, add a reevaluation satisfying memory MergeRefactorConstraint, written for this change, whose summary says how;
  if it drops the decision, stop and ask EditorTeam.

caused by:
  - editor.shape: change RefactorMerge modify fn Editor.mergeAutosaves
  - editor.shape: memory MergeRefactorConstraint guards on_change require ReEvaluation<Self>

Errors from recorded decisions: guarded shape changed. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

**Cause.** A `modify` or `remove` entry in a `change` block targets a function, component, resource, relation, rule, or implementation that a `rationale` or `memory` guards, and no valid `reevaluation` satisfies that context. With a base model, an entry that is new in this change needs a reevaluation written for this change, one whose `summary` no base reevaluation has; an entry carried over unchanged from the base accepts any valid one. A comment or layout change inside an entry keeps it carried over. Requiring a reevaluation written for a new entry is not in the pinned release yet; there, any valid reevaluation, even one the base model already has, clears every entry, so check in review that a new entry comes with a reevaluation that records a new review. Editing a declaration in place produces no change event and never triggers this diagnostic. The `Decision` line quotes the guarding context, and the line after it says which guard fired:

- `This change modifies the guarded target.` for `on_change require ReEvaluation<Self>` when the context has no `protects` entries or any entry is not detectable;
- `This change removes shape trait X from the guarded target.` or `This change removes description from the guarded target.` when every `protects` entry is detectable and the change removes one;
- `This change applies the L transform to the guarded target.` for `forbid transform L` when a `modify fn` declares `transform L`.

**Fix.** Read the `Decision` line first. Keep the protected shape if you can. If the change keeps the decision, add a valid `reevaluation` written for this change whose summary says how. If it drops the decision, stop and ask the owner named in the `Required:` block. An attestation never satisfies a guard.

### `error: guarded source changed`

Kind `guarded_source_changed` · emitted by `shp check --changed-files` and `shp coverage`

```text
error: guarded source changed

src/editor/merge.ts changed. It is the source of fn Editor.mergeAutosaves, which is protected by memory MergeRefactorConstraint.
Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."

Required:
  keep this behaviour, or leave src/editor/merge.ts unchanged;
  if the change keeps the decision, add a reevaluation satisfying memory MergeRefactorConstraint, written for this change, whose summary says how;
  if it drops the decision, stop and ask EditorTeam.

caused by:
  - shape/editor.shape: fn Editor.mergeAutosaves
  - shape/editor.shape: memory MergeRefactorConstraint guards on_change require ReEvaluation<Self>

Errors from recorded decisions: guarded source changed. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

When the changed file is a test that the context lists in `enforced_by` (not in the pinned release yet), the first line and the first `Required:` line name the test instead (excerpt):

```text
error: guarded source changed

tests/editor/out-of-order-autosaves.test.ts changed. It is a test that enforces memory MergeRefactorConstraint, which protects fn Editor.mergeAutosaves.
Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."

Required:
  keep the test checking what the decision says, or leave tests/editor/out-of-order-autosaves.test.ts unchanged;
```

**Cause.** A changed file is the `source` of a function that a `rationale` or `memory` guards with `on_change require ReEvaluation`, at the head or at the base, or a test the context lists in `enforced_by` (with a base model, the tests the base lists, whether or not the head still lists them; the base `source` and `enforced_by` triggers are not in the pinned release yet), and no valid reevaluation of that context was written for this change: one whose `summary` no base reevaluation has when there is a base model, or one declared in a changed `.shape` file when there is not. The `summary` comparison is not in the pinned release yet; there, with a base model, a base reevaluation with any field changed, even only `decided_on`, counts as written for this change, so check in review that it records a new review. Each changed file is reported once. `caused by` names the function, or the `enforced_by` line, and the guard clause; a path read from the base model is cited as `base FILE: ...`. [When the guarded code changes](/shapelang/concepts/design-memory/#when-the-guarded-code-changes) lists the guards that do not fire this way, and [Tests that enforce a decision](/shapelang/concepts/design-memory/#tests-that-enforce-a-decision) explains `enforced_by`.

**Fix.** Review the change against the summary on the `Decision` line. If the code, or the test, no longer does what the decision says, change it back. If the change keeps the decision, add a `reevaluation` that satisfies the context and says how, with its evidence. If the change drops the decision, stop and ask the owner. A reevaluation carried over from an earlier change does not count, so write a new one rather than editing the model around the guard. If the edit was not meant to touch the guarded function, move it out of that file or undo it.

### `error: guarded function has no source`

Kind `guarded_function_without_source` · emitted by `check`

```text
error: guarded function has no source

fn Editor.mergeAutosaves is protected by memory MergeRefactorConstraint, but it names no source file, so editing its code cannot fire the guard.

Required:
  add a source line to fn Editor.mergeAutosaves that names the file holding its code.

caused by:
  - shape/editor.shape: fn Editor.mergeAutosaves
  - shape/editor.shape: memory MergeRefactorConstraint guards on_change require ReEvaluation<Self>
```

**Cause.** A `rationale` or `memory` guards a function with `on_change require ReEvaluation`, the guard can fire on a source edit, and the function has no `source`. A guard can fire on a source edit when it has no `protects` entries, or an entry the checker cannot match against a change ([Narrowing a guard with protects](/shapelang/concepts/design-memory/#narrowing-a-guard-with-protects)). A guard whose `protects` names only built-in shape traits such as `RefactorSensitive`, `AppendOnly`, traits declared in the model, or `description` never fires on a source edit, so its function needs no `source`; other prelude traits, such as `Persistent`, still let it fire. [`guarded source changed`](#error-guarded-source-changed) fires on edits to the file a function's `source` names, so without one the guard could only fire on a `change` declaration, and editing the code would pass unnoticed. This error is not in the pinned release yet. Deleting the `source` line of a guarded function also raises this error, and so does a `modify fn` entry that leaves out `source`, because the entry replaces the whole function. In that case the `Required:` line names the entry (excerpt):

```text
Required:
  restate the source line in the change entry that rewrites fn Editor.mergeAutosaves, since the entry replaces the whole function (shape/editor.shape: change RefactorMerge modify fn Editor.mergeAutosaves).
```

The error prints no `Decision` line and is not counted in the closing line: it is a fix to the model, not a decision to weigh.

**Fix.** Add a `source` line naming the file that holds the function's code, or restate it in the `modify fn` entry.

### `error: invalid reevaluation`

Kind `invalid_reevaluation` · emitted by `check`

```text
error: invalid reevaluation

reevaluation editor::MergeRechecked is invalid: missing evidence.

caused by:
  - editor.shape: reevaluation MergeRechecked
```

**Cause.** A `reevaluation` is incomplete. Each reason is its own diagnostic:

- `missing satisfies`, or `unknown satisfied memory` / `unknown satisfied rationale` when the named context does not exist;
- `missing outcome`, `missing summary` (absent or blank), `missing evidence`, `missing reviewer`, `missing decided_on`;
- `missing approver required by policy`, when a `policy { require approver }` exists and the satisfied memory is `sensitive`;
- `unknown reviewer role X`, `unknown approver role X`, once any `role` is declared.

An invalid reevaluation satisfies no guard.

**Fix.** Supply the missing members, declare the role, or correct the `satisfies` name.

### `error: invalid review_by`

Kind `invalid_review_by` · emitted by `check`

```text
error: invalid review_by

memory MergeRefactorConstraint has review_by "next quarter", which is not a YYYY-MM-DD calendar date, so it would never fall due.
Write the date as YYYY-MM-DD, for example "2026-08-18".

caused by:
  - editor.shape: memory MergeRefactorConstraint review_by "next quarter"
```

**Cause.** A `rationale` or `memory` has a `when { review_by "…" }` value that is not a real ISO calendar date: free text, an unpadded date such as `2026-8-18`, or an impossible one such as `2026-02-30`. Freshness compares only real dates, so such a value would never fall due. This is reported on every run, with or without the freshness flags.

This error is not in the pinned release yet.

**Fix.** Write the date as `YYYY-MM-DD`, or remove the `when` block if the entry has no review date.

### `error: stale design memory`

Kind `stale_memory` · emitted by `shp check --as-of` or `--strict-freshness`; listed by `shp obligations` with the same flags

```text
error: stale design memory

memory MergeRefactorConstraint protects fn Editor.mergeAutosaves.
Its review_by date 2026-01-01 is before 2026-05-30.

Required:
  review the design memory and update review_by, or replace it with a reevaluation.

caused by:
  - editor.shape: memory MergeRefactorConstraint
```

**Cause.** Freshness checking is on and a `rationale` or `memory` has a valid ISO `review_by` date strictly before the reference date. Without the freshness flags this diagnostic never appears; the flags are described in [CLI Reference](/shapelang/reference/cli/#freshness).

**Fix.** Review the entry and move its `review_by` forward, or remove the date. A `reevaluation` that satisfies the entry does not clear this diagnostic.
