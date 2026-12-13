---
title: CLI Reference
description: Every shp command with its flags, output streams, and exit codes, plus file discovery and language-server setup.
---

This page describes `shp` as built from the main branch, which can be ahead of the pinned release, version `0.10.0` / tag `v0.10.0`. Checks and flags added since that release are noted as not in the pinned release yet; `shp --help` lists what an installed binary has. Every command accepts `--help` (`-h`). `shp --version` (`-v`) prints the installed version.

## Commands

| Command | Purpose |
| --- | --- |
| [`check`](#shp-check) | Run the semantic checks; with `--changed-files`, also coverage and bindings. |
| [`coverage`](#shp-coverage) | Run the semantic checks plus changed-file coverage, without bindings. |
| [`attest prune`](#shp-attest-prune) | Delete the attestations that are unchanged from a base model. |
| [`fmt`](#shp-fmt) | Rewrite Shape files in canonical form, or check that they already are. |
| [`explain`](#shp-explain) | Print the derived facts and incident relations for one symbol. |
| [`decisions`](#shp-decisions) | List the recorded decisions that apply to files, and whether editing them needs a reevaluation. |
| [`graph`](#shp-graph) | Print the relation hypergraph, one symbol's incident relations, or aggregate counts. |
| [`inspect`](#shp-inspect) | Export the effective Shape model as deterministic, versioned JSON. |
| [`lsp`](#shp-lsp) | Serve diagnostics and editor requests over the Language Server Protocol. |
| [`memory`](#shp-memory) | List every rationale and memory grouped by target, and every rule with its clauses. |
| [`obligations`](#shp-obligations) | List open design-memory obligations. |
| [`author`](#shp-author) | Emit a conservative draft, an authoring prompt, or a critic prompt with advisories. |
| [`analyze`](#shp-analyze) | Scan source for destructive-operation hints, optionally against declared effects. |
| [`ast`](#shp-ast-source-and-shp-ast-json) | Generate a conservative Shape draft from source files or from AST JSON. |
| [`update`](#shp-update) | Replace a locally installed released binary with another GitHub release. |

## File discovery

With no file arguments, the commands that read the Shape model (`check`, `coverage`, `fmt`, `explain`, `graph`, `inspect`, `memory`, and `obligations`) read every file matching `shape/**/*.shape` under the working directory. `decisions` always reads that set, because its arguments are the repository files to look up. The scan is recursive, sorted, and includes vendored domain packs under `shape/vendor/` (see [Domain Packs](/shapelang/guides/domain-packs/)). Explicit file arguments replace discovery entirely: only the named files are read, so omitting a file drops its declarations and rules from the check.

`analyze --shape-files` and `author --shape-files` never discover; they read only the comma-separated list they are given. `shp lsp` discovers per workspace folder, as described in [its entry](#shp-lsp).

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | The command completed. For `check` and `coverage`, no blocking diagnostic remains; stale-attestation and ungoverned-path warnings (the latter not in the pinned release yet) never block, and unknown-effects warnings do not block under `--allow-unknown-effects`. For `fmt`, every file is formatted. For `analyze --shape-files`, no warnings. The listing commands (`explain`, `decisions`, `graph`, `memory`, `obligations`, `inspect`) exit `0` whenever their input parses, even when the model has errors or open obligations. Critic advisories and AST warnings also exit `0`. |
| `1` | Semantic, coverage, binding, or freshness diagnostics; `check` finding no Shape files when given `--changed-files`, `--base-ref`, or `--base-model` (not in the pinned release yet); `decisions` finding no Shape files; a `fmt` parse failure or unformatted file; analyzer warnings; `ast source` Tree-sitter parse errors without `--allow-parse-errors`, or stale files under `--check`; `update` download, checksum, extraction, version-verification, or replacement failures; unexpected internal errors. |
| `2` | Unknown or missing flags and arguments; unreadable input files; Shape parse errors in `check`, `coverage`, `explain`, `decisions`, `graph`, `memory`, `obligations`, `inspect`, and `analyze --shape-files`; an invalid `--as-of` date; `inspect` without `--json`; `decisions` with neither a path nor `--changed-files`, or with a directory as a path; invalid `author` inputs; conflicting `ast` flags and AST generation errors other than parse errors; for `update`, an unsupported platform, an invalid version, a requested version older than the installed one, an invalid `--path` target, or a default target that is a `bun` executable. |

Successful output goes to stdout and failing output to stderr, with these exceptions:

- When the only diagnostics left are stale-attestation warnings, ungoverned-path warnings (not in the pinned release yet), or unknown-effects warnings under `--allow-unknown-effects`, they go to stdout, followed by `Shape check passed with warnings.` When the same run also has a blocking diagnostic, the warnings go to stderr with it.
- Critic advisories and AST warnings go to stderr while the command exits `0`.
- Base-model warnings, such as an unparsable base model file, go to stderr even when the check passes. Under `--check-loosening`, an unparsable base model file also fails the check (not in the pinned release yet).
- `shp lsp` reserves stdout for protocol messages.

## shp check

```text
shp check [--allow-unknown-effects] [--changed-files changed.txt] [--base-ref REF | --base-model DIR] [--check-loosening] [--check-source-effects] [--check-cited-paths] [--as-of YYYY-MM-DD | --strict-freshness] [files...]
```

Parses the Shape model and runs every semantic check. With `--changed-files`, it also runs coverage and bindings, which makes it the single gate recommended for CI.

| Flag | Meaning |
| --- | --- |
| `--allow-unknown-effects` | Allow `effects unknown` as a non-fatal warning while validating drafts. See [Draft validation](#draft-validation). |
| `--changed-files changed.txt` | Path to a newline-delimited changed-file list. Enables coverage, bindings, and guards on edited function sources. |
| `--base-ref REF` | Compare attestations against the Shape model at the merge base of `REF` and `HEAD`, read from git. See [Base model](#base-model). |
| `--base-model DIR` | Compare attestations against a copy of the base model in `DIR`, kept at repository paths. Cannot be combined with `--base-ref`. |
| `--check-loosening` | With `--base-ref` or `--base-model`, fail when an edit to a rule, trait, design memory, or governed path is what lets the model pass, and when the change removes or narrows a recorded decision (a rule or trait, a final forbid, a memory or rationale, an `on_change` implementation or binding; not in the pinned release yet). See [Rule loosening and decision edits](#rule-loosening-and-decision-edits). |
| `--check-cited-paths` | Fail when a cited `source`, `evidence`, `observed`, or `enforced_by` path is not a file in the git repository, or an implementation or binding glob (`paths`, `when_changed`, `require_changed`) matches none (`enforced_by` and globs: not in the pinned release yet). See [Cited paths](#cited-paths). |
| `--check-source-effects` | With `--changed-files`, read each changed source file lexically and fail when it deletes, truncates, or drops a resource that a final forbid protects (not in the pinned release yet). See [Source effects](#source-effects). |
| `--as-of YYYY-MM-DD` | Freshness reference date (ISO `YYYY-MM-DD`); enforces stale design memory deterministically. See [Freshness](#freshness). |
| `--strict-freshness` | Shorthand for `--as-of` today (UTC); fails when `review_by` is before today. |
| `files...` | Shape files to read. Defaults to `shape/**/*.shape`. |

The changed-file list holds one path per line, relative to the working directory. Surrounding whitespace and blank lines are ignored, `\` becomes `/`, a leading `./` is dropped, and absolute paths are made relative to the working directory. Write it with `git diff --name-only --no-renames`, so that a moved file lists its old path as well as its new one. Without the flag, or with an empty list, coverage, bindings, and source-edit guards check nothing. A run with `--base-ref` or `--base-model` but no `--changed-files` says so on stderr, `note: coverage, bindings, guarded sources and source effects were not checked: no --changed-files`, and its exit code is unchanged. When the list names a file other than a `.shape` file and no implementation declares `on_change require shape_update`, the check prints [`warning: no implementation governs source paths`](/shapelang/reference/diagnostics/#warning-no-implementation-governs-source-paths), which does not fail it. That warning is not in the pinned release yet; there, the run passes without it, so check that at least one implementation declares `on_change require shape_update`, or coverage checks nothing. A guarded function whose `source` file is in the list, or a decision whose `enforced_by` test is in it, needs a reevaluation written for this change; see [When the guarded code changes](/shapelang/concepts/design-memory/#when-the-guarded-code-changes) and [Tests that enforce a decision](/shapelang/concepts/design-memory/#tests-that-enforce-a-decision). What counts as covered is described in [Keep the Model Current](/shapelang/guides/keep-model-current/).

With no file arguments and no `.shape` file under `shape/`, the command has nothing to check. It prints `error: no Shape files found under shape/ in DIR; nothing was checked` and exits `1` when `--changed-files`, `--base-ref`, or `--base-model` is given, since a change compared against no model must not pass. Otherwise it prints the same text as a `warning:` and passes. Neither is in the pinned release yet; there, a run with no Shape files prints `Shape check passed.` and exits `0`, even with `--changed-files`.

A passing run prints `Shape check passed.` to stdout. A failing run prints its diagnostics to stderr and exits `1`; each diagnostic's form is catalogued in [Diagnostics](/shapelang/reference/diagnostics/). When any file fails to parse or cannot be read, the command reports only the parse errors and exits `2` without running semantic checks. A missing or unreadable changed-file list also exits `2`.

```bash
shp check
shp check --changed-files changed.txt
shp check --changed-files changed.txt --base-ref origin/main
shp check --changed-files changed.txt --base-ref origin/main --check-loosening
shp check --changed-files changed.txt --base-ref origin/main --check-cited-paths --check-loosening --check-source-effects
shp check --as-of 2026-05-30 shape/editor.shape
```

### Base model

With `--base-ref REF`, the CLI reads the base model from git at the merge base of `REF` and `HEAD`: every `.shape` file under `shape/` except generated AST, plus the files named on the command line. It reads all of `shape/` even for a narrower check, so an attestation moved out of a file the check does not name is still found. With `--check-loosening` it also reads the generated AST files, so a rule or memory that names a generated declaration resolves the same way in the base and in the change. An attestation satisfies coverage or bindings only when its kind, path, and reason are new relative to the base. Each attestation carried over unchanged is reported as `warning: stale attestation`, which does not fail the check. `--base-model DIR` reads the same paths from `DIR`, a copy of the base kept at repository paths, for example `git archive <base> shape | tar -x -C DIR`. A `DIR` with no `.shape` files at those paths exits `2`.

Without either flag, an attestation counts whenever its `.shape` file is in the changed-file list, so an unrelated edit to that file revives every attestation in it. Pass a base in CI. If a base `.shape` file cannot be parsed, for example after a grammar change, the CLI prints a warning and falls back to that declaring-file rule; with `--check-loosening` the run also fails, as [Rule loosening and decision edits](#rule-loosening-and-decision-edits) describes (not in the pinned release yet). An unresolvable `REF` exits `2`.

### Rule loosening and decision edits

A change can make a failing check pass by editing the decisions instead of the code: removing `AppendOnly` from a resource so a purge job is allowed, deleting or narrowing a `forbid path` rule, taking the guard off a memory, rewriting a memory's summary to say the old constraint no longer holds, or narrowing an implementation's `paths` so an edited file is no longer governed. `--check-loosening` reports each such edit. It needs `--base-ref` or `--base-model`; without one, the command exits `2`.

It runs two comparisons against the base and fails with an error for each edit it finds. The pinned release runs only the second, rule loosening; decision edits, the list of decision changes, and the failure when the base does not parse are not in the pinned release yet.

**Decision edits.** The checker lowers the base and the changed model, with every `change` block applied and every name resolved, and compares them. These edits fail the check with [`error: decision edit`](/shapelang/reference/diagnostics/#error-decision-edit), whether or not anything depends on them:

- a `rule` removed, at the top level or by a `change` entry;
- a rule narrowed: one of its `forbid` clauses is gone or covers fewer relation kinds and no other rule forbids it, a bare `forbid hypercycle` was limited to named kinds, an `except` was added, a `when` condition was added, or an endpoint now resolves to a different declaration, for example a local resource that shadows the imported one the rule used to name;
- a `trait` narrowed: one of its forbids is gone or no longer `final`;
- a final forbid a resource had at the base and no longer has, whether a trait was removed from its list, the trait was edited, or a `change` replaced the resource; a resource with traits that is removed outright is reported as removed, with the forbids it took with it;
- a `rationale` or `memory` removed, or its `summary`, `why`, owner, or target changed, its `guards`, `protects`, forbidden transforms, or `enforced_by` tests reduced, or `sensitive` dropped;
- an `implementation` with `on_change` removed or its `on_change` dropped, and a `binding` removed;
- a new resource whose `storage` value, such as `postgres.table("private_drafts")` or `http.route("/stories/:id")`, is the storage of a base resource that a rule names or a final forbid protects. Rules and final forbids name resources, not tables or routes, so code reading the drafts table through a second resource on it would escape a path rule. Two resources on one table can be honest, which is why the report asks for the owner's reason rather than rejecting the model. This report is not in the pinned release yet.

Each report prints the base and head versions, then the decisions the base records behind the edited rule or resource. When a `change` entry made the edit, `caused by` names that entry too. Renames and moves are followed and listed, not reported as edits; [Rule Evaluation](/shapelang/inside-shape/rule-evaluation/#registry) describes how they are matched. Declarations in generated AST modules are left out.

Some decision changes are listed but never fail the check, because routine work makes them: added grants, new reevaluations, added rules, traits, memories, rationales, implementations and bindings, renames, moves, rule splits, removed traits (a resource that loses forbids with one is reported), widened rules, added guards, and changes to `review_by`, `status`, and `confidence`. A reevaluation whose `evidence` names an enforcing test the same change edits is listed too, so a reviewer sees when a review cites a test rewritten in the change it approves. A base reevaluation the change edits is listed as rewritten, with the fields that changed, and an `enforced_by` test that the change deletes while the line names a new file it adds is listed as moved rather than reported as dropped. They print under `Decisions changed in this change:`, one line each, before the closing line or `Shape check passed.`:

```text
Decisions changed in this change:
  - memory MergeRefactorConstraint: review_by 2027-06-30 -> 2028-06-30

Shape check passed.
```

**Rule loosening.** The second comparison finds edits that let the change pass. The rule layer says what is allowed: `trait`, `rule`, `memory`, `rationale`, `implementation`, `binding`, `role`, and `policy` declarations, the trait lists on resources, components, and functions, and each resource's `storage` values, which tie the resource to the tables that `--check-source-effects` matches (`storage` values: not in the pinned release yet). Everything else describes the code and is taken as the change wrote it: the rest of each resource, components, grants, functions, effects, relations, `change` and `reevaluation` declarations, and attestations. For each top-level rule-layer declaration that the change removed or edited, each trait it removed from a list, and each `storage` value it removed or changed, the checker puts back the base version on its own and checks again. An error that appears only with the base version restored was silenced by that edit, and the check fails with `error: rule loosening`, which quotes the silenced error. When errors come back only with several edits restored together, one more diagnostic names them all. Added declarations and traits are never restored; a trait that takes the name of a prelude trait and drops one of its final forbids is rejected by lowering instead ([`weakened prelude trait`](/shapelang/reference/diagnostics/#error-weakened-prelude-trait), not in the pinned release yet). Each restored edit costs one more check, and a change with no rule-layer edits costs nothing. When a rule loosening names a declaration, the decision edit for the same declaration is not printed again.

**Custom-kind relations.** Relations describe the code, but a relation of a custom kind is invisible to path, provider, and cycle rules, so a change could model a forbidden dependency as `kind invokes` and pass. The checker compares the relations of the lowered base and head models, so a relation added or edited in a `change` block counts, and so does one written with `connects { … }`. It reads each relation of a custom kind in one of two ways:

- A relation whose base kind was a prelude kind, or a new relation with the same endpoints as a prelude-kind relation the change removed, is read with that prelude kind, such as `This change replaces kind calls with custom kind invokes in relation RecommenderCallsDraftStore.` followed by `Read with its base kind calls, it breaks rule no_feed_to_drafts:`.
- A relation the change adds, or whose endpoints it changes, is read one pair of neighbouring endpoints at a time, in the order written: `calls` between two components, and `provides` between a component and a resource, from the component whichever comes first. Other pairs are not read. The report reads `This change adds custom-kind relation StoryMirrorServesStories.` followed by `Read as provides, it breaks rule publisher_only_story_endpoint:`.

When the reading raises a new `forbidden provides`, `forbidden path`, or `forbidden hypercycle`, the check fails with `error: rule loosening`. Nothing in the model says whether a new custom-kind relation is a dependency or only a link, such as a link from the feed to the editor page, so it fails either way; a link that is no dependency is accepted like any other loosening, with the reason its owner gives, recorded as your CI requires. A custom-kind relation that the base already had with the same endpoints, or whose reading breaks no rule, is not reported. That holds when the change renames the relation or moves it to another module, and when it renames an endpoint component or resource listed as renamed under `Decisions changed in this change:`. This check is not in the pinned release yet.

A resource that the change renamed keeps its base traits for this comparison when the rename can be told from ownership: exactly one component that owned it at the base owns exactly one new resource instead. So renaming `Revision : AppendOnly` to `Ledger` and dropping the trait is reported as removing `AppendOnly` from `Revision (renamed Ledger)`.

Only errors that mean a rule rejected the model count as silenced. Name and validation errors, such as `unknown <kind>` when a restored rule names a component the change renamed, are not, nor is `stale design memory`, because moving `review_by` forward after a review is how it is cleared. With `--check-cited-paths`, a coverage or binding error about a changed file that is no longer in the repository is not counted, so narrowing `paths` to follow a moved directory passes. Without it, the same move passes when the functions that cited the deleted files now cite their new paths; see [Moved files](/shapelang/guides/keep-model-current/#moved-files). Narrowed implementation paths are reported only through this comparison. `function outside its implementation` counts only when the function's file is held by an implementation of another component, so widening a component's `paths` over another component's file to clear that error is a rule loosening, while widening them over a new file of the same component is not. This error is not in the pinned release yet.

Neither comparison can tell whether someone asked for an edit; review decides that. A decision edit that the owner asked for still fails the check, and the reason is recorded as your CI requires; [Run Shape in CI](/shapelang/guides/ci/) shows one policy. Neither sees a model that describes the code wrongly, and neither stops a change from adding its own reevaluation: a rewritten summary is reported, but whether the reason given for it is true is for review.

With file arguments, decision edits are compared only for the named files, so the decisions in a base file the check does not name are not reported. If a base `.shape` file cannot be parsed, for example after a grammar change, the run fails with `error: rule loosening and decision edits were not checked: base model file shape/x.shape does not parse with this shp version` after its other output, warnings included, and exits `1` even when the rest passes. The `base-model` reason a CI script asks for then covers the whole comparison, so review reads the `.shape` diff by hand.

### Source effects

This flag is not in the pinned release yet; use it once `shp check --help` lists it. With `--check-source-effects`, the CLI reads every file in the changed-file list that still exists and ends in `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`, or `.sql`, governed or not, and scans it with the same lexical analyzer as [`shp analyze`](#shp-analyze). It passes the hints to the checker, which opens no files. A hint with a static target that names a resource, by a `storage` value or failing that by the resource's name, fails the check with [`error: forbidden effect in source`](/shapelang/reference/diagnostics/#error-forbidden-effect-in-source) when a final forbid on that resource, from a trait or a rule, names the effect. It fails whether the model declares the function, attests the file, or leaves it out. Only final forbids of `HardDelete`, `Truncate`, and `DropStorage`, the effects the analyzer reports and `AppendOnly` forbids, are checked against source; a trait on `Revision` that forbids `Delete<T>` or `Purge<T>` protects declared effects only. When a function that cites the file declares the same effect on the same resource, the declared `forbidden effect` already reports it, and the source line is not reported again. The flag needs `--changed-files`; without it, the command exits `2`.

Hints in test code (files named `*.test.*` or `*.spec.*`, or under a `test/`, `tests/`, or `__tests__/` directory) and in the rollback of a migration file (under a `migration/` or `migrations/` directory) are skipped. Both are known ways around the check, as is a table name held in a variable. The check is lexical and catches obvious deletes, not a determined workaround; [Analyzer Hints](/shapelang/guides/analyzer/#gate) lists the rollback forms it recognises and its limits. Under `--check-loosening`, removing the trait that a source hint violates, or removing or changing the resource's `storage` so the hint no longer matches it, is reported as a rule loosening.

### Cited paths

With `--check-cited-paths`, every `source`, `evidence`, `observed`, or `enforced_by` path the model cites, in a function (generated AST functions included), candidate effect, rationale, memory, or reevaluation, must be a file in the git repository: tracked, or untracked and not ignored. A tracked file deleted but not yet staged is missing; one left out of a sparse checkout is not, since git still tracks it. Paths are relative to the working directory, which `shp` takes as the repository root. Each missing path fails the check once with `error: missing cited path`, listing every declaration that cites it. Attestation sources are exempt, so a deleted file can still be attested. Each implementation `paths` glob and binding `when_changed` or `require_changed` glob must also match at least one repository file, or the check fails with [`error: unmatched path glob`](/shapelang/reference/diagnostics/#error-unmatched-path-glob), since a pattern that matches nothing governs nothing. The `enforced_by` paths and the glob check are not in the pinned release yet. The CLI lists the files with `git ls-files`; the checker itself reads no files. Use the flag when cited files can change without a Shape update, for example docs that no implementation governs with `on_change require shape_update`.

### Draft validation

Strict `shp check` rejects `effects unknown` in authored modules. `--allow-unknown-effects` downgrades only that diagnostic to `warning: unknown effects`. It changes nothing else: parse errors, forbidden effects, missing grants, guarded changes, coverage, bindings, freshness, and every other error still block, and stale attestations are warnings with or without it. When warnings are all that remain, the command prints them to stdout, ends with `Shape check passed with warnings.`, and exits `0`:

```text
warning: unknown effects

RevisionLog.appendRevision declares effects unknown.

caused by:
  - draft.shape: fn RevisionLog.appendRevision

Shape check passed with warnings.
```

The flag is for local drafting. CI runs strict `shp check`. Why unknown and complete summaries differ is explained in [Effect Model](/shapelang/concepts/effect-model/); generated AST modules are exempt without the flag, as described in [Generate Drafts from Source](/shapelang/guides/ast-drafts/).

### Freshness

Freshness is off by default, so valid `review_by` dates are informational; a value that is not a real ISO calendar date fails every run with `invalid review_by` (not in the pinned release yet). `--as-of YYYY-MM-DD` turns it on and wins when `--strict-freshness` is also given; `--strict-freshness` alone uses today's UTC date. The CLI reads the clock; the checker compares only the date it is given. Prefer `--as-of` in CI so that a run is reproducible.

A `rationale` or `memory` is stale when its `when { review_by "…" }` date is strictly before the reference date. An entry without `review_by` is never stale. Each stale entry fails the check with `error: stale design memory`. An `--as-of` value that is not a real calendar date exits `2`:

```text
error: --as-of expects an ISO YYYY-MM-DD date, received "2026-02-30"
```

`shp obligations` accepts the same two flags and lists stale entries instead of failing. What `review_by` means for design memory is covered in [Design Memory](/shapelang/concepts/design-memory/).

## shp coverage

```text
shp coverage --changed-files changed.txt [--base-ref REF | --base-model DIR] [files...]
```

Runs the same semantic checks as `shp check` plus changed-file coverage, but not bindings. The changed-file list also fires guards on edited function sources and on edited `enforced_by` tests (not in the pinned release yet), as in [`shp check`](#shp-check).

| Flag | Meaning |
| --- | --- |
| `--changed-files changed.txt` | Required. Path to a newline-delimited changed-file list, in the format described under [`shp check`](#shp-check). |
| `--base-ref REF` / `--base-model DIR` | Compare attestations against a base model, as described under [Base model](#base-model). |
| `files...` | Shape files to read. Defaults to `shape/**/*.shape`. |

`coverage` accepts no `--allow-unknown-effects`, `--as-of`, or `--strict-freshness` flag, so `effects unknown` in an authored module fails it. Output and exit codes match `shp check`. Prefer `shp check --changed-files`, which adds bindings, as the CI gate.

```bash
shp coverage --changed-files changed.txt
```

## shp attest prune

```text
shp attest prune (--base-ref REF | --base-model DIR) [files...]
```

Deletes each attestation whose kind, path, and reason already exist in the base model: the attestations `shp check` reports as `warning: stale attestation`, top-level or an `add` or `modify` entry of a `change` block. Each goes with the whitespace between it and the next declaration, or the whitespace before it when it is the last one in its file or block. Every other byte is kept, so pruned files stay in canonical format, and attestations written for the current change stay.

| Flag | Meaning |
| --- | --- |
| `--base-ref REF` / `--base-model DIR` | Required, one of the two. The base model, as described under [Base model](#base-model). |
| `files...` | Shape files to rewrite. Defaults to `shape/**/*.shape`. |

The command prints `Removed N stale attestation(s) from M file(s).`, or `No stale attestations.`, and exits `0`. Without a base it exits `2`. Git history keeps every removed decision.

```bash
shp attest prune --base-ref origin/main
```

## shp fmt

```text
shp fmt [--check] [files...]
```

Rewrites each file in canonical form, or with `--check` reports the files that differ.

| Flag | Meaning |
| --- | --- |
| `--check` | Check formatting without writing files. |
| `files...` | Shape files to format. Defaults to `shape/**/*.shape`. |

The formatter rebuilds each file from its syntax tree. The rebuild:

- drops every `//` and `/* */` comment, so `shp fmt --check` fails on any file that contains one;
- sorts declarations by kind and then by name, sorts imports, and sorts the members and entries of most blocks;
- merges repeated `protects`, `guards`, `who`, and `when` blocks.

Keep explanations that must survive in `summary`, `description`, or design-memory declarations. Given this input:

```shape
module history
// Revisions are append-only.
resource Revision : AppendOnly
component RevisionLog { owns Revision
  grants Append<Revision>  /* writer */
  fn appendRevision effects complete { Append<Revision> } }
```

`shp fmt` writes:

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
  grants Append<Revision>
  fn appendRevision
    effects complete {
      Append<Revision>
    }
}
```

`shp fmt` also sorts the entries of a `change` block by their text. Two entries for one target, or a component entry and an entry for one of that component's functions, fail with `conflicting change` whatever their order, so sorting never changes the checked result. That error is not in the pinned release yet; there, give each target at most one entry.

A file that already matches is not rewritten. On success the command prints `Shape format complete.` or, with `--check`, `Shape format check passed.` to stdout. Under `--check`, each differing file is reported as `FILE: not formatted` on stderr. A file that fails to parse is reported as `FILE: MESSAGE` on stderr and left untouched while the other files are still processed. Either failure exits `1`. An unreadable file exits `2`.

```bash
shp fmt
shp fmt --check
```

## shp explain

```text
shp explain SYMBOL [files...]
```

Prints the derived facts and incident relations for one symbol.

`SYMBOL` is a resource, component, relation, rule, trait, rationale, memory, or reevaluation name, or a function written `Component.fn`. It may be module-qualified (`editor::Editor`). An unmatched symbol prints `No shape facts found for SYMBOL.` A name that matches more than one declaration prints `Ambiguous shape symbol SYMBOL.` and its candidates. Rules, reevaluations, and traits are looked up only when no resource, component, relation, function, rationale, or memory matches, so a rationale named after its rule explains the rationale. A bare trait name that is both a prelude trait and a trait a module declares is ambiguous, because the module's trait replaces the prelude one inside that module. Both cases exit `0`. Rule, reevaluation, and trait lookups are not in the pinned release yet; there, `shp explain no_feed_to_drafts` prints `No shape facts found for no_feed_to_drafts.`

What each kind prints:

- A function, component, or resource: its traits, required context, the rationale and memory that target it, the contexts that guard it under `memory guards:`, each with its summary (the summaries: not in the pinned release yet), its effects, and its relations. A resource also lists, under `functions with effects:`, each authored function whose complete effects name it, as `Component.fn: Read<Resource>`; a `forbid path` over `provides` treats these as steps to the resource. This list is not in the pinned release yet.
- A component also lists, under `decisions on functions:`, the `Decision` line of each rationale and memory on one of its functions, with the function it applies to, and under `rules:` the rule clauses that bind it: a `forbid path` from or to it, a `forbid provides ... except` it, and a `forbid hypercycle` over a relation kind it takes part in. Both sections are not in the pinned release yet.
- A `rationale` or `memory`: its type, target, `status`, `confidence`, owner, `review_by`, `why`, `summary`, `protects` entries, guards, `enforced_by` tests, `evidence`, `observed`, and the reevaluations that satisfy it, newest first. A reevaluation that fails validation, and so satisfies no guard, is marked `(invalid: REASONS)`. A `protects` entry `shape NAME` that the checker cannot match against a change ([Narrowing a guard with protects](/shapelang/concepts/design-memory/#narrowing-a-guard-with-protects)) is marked `(label only; guard fires on any change)`, or `(label only; not checked)` when the context has no reevaluation guard. The pinned release prints only the type, target, `status`, `confidence`, owner, `review_by`, `protects` entries, and guards, without the marks.
- A `rule`: its members in Shape syntax, then a `Decision` line for each rationale or memory that targets the rule.
- A `reevaluation`: what it satisfies, its `outcome`, `reviewer`, `approver`, `decided_on`, `summary`, and `evidence`, then `invalid:` and the reasons when it fails validation.
- A `trait` declared in the model, or a built-in shape trait such as `AppendOnly` or `RefactorSensitive`: its type parameters, its final and ordinary forbidden effects, and the context it requires.

```text
$ shp explain Revision
Revision
  kind: resource
  traits:
    AppendOnly

  final forbidden effects:
    HardDelete<Revision>
    Truncate<Revision>
    DropStorage<Revision>

  relations:
    coordinated_call RevisionWritePath: Editor (component) -> RevisionLog (component) -> Revision (resource)  // Editor writes revisions only through RevisionLog.
```

A rule with a recorded reason, from [Give a rule its reason](/shapelang/concepts/design-memory/#give-a-rule-its-reason):

```text
$ shp explain no_feed_to_drafts
feed::no_feed_to_drafts
  kind: rule
  members:
    forbid path Feed -> PrivateDraft over calls or provides

  Decision (rationale DraftsStayPrivate, why DraftsArePrivate, owner EditorTeam): "Unpublished drafts belong to their writer, so the public feed must never reach them."
```

A reevaluation:

```text
$ shp explain MergeRechecked
editor::MergeRechecked
  kind: reevaluation
  satisfies: memory MergeRefactorConstraint
  outcome: Confirmed
  reviewer: EditorTeam
  decided_on: 2026-06-02
  summary: "Refactor keeps the sort the sync library needs."
  evidence:
    test("editor/out-of-order-autosaves.test.ts")
```

## shp decisions

```text
shp decisions [--changed-files changed.txt] [--expand-reachable-rules] [paths...]
```

Lists the recorded decisions that apply to repository files: what a change to them must preserve, and whether `shp check --changed-files` will require a reevaluation for it. It reads the model from `shape/**/*.shape`. The command is not in the pinned release yet; use it once `shp --help` lists it.

| Flag | Meaning |
| --- | --- |
| `--changed-files changed.txt` | A changed-file list, in the format described under [`shp check`](#shp-check). Its paths are looked up with any `paths` given. Each line is read as a whole path, as `shp check` reads it. |
| `--expand-reachable-rules` | Print in full the rules that bind a path only through reachability, described under `rules:` below. |
| `paths...` | Repository files to look up. An `#anchor` or `:line` suffix is ignored. A directory is a usage error: list the files under it instead. A path need not exist yet: a file the change will create, such as `src/history/purge.ts`, is matched against implementation `paths` and binding `when_changed` globs, so the command answers before the file is written. |

Give at least one path or `--changed-files`; with neither, the command exits `2`. Each distinct path gets one block, in sorted order, so the output does not depend on the order of the arguments. A block lists:

- `functions:` each authored function whose `source` or effect `evidence` names the path, marked `source`, `effect evidence`, or both;
- `implementations:` each implementation whose `paths` glob matches the path, with its `conforms_to` component and `on_change` requirement;
- `memories and rationales:` the `Decision` line, as failures print it, for each rationale or memory on one of those functions or implementations, on their components, on a resource those components own or the functions' effects name, on a relation with one of those components or resources at an end, or on one of the rules below, and for each one that lists the path in `enforced_by`. Under it, `reevaluation required if this path changes:` says `yes` when `shp check --changed-files` fires the guard for this path alone, because the path is the guarded function's `source` or an enforcing test, or when a `change` entry in the model already fires it, and `no` with the reason otherwise. An effect `evidence` match is `no`: guards fire on the function's `source`. The answer reads the model as it is now. `shp check` with a base model differs in two ways: it also fires on the `source` and enforcing tests the base listed, and it does not fire a memory or rationale the change adds;
- `memories and rationales on functions of the implemented components:` when no function names the path but an implementation matches it, the memories and rationales on the functions of the implementation's component, since the file may hold the behaviour they protect;
- `rules:` each rule with a `forbid path` or effect clause that binds one of those components or resources, with only those clauses. A `forbid path` clause binds the components and resources it names and every component reachable from its source. A rule that declares a final forbid on one of the resources is printed whole;
- `rules whose forbidden path could pass through a component here`: each rule bound only because its `forbid path` source reaches one of those components, with no clause that names one of the path's components or resources. Each takes one line, `rule NAME:` and the memories and rationales on it, or `no memory or rationale`, and those memories and rationales are not repeated above unless an edit to the path requires their reevaluation. In a layered model a shared low-level file is reachable from most entry points, so this keeps the report short. `--expand-reachable-rules` lists these rules under `rules:` with their clauses, and their memories and rationales in full. The counts at the end include them either way;
- `final forbids:` each final forbid on one of those resources, with the trait or rule that declares it;
- `bindings:` each binding whose `when_changed` glob matches the path, with the files it requires to change too and the attestations it accepts instead.

A block whose declarations carry none of these ends with `no memory, rationale, rule or final forbid names these declarations`.

When a path reaches a component, an `every component` block follows the paths. It lists each `forbid provides` and `forbid hypercycle` rule, which bind any component whatever its relations, and the memories and rationales on them.

A path that no function, implementation, binding or `enforced_by` test names prints `PATH: no function, implementation, binding or enforced_by test in the model names this path (model silence is not evidence either way)`. Silence does not mean the change is safe; it means the model ties no decision to the file. The model may still cite the file elsewhere, for example as reevaluation evidence or in a binding's `require_changed`. Declarations in generated AST modules are left out.

The output ends with the number of decisions in play, the memories and rationales that will need a reevaluation if the paths change, and what to do about them. The command exits `0` whatever the model says about the paths, and `1` when it finds no Shape file under `shape/`, so an empty answer never stands for a model it did not read. To gate a change, run `shp check`.

```text
$ shp decisions src/editor/merge.ts src/editor/ordering.ts src/feed/feed.ts docs/editor.md
docs/editor.md: no function, implementation, binding or enforced_by test in the model names this path (model silence is not evidence either way)

src/editor/merge.ts
  functions:
    fn Editor.mergeAutosaves (source, effect evidence)
  implementations:
    EditorImpl: conforms_to Editor, on_change require shape_update
  memories and rationales:
    Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."
      applies to fn Editor.mergeAutosaves, status Explained
      reevaluation required if this path changes: yes, src/editor/merge.ts is the source of fn Editor.mergeAutosaves

src/editor/ordering.ts
  implementations:
    EditorImpl: conforms_to Editor, on_change require shape_update
  memories and rationales on functions of the implemented components:
    Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."
      applies to fn Editor.mergeAutosaves, status Explained
      reevaluation required if this path changes: no, its guard fires when src/editor/merge.ts changes, not this path

src/feed/feed.ts
  functions:
    fn Feed.buildFeed (source)
  implementations:
    FeedImpl: conforms_to Feed, on_change require shape_update
  memories and rationales:
    Decision (rationale DraftsStayPrivate, why DraftsArePrivate, owner EditorTeam): "Unpublished drafts belong to their writer, so the public feed must never reach them."
      applies to rule no_feed_to_drafts
      reevaluation required if this path changes: no, the rationale has no on_change require ReEvaluation guard
  rules:
    rule no_feed_to_drafts
      forbid path Feed -> PrivateDraft over calls or provides

every component
  rules:
    rule publisher_only_story_endpoint
      forbid provides StoryEndpoint except Publisher
  memories and rationales:
    Decision (rationale OneStoryEndpoint, why SingleAuthority, owner PublishingTeam): "Only the publisher serves stories, so caching, access checks, and takedowns apply in one place."
      applies to rule publisher_only_story_endpoint
      reevaluation required if these paths change: no, the rationale has no on_change require ReEvaluation guard

Decisions in play: 3 memories or rationales, 2 rules, 0 final forbids.
Reevaluation required if these paths change: memory MergeRefactorConstraint.
Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to make a check pass.
```

Before a change, name the files you plan to edit, as above. After the edit, or in review, `shp decisions --changed-files changed.txt` lists the decisions the whole change touches. The list is what the model records; a decision the model does not record, or a rule clause the command cannot tie to a file, such as a `when ... has` condition, is not in it.

## shp graph

```text
shp graph all [--kind KIND] [files...]
shp graph show SYMBOL [--kind KIND] [files...]
shp graph stats [--kind KIND] [files...]
```

Prints the relation hypergraph (`all`), the relations incident to one symbol (`show`), or aggregate counts (`stats`).

| Flag | Meaning |
| --- | --- |
| `--kind KIND` | Filter by relation kind. Any value is accepted; a kind that no relation uses matches nothing. |
| `files...` | Shape files to read. Defaults to `shape/**/*.shape`. |

`graph all` groups relations by kind. It prints `No relations declared.` for an empty graph and `No relations match kind KIND.` when the filter matches nothing. A relation's `summary` follows its line as a trailing `//` comment:

```text
$ shp graph all
Hypergraph

calls:
  calls EditorCallsLog: Editor (component) -> RevisionLog (component)

coordinated_call:
  coordinated_call RevisionWritePath: Editor (component) -> RevisionLog (component) -> Revision (resource)  // Editor writes revisions only through RevisionLog.
```

`graph show SYMBOL` accepts a component, a resource, or a relation name. For a vertex it prints the vertex and each incident relation, or `(no incident relations)`:

```text
$ shp graph show Editor --kind calls
Editor (component)
  calls EditorCallsLog: Editor (component) -> RevisionLog (component)
```

`graph stats` counts the whole model and does not accept a symbol:

```text
$ shp graph stats
Hypergraph stats
  vertices: 4 (2 components, 2 resources)
  hyperedges: 2
    calls: 1
    coordinated_call: 1
  incidences: 5
  arity: min 2, max 3, avg 2.50
    widest: coordinated_call RevisionWritePath
  isolated vertices: 1
    Autosave (resource)
```

How relation kinds become traversal steps is explained in [Relations and Graph Rules](/shapelang/concepts/relations/).

### graph stats --kind KIND

With a filter, `graph stats` adds a `filter:` line and scopes the hyperedge, incidence, and arity counts to that kind. Vertex counts still cover the whole model, and `isolated vertices` lists the vertices that no relation of the selected kind touches:

```text
$ shp graph stats --kind calls
Hypergraph stats
  vertices: 4 (2 components, 2 resources)
  filter: kind=calls
  hyperedges: 1 (of 2 total)
    calls: 1
  incidences: 2
  arity: min 2, max 2, avg 2.00
  isolated vertices: 2
    Autosave (resource), Revision (resource)
```

### Legacy forms

```text
shp graph [SYMBOL] [--kind KIND] [files...]
shp graph --stats [--kind KIND] [files...]
```

These forms remain supported. `shp graph` alone behaves as `graph all`, `shp graph SYMBOL` as `graph show SYMBOL`, and `shp graph --stats` as `graph stats`. A first argument that ends in `.shape` is read as a file, not a symbol. A symbol named `all`, `show`, or `stats` needs `graph show SYMBOL`. `shp graph --stats SYMBOL` exits `2`.

## shp inspect

```text
shp inspect --json [files...]
```

Exports the effective Shape model as deterministic, versioned JSON for local tools such as architecture visualizers.

| Flag | Meaning |
| --- | --- |
| `--json` | Required. Write the versioned effective Shape model as JSON. Without it the command exits `2`. |
| `files...` | Shape files to read. Defaults to `shape/**/*.shape`. |

The command parses the model with the official parser, applies the same lowering and module resolution as the checker, and writes only JSON to stdout. The top-level schema is:

```json
{
  "schemaVersion": 1,
  "shapeVersion": "0.10.0",
  "documents": [],
  "resources": [],
  "components": [],
  "functions": [],
  "relations": [],
  "implementations": [],
  "bindings": [],
  "rules": [],
  "memories": [],
  "rationales": [],
  "reevaluations": [],
  "stats": {}
}
```

- Declaration records carry a module-qualified `id`, the local `name`, `module`, `file`, and an `origin` of `authored` or `generated_ast`.
- File paths are reported relative to the working directory, so the same checkout, inspected from the same directory, produces the same bytes on any machine.
- Function records carry `effectsComplete` and resolved effect targets. Relation records carry ordered `endpoints` plus `from` and `to` fields for compatibility.
- `memories` and `rationales` carry each context's `contextType`, `target`, `appliesTo`, `summary`, owner, `protects`, guards, evidence, and `enforcedBy` (the tests named by `enforced_by`, not in the pinned release yet); a rationale also carries `why`. `reevaluations` carry `satisfies` (the kind and `id` of the context), `outcome`, `summary`, `reviewer`, `approver`, `decidedOn`, and `evidence`. `stats` counts all three. The `rationales` and `reevaluations` arrays and their counts are not in the pinned release yet. Its output carries `schemaVersion` 1 without them, so treat both arrays as optional.
- Order-insensitive arrays use Unicode codepoint order, and the export contains no timestamp.

`inspect` accepts any model that parses and does not run the semantic checks. Run `shp check` first when the consumer needs an accepted model. Consumers must reject a `schemaVersion` they do not support rather than guess at a changed schema.

```bash
shp inspect --json > shape-model.json
```

## shp lsp

```text
shp lsp
```

Serves Shape diagnostics and editor requests over the Language Server Protocol on stdin and stdout. It takes no flags or arguments.

Configure the editor to launch the `shp` executable with `lsp` as its only argument. The server reserves stdout for protocol messages, so do not wrap it in a command that prints banners or logs to stdout.

The server advertises:

- incremental document synchronization with open and close notifications;
- published diagnostics;
- hover;
- go to definition;
- completion, triggered by `.` and `<`, over keywords, prelude names, and every name declared in the workspace;
- whole-document formatting;
- workspace folders, without change notifications.

**Workspace discovery.** At initialization the server takes its roots from the file-backed workspace folders. When there are none, it uses `rootUri`, and failing that, its own working directory. Changes to workspace folders after initialization are not tracked. On every validation the server rescans `shape/**/*.shape` under each root. A validation runs after initialization, whenever a document opens, changes, or closes, and on each watched-file notification. When the client supports dynamic registration of watched files, the server registers a watcher for `**/shape/**/*.shape`.

**Open documents.** The text of an open document replaces its copy on disk. Open `.shape` documents outside the discovered tree join the model too. The whole set is checked as one Shape model, so imported modules resolve across files. The checks match strict `shp check` without a changed-file list: coverage, bindings, and freshness do not run, and `effects unknown` in an authored module is an error. One difference: the server does not apply the generated-AST exemption, so it reports `effects unknown` in `shape/generated/ast/` files that `shp check` accepts (see [Helper APIs](/shapelang/inside-shape/formatter-editor-authoring/#editor-helpers)). Every diagnostic is published with error severity. A semantic diagnostic carries its full `shp check` text, including the closing line when it is one of the [decision errors](/shapelang/reference/diagnostics/#reading-a-diagnostic) (the closing line is not in the pinned release yet), and is placed at the first character of the file it names, or of the first document when it names none; a parse error is placed at its reported position. When any document fails to parse, only parse errors are published. A document whose problems disappear, or that closes, receives an empty diagnostic set.

**Hover and definition.** The server looks in the current document first. A declaration in another document is used only when exactly one other workspace document declares the name; with more than one match, the server returns nothing rather than pick a file.

**Formatting.** `textDocument/formatting` returns a single full-document edit containing the `shp fmt` output, so comments are dropped here too. A document that fails to parse, or is already formatted, gets no edit. The server never writes files: format-on-save works when the editor sends `textDocument/formatting` on save.

## shp memory

```text
shp memory [files...]
```

Lists every `rationale` and `memory` entry, grouped by the target it applies to, and every rule.

Each entry shows its type and, when declared, `status`, `confidence`, `protects`, `owner`, `review_by`, `why`, `summary`, and one `enforced_by` line per enforcing test. A `protects` entry `shape NAME` that the checker cannot match against a change ([Narrowing a guard with protects](/shapelang/concepts/design-memory/#narrowing-a-guard-with-protects)) is marked `(label only; guard fires on any change)`, because it does not narrow the guard, or `(label only; not checked)` when the context has no reevaluation guard. Each target has one heading, and a rule's heading is followed once by its clauses, under `clauses:`. When targets in two modules share a name, each of their headings gives the qualified name, such as `rule feed::no_private_reads`. A rule with no rationale or memory is listed with `no memory or rationale`, so `shp memory` and `shp graph all --kind calls` together answer what may call what. The rule listing, the single heading per target, `why`, `summary`, `enforced_by`, and the label marks are not in the pinned release yet. A model with no rule, rationale, or memory prints `No active memory guards.`

```text
$ shp memory
Memory Guards

fn Editor.mergeAutosaves
  memory MergeRefactorConstraint
  type: RefactorConstraint
  status: Explained
  confidence: High
  owner: EditorTeam
  review_by: 2026-01-01
  summary: "The sync library sends autosaves out of order, so keep the sort."

rule no_feed_cycles
  clauses:
    forbid hypercycle over calls
  no memory or rationale

rule no_feed_to_drafts
  clauses:
    forbid path Feed -> PrivateDraft over calls or provides
  rationale DraftsStayPrivate
  type: DesignRationale
  owner: EditorTeam
  why: DraftsArePrivate
  summary: "Unpublished drafts belong to their writer, so the public feed must never reach them."
```

## shp obligations

```text
shp obligations [--as-of YYYY-MM-DD | --strict-freshness] [files...]
```

Lists the open design-memory obligations that the checker finds.

| Flag | Meaning |
| --- | --- |
| `--as-of YYYY-MM-DD` | Freshness reference date (ISO `YYYY-MM-DD`); also lists design memory whose `review_by` is before it. |
| `--strict-freshness` | Shorthand for `--as-of` today (UTC); also lists design memory whose `review_by` is before today. |
| `files...` | Shape files to read. Defaults to `shape/**/*.shape`. |

The flags behave as described under [Freshness](#freshness). Output groups the obligations under `missing context:`, `missing description:`, `guarded changes:`, `invalid reevaluations:`, and `stale design memory:`; with none, it prints `No open shape obligations.` Other diagnostics, such as forbidden effects, are not listed. `guarded changes:` lists only the guards that a `change` entry fires, since the command takes no changed-file list. A guard fired by an edit to a guarded function's `source` file, such as `src/editor/merge.ts`, or to an `enforced_by` test shows only in `shp check --changed-files`; before the edit, [`shp decisions src/editor/merge.ts`](#shp-decisions) says whether the edit will fire it (not in the pinned release yet). The command exits `0` even when obligations are open, so gate on `shp check`.

```text
$ shp obligations --as-of 2026-05-30
Open Shape Obligations

guarded changes:
  fn editor::Editor.mergeAutosaves changed; requires reevaluation satisfying memory MergeRefactorConstraint

stale design memory:
  memory MergeRefactorConstraint review_by 2026-01-01 is before 2026-05-30
```

## shp author

```text
shp author --changed-files changed.txt --component ComponentName [--module module.name]
shp author --changed-files changed.txt --component ComponentName --diff pr.diff --prompt --shape-files file1.shape,file2.shape [--snippet-files file1.ts,file2.rs] [--project-prelude prelude.shape] [--instructions TEXT]
shp author --changed-files changed.txt --diff pr.diff --critic-prompt proposed.shape --shape-files file1.shape,file2.shape [--snippet-files file1.ts,file2.rs] [--project-prelude prelude.shape] [--instructions TEXT]
```

Emits a conservative Shape draft for a change set, a provider-neutral authoring prompt, or a critic prompt with deterministic local advisories. No mode calls a model provider or runs the checker; only `shp check` accepts or rejects the result.

| Flag | Meaning |
| --- | --- |
| `--changed-files changed.txt` | Required. Path to a newline-delimited changed-file list. |
| `--component ComponentName` | Component to scaffold. |
| `--module module.name` | Shape module name for the generated draft. |
| `--prompt` | Emit a provider-neutral authoring prompt bundle instead of the draft. |
| `--critic-prompt proposed.shape` | Proposed Shape update to review with a provider-neutral critic prompt. |
| `--diff pr.diff` | Unified PR diff used as context by prompt and critic modes. |
| `--shape-files file1.shape,file2.shape` | Comma-separated existing Shape files required by prompt and critic modes. |
| `--snippet-files file1.ts,file2.rs` | Comma-separated relevant source files for prompt and critic modes. |
| `--project-prelude prelude.shape` | Project prelude context file for prompt and critic modes. |
| `--instructions TEXT` | Additional human direction for prompt and critic modes. |

The mode is chosen by `--prompt`, `--critic-prompt`, or neither:

| Mode | Requires | Also accepts | Rejects | stdout | stderr |
| --- | --- | --- | --- | --- | --- |
| Draft | `--component` | `--module` | `--diff`, `--shape-files`, `--snippet-files`, `--project-prelude`, `--instructions` | Draft Shape | — |
| Prompt (`--prompt`) | `--component`, a non-empty `--diff`, `--shape-files`, and at least one changed file | `--module`, `--snippet-files`, `--project-prelude`, `--instructions` | `--critic-prompt` | Prompt bundle | — |
| Critic (`--critic-prompt FILE`) | A non-empty `FILE`, a non-empty `--diff`, `--shape-files`, and at least one changed file | `--snippet-files`, `--project-prelude`, `--instructions` | `--prompt`, `--component`, `--module` | Critic prompt | Advisories |

Each violation prints a one-line `error:` naming the flag and exits `2`; for example, `error: --prompt requires --shape-files.` The draft leaves `.shape` entries in the changed-file list out of its scaffold. In critic mode, a proposed or existing Shape file that fails to parse is reported as `error: failed to parse FILE:LINE:COLUMN: MESSAGE` and exits `2`. Advisories exit `0`.

```bash
shp author --changed-files changed.txt --component RevisionLog --module history
```

The draft, prompt, and critic workflow is described in [Author Updates with an Agent](/shapelang/guides/authoring/).

## shp analyze

```text
shp analyze [--shape-files file1.shape,file2.shape] [source-files...]
```

Scans source files for destructive-operation hints and, with `--shape-files`, compares them with the declared effects.

| Flag | Meaning |
| --- | --- |
| `--shape-files file1.shape,file2.shape` | Comma-separated Shape files to compare against analyzer hints. No other Shape files are read. |
| `source-files...` | Source files to analyze. |

Without `--shape-files`, the command prints one hint per line to stdout, as `PATH:LINE EFFECT [target=TARGET] EVIDENCE`, and exits `0`:

```text
$ shp analyze src/history/purge.ts
src/history/purge.ts:2 HardDelete target=revisions return db.deleteFrom("revisions");
```

With `--shape-files`, each mismatch is a warning on stderr and any warning exits `1`. With no mismatch, the command prints `Shape analyzer found no mismatches.` to stdout and exits `0`. A listed Shape file that fails to parse exits `2`, as does an unreadable source file.

```text
$ shp analyze --shape-files shape/history.shape src/history/purge.ts
warning: analyzer hint missing from shape effects

src/history/purge.ts:2 suggests HardDelete.
suspected target: revisions
evidence: return db.deleteFrom("revisions");
```

The supported patterns, the warning kinds, and the matcher's limits are described in [Analyzer Hints](/shapelang/guides/analyzer/).

## shp ast source and shp ast json

```text
shp ast source [--language LANG] [--module NAME] [--include-ast-layer] [--raw-out PATH] [--out-dir DIR] [--check] [--allow-parse-errors] files...
shp ast json [--module NAME] [--include-ast-layer] [--raw-out PATH] ast.json
```

`ast source` parses source files with Tree-sitter and prints a conservative semantic Shape draft. `ast json` builds the same draft from one normalized AST JSON file produced by another parser.

| Flag | Applies to | Meaning |
| --- | --- | --- |
| `--language LANG` | `source` | Override source language for every input file. Values are listed under [`ast source --language LANG`](#ast-source---language-lang). |
| `--module NAME` | both | Module name for the generated Shape draft. Defaults to `generated.ast`. With `--out-dir` it is a base, defaulting to `shape.generated.ast`, and each file's module appends its source path segments (for example `shape.generated.ast.src.history.log`). |
| `--include-ast-layer` | both | Include raw AST resources and `ast_child` relations in stdout. |
| `--raw-out PATH` | both | Write the raw AST trace to a sidecar Shape file (module `NAME.raw`) while stdout keeps the semantic draft. |
| `--out-dir DIR` | `source` | Write one generated semantic Shape file per source under `DIR`, plus `DIR/manifest.json`. Removes stale generated files, including unlisted `.shape` files that declare a generated module (not in the pinned release yet). |
| `--check` | `source` | With `--out-dir`, fail when generated files are not up to date, or when a `.shape` file under `DIR` that the run would not write declares a generated module (`shape.generated.ast` or a child; not in the pinned release yet). Writes nothing. |
| `--allow-parse-errors` | `source` | Emit a draft even when Tree-sitter reports syntax errors. |

Constraints, each of which exits `2`:

- `--include-ast-layer` and `--raw-out` are mutually exclusive.
- `--out-dir` rejects `--raw-out` and `--include-ast-layer`.
- `--check` requires `--out-dir`.
- With `--out-dir`, `--module` must be `shape.generated.ast` or a child module, and every source path must be inside the workspace (the git top-level directory, otherwise the working directory). Two sources that map to the same output path are rejected.
- `ast json` takes exactly one file, which must be valid JSON.

The draft goes to stdout. With `--out-dir`, stdout carries a one-line summary instead, such as `Wrote 1 generated AST Shape file(s) to shape/generated/ast.` or, under `--check`, `Generated AST Shape files are up to date in shape/generated/ast.` Warnings go to stderr and exit `0`. A generation failure prints `error: AST generation failed` and its reasons to stderr. Tree-sitter syntax errors without `--allow-parse-errors` exit `1`; other generation errors, such as an unknown file extension, exit `2`. `--check` with stale files prints `error: generated AST Shape files are stale` and each stale path to stderr, and exits `1`.

```bash
shp ast source --out-dir shape/generated/ast src/history/log.ts
shp ast source --out-dir shape/generated/ast --check src/history/log.ts
```

The draft contents, the generated-AST exemption for `effects unknown`, the manifest, and the AST JSON input format are described in [Generate Drafts from Source](/shapelang/guides/ast-drafts/).

### ast source --language LANG

| Value | Aliases | Inferred from |
| --- | --- | --- |
| `typescript` | `ts` | `.ts`, `.mts`, `.cts` |
| `tsx` | — | `.tsx` |
| `javascript` | `js`, `jsx` | `.js`, `.jsx`, `.mjs`, `.cjs` |
| `rust` | `rs` | `.rs` |
| `go` | — | `.go` |
| `python` | `py` | `.py` |
| `swift` | — | `.swift` |

Values are case-insensitive. An unsupported value exits `2` before any parser loads. Without `--language`, the extension selects the parser; a file with any other extension is rejected with `pass --language LANG`. Released binaries bundle these parsers.

## shp update

```text
shp update [--version VERSION] [--dry-run] [--path PATH]
```

Replaces a locally installed released `shp` binary, and the parser assets beside it, with a GitHub release.

| Flag | Meaning |
| --- | --- |
| `--version VERSION` | Release to install, written `vX.Y.Z` or `X.Y.Z`. Defaults to the latest release. |
| `--dry-run` | Show the selected release, asset, and binary path without downloading. |
| `--path PATH` | Executable path to replace. Defaults to the running `shp` binary. |

The command runs these steps in order and stops at the first that ends it:

1. **Target.** The target is `--path`, or else the running executable. Without `--path`, a running executable named `bun` or `bun.exe`, as when `shp` runs from source, is refused (exit `2`).
2. **Platform.** Release assets exist for Linux x64, Linux ARM64, macOS ARM64, and Windows x64. Any other platform exits `2`.
3. **Installed version.** Without `--path`, this is the running binary's version. A `--path` that does not exist is treated as a fresh install. An existing `--path` must run `--version` and `--help` successfully, identify as `shp`, and report an `X.Y.Z` version; otherwise the command exits `2`.
4. **Requested version.** An invalid `--version` exits `2`. When it equals the installed version, the command prints `shp X.Y.Z is already installed` and exits `0`. When it is older, the command exits `2`.
5. **Release lookup.** The command reads the requested or latest release of `timbrinded/shapelang` from the GitHub API. Without `--version`, a latest release equal to the installed version prints `shp X.Y.Z is already up to date`, and an older one prints `shp X.Y.Z is newer than latest release vA.B.C`; both exit `0`. A failed request, or a release without the platform archive or `checksums.txt`, exits `1`.
6. **Dry run.** `--dry-run` prints four lines and exits `0` without downloading anything: `would update shp INSTALLED -> TARGET`, then `release: TAG`, `asset: ARCHIVE` (for example `shp-linux-x64.tar.gz`), and `binary: PATH`.
7. **Download and verify.** The command downloads `checksums.txt` and the archive, verifies the archive's SHA-256, and extracts it with `tar`, which must be on `PATH`. The archive must contain the `tree-sitter-language-pack` directory, and the extracted binary's `--version` must report the target version. Any failure here exits `1`.
8. **Replace.** On Linux and macOS, the new binary and `tree-sitter-language-pack` directory are staged beside the target and renamed into place; if the binary cannot be moved, the previous parser directory is restored. The command prints `updated shp A -> B at PATH`. On Windows, the command stages both beside the target and starts a background PowerShell script that waits for `shp` to exit and then moves them into place. It prints `staged shp B; it will replace PATH after this process exits`.

```bash
shp update --dry-run
shp update --version v0.10.0
```

`shp update` is for local installs. CI installs a pinned release through the setup action or installer script, as described in [Run Shape in CI](/shapelang/guides/ci/).
