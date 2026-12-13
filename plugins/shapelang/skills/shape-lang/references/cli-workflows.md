# CLI Workflows

Use this when choosing, sequencing, or interpreting `shp` commands. The released binary is `shp`; inside this repository, `bun shp ...` is equivalent for local development.

## Contents

- [Command Matrix](#command-matrix)
- [Validation Recipes](#validation-recipes)
- [Output Patterns](#output-patterns)
- [Counterexamples](#counterexamples)

## Command Matrix

| Command | Use it for | Do not use it for |
| --- | --- | --- |
| `shp check [--allow-unknown-effects] [--changed-files changed.txt] [--base-ref REF \| --base-model DIR] [--check-loosening] [--check-source-effects] [--check-cited-paths] [--as-of YYYY-MM-DD \| --strict-freshness] [files...]` | Full model validation and diagnostics. Draft mode makes only explicit unknown effects non-fatal; a base counts only current attestations; `--check-loosening` reports rule edits that let a change pass and, not in the pinned release yet, every removed or narrowed recorded decision; `--check-source-effects` fails when changed source deletes, truncates, or drops a table that a final forbid protects, whatever the model says about it (not in the pinned release yet; use it once `shp check --help` lists it); `--check-cited-paths` rejects missing cited files and, not in the pinned release yet, an implementation `paths` glob or binding glob that matches no file; freshness flags make stale design memory fail. | Formatting, or source analysis beyond the lexical `--check-source-effects` scan. |
| `shp coverage --changed-files changed.txt [--base-ref REF \| --base-model DIR] [files...]` | Enforcing global model updates or attestations for governed changed files. | Normal validation without a changed-files list. |
| `shp attest prune (--base-ref REF \| --base-model DIR) [files...]` | Deleting attestations that are unchanged from the base, the ones `check` reports as stale. | Removing an attestation written for the current change. |
| `shp fmt [--check] [files...]` | Canonical formatting or review-safe format checks. | Semantic validation. |
| `shp explain SYMBOL [files...]` | Inspecting derived facts for a resource, component, function, relation, rationale, or memory, and for a rule, trait, or reevaluation (not in the pinned release yet). A rule shows the `Decision` line of the rationale or memory on it; a component also lists the decisions on its functions and the rules that bind it (not in the pinned release yet). | Proving source code correctness. |
| `shp decisions [--changed-files changed.txt] [--expand-reachable-rules] [paths...]` | Listing the decisions the model records for the files a change edits, with each decision's text and owner, and whether `check --changed-files` will require a reevaluation. A rule bound only through reachability takes one line unless `--expand-reachable-rules` is given. Not in the pinned release yet; use it once `shp --help` lists it. | Gating a change, which is `shp check`, or proving that a file is safe to change. |
| `shp graph all [--kind KIND] [files...]` / `shp graph show SYMBOL [--kind KIND] [files...]` / `shp graph stats [--kind KIND] [files...]` | Inspecting the whole hypergraph, focused symbol incidence, or aggregate counts. | Effect or Memory Guard checks. |
| `shp memory [files...]` | Listing active rationale/memory entries by protected target, and every rule with its clauses (the rule listing is not in the pinned release yet). | Determining whether a guarded change is valid by itself. |
| `shp obligations [--strict-freshness] [files...]` | Listing open rationale, memory, description, reevaluation, and guarded-change work; with `--strict-freshness`, also stale design memory. | Replacing `shp check`; it filters only selected diagnostics. |
| `shp author --changed-files changed.txt --component Name` | Scaffolding a conservative global model draft. | Producing final reviewed effect summaries without human review. |
| `shp author ... --prompt` / `shp author ... --critic-prompt proposed.shape` | Building provider-neutral author and critic prompts from checked local context. | Invoking a model or replacing deterministic checks. |
| `shp analyze [--shape-files files] source-files...` | Advisory source hints, symbol attribution, and comparison of suspected targets against declared resource names/storage aliases and effects. | Making the analyzer the source of truth. |
| `shp ast source [--out-dir DIR] [--check] source-files...` | Generating or freshness-checking source-backed AST Shape context with anchors, fingerprints, candidate effects, and source refs. | Replacing reviewed architecture claims; generated functions stay `effects unknown`. |
| `shp ast json [--include-ast-layer] ast.json` | Adapting normalized AST JSON from another parser into Shape drafts. | Asking Shape to parse source files or invent missing AST token data. |
| `shp lsp` | Starting the editor language server over standard input/output. | Running an interactive terminal UI. |
| `shp --help` | Confirming the available CLI on the current machine. | Assuming old skill docs are newer than the binary. |

## Validation Recipes

Baseline validation after editing `.shape` files:

```bash
shp fmt --check
shp check
```

Draft-only validation while explicit `effects unknown` claims remain:

```bash
shp check --allow-unknown-effects
```

This changes only the unknown-effect diagnostic to a warning. It never makes
other parse, semantic, guard, binding, or coverage failures non-blocking. Finish
accepted work with strict `shp check`.

Changed-source coverage validation when changed files are available:

```bash
shp coverage --changed-files changed.txt
```

Combined semantic and coverage validation:

```bash
shp check --changed-files changed.txt
```

When a base is available, use the same base as the changed-file list:

```bash
shp check --changed-files changed.txt --base-ref <base> --check-cited-paths
shp attest prune --base-ref <base>
shp check --changed-files changed.txt --base-ref <base> --check-loosening
```

Add `--check-source-effects` to the last command once `shp check --help` lists
it. It is not in the pinned release yet, and the pinned release rejects the
unknown flag with exit 2 and checks nothing.

Pruning removes attestations already present at the base; it does not supply
evidence for the current change. Stale-attestation warnings alone do not block
a check, but stale attestations cannot satisfy coverage or bindings. With a
changed-file list, editing a guarded function's source file, or a test its
memory or rationale lists in `enforced_by` (once `shp check --help` mentions
`enforced_by`), requires a reevaluation written for this change even when the
Shape declaration is unchanged.

`--check-loosening` needs `--base-ref` or `--base-model`. It restores individual
base rule-layer declarations, trait lists, and resource `storage` values, and
reports, as `error: rule loosening`, each edit whose restoration makes the
check fail. It also compares the base and head models and reports, as
`error: decision edit`, each of these edits whether or not it hides an error:

- a removed or narrowed rule, or a narrowed trait;
- a final forbid a resource lost, whether a trait left its list or the trait
  changed; deleting a trait declaration is reported only through the resources
  that lose its forbids;
- a removed memory or rationale, or one whose summary, `why`, owner, or target
  changed, whose guards, `protects`, forbidden transforms, or `enforced_by`
  tests were reduced (a moved test is only listed), or that dropped `sensitive`;
- a removed `on_change` implementation or binding, or an implementation that
  dropped its `on_change`;
- a new resource on the storage of a protected one.

A relation whose kind changed from a prelude kind to a custom kind is read with
its base kind, and a new custom-kind relation as `calls` or `provides`; either
is reported as a rule loosening when that reading breaks a rule. Renames and
additions are listed under `Decisions changed in this change:` and do not fail.
A base file that does not parse fails the check. Decision edits, the `storage`
restore, custom-kind relation readings, and the base-parse failure are not in
the pinned release yet; there, only rule loosening is reported. Passing it does
not prove that every semantic weakening is safe; use contract review for that
question.

Restore a weakened rule or decision unless its owner asked for that change. An
edit the owner asked for still fails the check, by design. Record the owner's
reason as the repository's CI requires; the policy the Shape CI guide shows is
one line per reported edit, under a `## Rule loosening` heading in the pull
request body, naming the declaration. Never write that reason, or add an
approval label, unless the owner asked, and link to where they asked.

`--check-source-effects` is not in the pinned release yet; use it once
`shp check --help` lists it. It needs `--changed-files`. It scans each changed source
file that still exists with the lexical analyzer and reports, as
`error: forbidden effect in source`, a delete, truncate, or drop whose static
table name matches a resource's `storage` value, or failing that equals the
resource's name ignoring case, when a final forbid on that resource rules the
effect out. So `revisions` matches `Revision` only through
`storage postgres.table("revisions")`. It skips test code and the rollback of a
migration file, and it does not see a table name held in a variable. Change the
code; do not edit the resource's `storage` or traits to clear it, which
`--check-loosening` reports.

Guarded refactor review, before and after editing a guarded function's code:

```bash
shp decisions src/editor/merge.ts tests/editor/out-of-order-autosaves.test.ts
shp explain Editor.mergeAutosaves
shp memory
shp check --changed-files changed.txt --base-ref <base>
```

`decisions` is not in the pinned release yet; skip it until `shp --help` lists
it, and rely on `explain` and `memory`. Do not stop at `shp obligations`: it
lists only guards that a `change` entry fires, so on a code-only refactor, or an
edit to a test listed in `enforced_by`, it reports none. `check --changed-files`
is what fires a guard on those edits.

Reproducible freshness sweep:

```bash
shp obligations --as-of 2026-07-29
shp check --as-of 2026-07-29
```

Use `--strict-freshness` only when current UTC time is intentionally part of
an interactive workflow.

Investigate why a resource or function fails:

```bash
shp explain AuditEvent
shp explain RequestHandler.buildDecision
```

Investigate the relations incident to a symbol, or the whole hypergraph:

```bash
shp graph all
shp graph stats
shp graph all --kind calls
shp graph show RequestHandler
shp graph show RequestHandler --kind calls
```

Start with `shp graph show SYMBOL` for a focused question. Use `shp graph stats`
when model size, relation-heavy work, or a global rule makes aggregate context
material.

Compare source hints with declared effects:

```bash
shp analyze --shape-files shape/system/audit.shape src/audit/purge.ts
```

Read analyzer warning kinds precisely:

- a missing-effect warning says the attributed function lacks the hinted effect;
- a target mismatch says the effect kind exists but its declared resource or
  storage alias does not match the suspected source target; and
- attribution ambiguity says the source hint cannot be assigned to one declared
  function safely.

Do not erase target or attribution evidence by rewriting all three as "missing
effect." Inspect the source symbol and the resource's declared storage aliases
before updating authored Shape.

Refresh committed generated AST context when the repository has an AST workflow:

```bash
bun run ast:generate
bun run ast:check
```

Check generated AST context without writing files:

```bash
shp ast source --out-dir shape/generated/ast --check src/audit/store.rs
```

Swift files use `.swift` inference and `--language swift` with the bundled
syntax parser. Drafts include protocol requirements, extensions, overloads, and
computed properties such as SwiftUI `body`. They keep unknown effects and omit
inferred Swift calls and effect candidates. Do not treat these drafts as
compiler type resolution, macro expansion, active build-condition selection, or
Swift support in `shp analyze`.

Scaffold a global model draft, then review and fold it into the owning model file:

```bash
shp author --changed-files changed.txt --component AuditStore --module audit
```

The scaffold is intentionally conservative. Replace `effects unknown` only when evidence supports a complete summary.

Build provider-neutral author and critic context without sending it to a model:

```bash
shp author --changed-files changed.txt --component AuditStore \
  --diff change.diff --prompt --shape-files shape/audit.shape
shp author --changed-files changed.txt --diff change.diff \
  --critic-prompt proposed.shape --shape-files shape/audit.shape
```

The author proposes; the critic challenges. Both outputs are context bundles,
not checker verdicts. Apply human judgment, then run strict deterministic checks.

Start an editor integration:

```bash
shp lsp
```

Configure the editor to speak Language Server Protocol over stdio. Keep CLI
validation in CI; editor diagnostics are an authoring aid.

## Output Patterns

Good `memory` output to inspect before a refactor. The summary is the decision the refactor must keep:

```text
Memory Guards

fn Editor.mergeAutosaves
  memory MergeRefactorConstraint
  type: RefactorConstraint
  status: Explained
  confidence: High
  owner: EditorTeam
  summary: "The sync library sends autosaves out of order, so keep the sort."
```

The pinned release prints no `summary:` line here or in `explain`; read the
summary in the `.shape` file.

Good `obligations` output to drive fixes. Keep the sort first; add the reevaluation only when the change keeps the summary, and ask `EditorTeam` when it does not:

```text
Open Shape Obligations

guarded changes:
  fn editor::Editor.mergeAutosaves changed; requires reevaluation satisfying memory MergeRefactorConstraint
```

`obligations --strict-freshness` also surfaces stale design memory:

```text
stale design memory:
  memory BridgeDelayConstraint review_by 2026-01-01 is before 2026-06-01
```

Good analyzer warning to review, not blindly copy:

```text
warning: analyzer hint missing from shape effects

fixtures/source/audit_purge.ts:2 suggests HardDelete.
evidence: return db.deleteFrom("audit_events");
```

## Counterexamples

Do not run coverage without changed files:

```bash
shp coverage
```

Do not treat analyzer output as a patch:

```text
Analyzer says HardDelete, therefore the model is correct.
```

Instead, inspect the source and add a reviewed `effects complete` entry with evidence.

Do not use `fmt` without intent during review:

```bash
shp fmt
```

Use `shp fmt --check` unless the task is explicitly to rewrite formatting.

Do not stop at `shp obligations`:

```bash
shp obligations
```

`obligations` filters selected diagnostics. Always finish semantic validation with `shp check`.

Do not assume an imported pack is thereby active. Packs under default Shape
discovery are active; imports control name resolution. Validate the full
discovered model so path rules, vendor contracts, and final forbids remain in
force.
