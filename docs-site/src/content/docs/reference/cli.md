---
title: CLI Reference
description: Pick a command, check a working tree or file list and understand the result.
---

This reference covers version `0.11.0` / tag `v0.11.0`.
Run `shp --version` to check your installation. Use `shp --help` or add
`--help` to a command. The short forms are `-v` and `-h`.

For a normal pull request, run three commands from the Git root.
Replace `origin/main` with your target branch.

```bash
shp decisions src/history/log.ts
shp fmt --check
shp check --since origin/main
```

The first tells you what matters before you edit the file. The second
checks formatting. The last checks the whole change. See the
[quickstart](/shapelang/learn/quickstart/) for installation and a practice
project.

## Commands

| Command | Use it to |
| --- | --- |
| [`check`](#shp-check) | Validate the model or a complete change. |
| [`coverage`](#shp-coverage) | Check governed files without bindings. |
| [`attest prune`](#shp-attest-prune) | Remove old attestations already in the base. |
| [`fmt`](#shp-fmt) | Format Shape files or check them without writing. |
| [`explain`](#shp-explain) | Inspect the claims, protections and dependencies of a symbol. |
| [`decisions`](#shp-decisions) | Find decisions and review obligations by file path. |
| [`graph`](#shp-graph) | Trace relations or count the graph's members. |
| [`inspect`](#shp-inspect) | Export the effective model as versioned JSON. |
| [`lsp`](#shp-lsp) | Run the language server for an editor. |
| [`memory`](#shp-memory) | List rules, reasons, owners and review dates. |
| [`obligations`](#shp-obligations) | Find missing context and outstanding reviews. |
| [`author`](#shp-author) | Draft a model update or prepare an agent prompt. |
| [`analyze`](#shp-analyze) | Find destructive operations and compare them with declared effects. |
| [`ast`](#shp-ast-source-and-shp-ast-json) | Generate a draft from source or a syntax tree. |
| [`update`](#shp-update) | Upgrade an installed executable and its parsers. |

## File discovery

Start in the directory containing `shape/`. Shape does not search the
parent directories for a model.

- `check`, `coverage`, `attest prune`, `fmt`, `explain`, `graph`,
  `inspect`, `memory` and `obligations` default to a sorted, recursive
  scan of `shape/**/*.shape`. This includes [vendored modules](/shapelang/guides/domain-packs/)
  and generated AST files.
- **Explicit file arguments replace discovery.** For example,
  `shp check shape/history.shape` checks that file alone. It can miss
  rules in other files and fail on imported names. An import alone
  never loads a module.
- `decisions` always discovers the model. Its paths are the files you
  want to investigate.
- `author --shape-files` and `analyze --shape-files` read exactly the
  comma-separated list you provide.
- `lsp` discovers files under each workspace root and overlays open
  documents.

A plain `shp check` with no discovered files warns and exits `0`. Asking
it to compare a change or a base with no model fails with `1`.
`shp decisions` also fails if it cannot find a model.

## Exit codes

| Code | Meaning | Examples |
| --- | --- | --- |
| `0` | The command completed successfully. | A check passed, a query printed its results, or a prompt was written. |
| `1` | A check failed or the requested operation could not complete. | Broken rule, missing update, unformatted file, analyzer comparison warning, stale generated output or download failure. |
| `2` | The invocation or input was invalid. | Missing arguments, bad date, unreadable file, invalid model syntax, incompatible flags or unsupported update target. |

A few distinctions matter in scripts.

- `check` and `coverage` print success and nonblocking diagnostics to
  stdout. Blocking diagnostics go to stderr. A stale attestation or
  ungoverned-path warning can accompany a pass. Base and source-scan
  warnings can appear on stderr even on success.
- An unreadable or malformed Shape input stops checking before semantic
  rules run. `fmt` uses `1` for a parse failure. `ast source` uses `1`
  for rejected Tree-sitter syntax errors.
- A query can succeed while listing a problem. `shp obligations` can
  print open obligations and exit `0`. `inspect` can export a model that
  fails semantic checks.
- Critic advisories and nonfatal AST warnings go to stderr and leave
  the exit code at `0`. `lsp` reserves stdout for protocol messages.

## shp check

Choose the scope first.

```bash
shp check
shp check --since origin/main
shp check --since HEAD
```

| Scope | What it covers |
| --- | --- |
| Plain `check` | Declarations, effects, grants, graph rules, context, guards on model change entries and other semantic checks. |
| `--since origin/main` | The model plus changes since the common ancestor of your target and `HEAD`, including local edits. |
| `--since HEAD` | The model plus the current uncommitted change. Useful before a commit. |

### Check a whole change

```text
shp check --since REF [--as-of YYYY-MM-DD | --strict-freshness]
```

Run this at the top of a Git working tree. The target must resolve
locally. In CI fetch the branch and enough history to find its merge
base. See [Run Shape in CI](/shapelang/guides/ci/#the-job).

Shape compares the current tree with that merge base. It includes the
net change from commits, staged and unstaged edits and non-ignored
untracked files. Both sides of a rename are visible. Ignored untracked
files are left out. No temporary list is needed.

This form enables strict model checks, changed-file coverage, bindings,
source and test guards, cited paths, decision comparisons, destructive
operations and source relations. It rejects explicit Shape files, other
base or path-list flags, draft mode and attempts to disable those checks.
You can add a [freshness date](#freshness).

### Supply your own paths

Use this when a review tool already has the exact list of files.

```bash
shp check --changed-files changed.txt --base-ref origin/main \
  --check-cited-paths --check-loosening \
  --check-source-effects --check-source-relations
```

List one path per line. Include changed `.shape` files and deleted paths.
For a committed diff, generate the list with
`git diff --name-only --no-renames origin/main...HEAD`. That command
leaves out uncommitted work. If names contain unusual whitespace or need
Git quoting, prefer `--since`, which reads NUL-delimited paths.

Blank lines and surrounding whitespace in a supplied list are ignored.
Backslashes become forward slashes. A leading `./` is removed and absolute
paths become relative to the working directory.

| Option | Effect |
| --- | --- |
| `--changed-files FILE` | Enables checks that need the changed files, including bindings and file guards. |
| `--base-ref REF` | Uses the Git merge base with `HEAD`. |
| `--base-model DIR` | Reads a saved base at its original repository paths. |
| `--check-loosening` | Compares decision edits and tests for hidden violations. Requires a base. |
| `--check-cited-paths` | Checks referenced files and implementation and binding globs against Git's file list. |
| `--check-source-effects` | Tests destructive operations against final forbids. Requires changed paths. |
| `--check-source-relations` | Tests observed calls and HTTP registrations against graph rules. Requires changed paths. |
| `--allow-unknown-effects` | Turns unknown effects into draft warnings. Other errors still fail. |
| `--as-of YYYY-MM-DD` | Enforces review dates against a chosen day. |
| `--strict-freshness` | Enforces review dates against today in UTC. |
| `files...` | Limits the head model to the listed Shape files. |

An empty list cannot establish that a real change was covered. Passing
a base alone does not enable coverage, bindings, source guards or source
analysis. Add the matching list or use `--since`.

### Base model

Give exactly one base when you want a comparison.

- `--base-ref REF` reads the Git tree at the common ancestor of `REF`
  and `HEAD`. An unknown ref or missing history gives exit `2`.
- `--base-model DIR` expects a copy of the base with paths such as
  `DIR/shape/history.shape`. Point it at the containing directory.
  A directory with no matching model files is rejected.

Shape reads base declarations under `shape/` plus any explicitly named
Shape files. That broader base lets it recognise old attestations moved
between files. The loosening check also loads generated context so that
references can resolve on both sides.

An attestation counts as current only when its kind, path and reason
are new to the base. A new reevaluation needs a summary absent from the
base. Renaming an old one or changing its date alone is insufficient.

Without a base, file checks can only see whether the file containing
the entry changed. An unrelated edit can make an old entry look current.
An unreadable ref is a usage error. If the base uses syntax this version
cannot parse, Shape warns. A run that requires the loosening comparison
fails because that comparison could not be completed.

### Rule loosening and decision edits

A clean model can still have lost a promise. Read the comparison in
three groups.

**Rule loosening.** An edit hid an actual violation. The checker restores
previous protections in a copy and checks the same proposed behaviour.
For example, deleting `AppendOnly` and adding a purge in one change can
hide a forbidden delete. The report names the edit and the error that
returns when the protection is restored.

The comparison also considers storage changes, implementation mappings
and custom relation kinds. Suppose a function moves under a component
with a broader grant. Adding a second implementation over the old file
can hide that the function belongs elsewhere. The comparison can show
the ownership error that reappears without the new mapping. This also
works inside a `change` block. Moving an unchanged mapping into or out
of a block preserves the boundary.

**Decision edit.** A protection disappeared or changed meaning. The
comparison reports this even if no current function exercises it.
Examples include

- removing a rule, adding an exception or narrowing a path's kind list
- dropping a final forbid or letting a resource lose its protection
- changing the owner, summary, reason or target of a memory or rationale
- removing a guard, enforcement test, sensitive marker, governed
  implementation or binding
- adding another resource on storage already protected by a rule or final
  forbid.

The comparison follows unambiguous renames, moves and equivalent clauses.
It considers the result of `change` entries. A partial check with named files
limits the decision comparison to those paths. Use the whole model for
a release or pull request.

**Decision changes.** Read the nonblocking list too. Added permissions,
new reviews, moved tests and changed review dates can be legitimate
and still deserve attention. Look closely at a review that cites a test
rewritten in the same change.

Use the [diagnostic reference](/shapelang/reference/diagnostics/#error-rule-loosening)
to read a failure. If a decision really must change, bring the original
owner the reason and consequences. An explanation in a pull request
does not alter the CLI verdict. Repositories can define a separate
[approval process](/shapelang/guides/ci/#approve-a-rule-loosening).

### Source effects

`--check-source-effects` reads changed SQL, JavaScript and TypeScript
files, including JSX, TSX and the CommonJS and ESM extensions. It can
reject `HardDelete`, `Truncate` and `DropStorage` on a protected resource.
A table name or SQL statement can come from a literal or an earlier
local string constant. The check follows constants within one file.

The check uses storage values before resource names. It can catch a
delete in a file with no implementation or with an attestation.
A final forbid on a different effect name applies only to the declared
effect. See [patterns and exclusions](/shapelang/guides/analyzer/#recognised-patterns).

### Source relations

`--check-source-relations` checks changed JS and TS files for direct
calls through relative named or namespace imports and static HTTP route
registrations. A `file#symbol` can identify the caller in a shared file.
An unambiguous observation can complete a forbidden path,
cycle or provider. The diagnostic gives the source path and line.

A parser warning means that the file did not contribute bindings for
calls or constants. Inspect the skipped file. Dynamic calls and ambiguous
owners also need review. Source checks skip test paths. The effects
check additionally skips recognised migration rollbacks. Deleted files
have no current code to scan.

Source checks never execute the application. The inferred edges apply
only to this run. Keep [authored relations](/shapelang/concepts/relations/)
current even if an inferred edge already explains a failure.

### Cited paths

`--check-cited-paths` verifies files named by `source`, `evidence`,
`observed` and `enforced_by`. It includes generated functions. It
excludes the source of an attestation, which may describe a deletion.
It checks the path, leaving anchors and the truth of a citation to
reviewers.

The file list includes tracked and non-ignored untracked files.
An unstaged deletion is missing. A tracked file outside a sparse
checkout still counts. Each implementation path and each
`when_changed` or `require_changed` glob must match at least one file.

### Draft validation

```bash
shp check --allow-unknown-effects shape/history.shape
```

Use this while investigating effects. `effects complete {}` asserts
there are none. Use `effects unknown` until you know. Finish with a
strict whole-model check. Functions generated under `shape/generated/ast/`
can remain unknown. They never satisfy coverage.

### Freshness

```bash
shp check --as-of 2027-04-01
shp check --since origin/main --strict-freshness
```

An explicit date overrides the current UTC day. A `review_by` earlier
than the reference day is stale. A review due on the reference day still
passes. Without either flag, valid dates are informational. Invalid dates
in the model remain errors. See [Review freshness](/shapelang/concepts/design-memory/#review-freshness).

## shp coverage

```text
shp coverage --changed-files FILE [--base-ref REF | --base-model DIR] [files...]
```

Run strict model checks and the changed-file coverage check without
bindings. Use it to isolate a missing update. The command has no draft,
freshness, source-scan or loosening flags.

A governed source path needs a current authored reference or a narrow
`no_shape_change` attestation. The file containing that reference must
be in your list. A moved function can cover a deleted path using the
base. See [coverage and moves](/shapelang/guides/keep-model-current/#what-counts-as-covered-and-current).

## shp attest prune

```bash
shp attest prune --base-ref origin/main
shp attest prune --base-model ../review-base shape/history.shape
```

**This command writes files.** Give one base. Without named files it
scans the discovered model. It removes attestations whose kind, path
and reason already exist in the base, including `add` and `modify` entries
in `change` blocks. It preserves new attestations and other text apart
from adjacent whitespace.

The result reports how many attestations and files changed, or
`No stale attestations.` Review the diff and run the change check again.
Pruning cannot satisfy a guard.

## shp fmt

```bash
shp fmt --check
shp fmt shape/history.shape
```

`--check` lists noncanonical files on stderr and exits `1` without
writing. Without the flag the formatter rewrites changed files.
With no paths it includes vendor and generated files, so use explicit
paths for a focused edit.

**Formatting drops comments.** Store durable reasons in a rationale
or memory. Formatting sorts imports, declarations, component members,
effects and paths. It merges repeated guard blocks and places enforcing
tests after the guards. A malformed file is left as it is. Other files
in the same run may already have changed.

## shp explain

```bash
shp explain Revision
shp explain RevisionLog.appendRevision
shp explain history::RevisionLog
```

Give a symbol followed by optional Shape paths. Use a resource,
component, `Component.fn`, relation, memory, rationale, rule, trait or
reevaluation. Qualify a name with `module::Name` to resolve ambiguity.

| Start with | Look for |
| --- | --- |
| Resource | Traits, final forbids, functions with effects and recorded reasons |
| Component | Grants, functions, incident relations and rules |
| Function | Source, effect evidence, required context and guards |
| Rule or trait | Clauses or patterns and the subjects they affect |
| Memory or rationale | Owner, protected properties, enforcing tests and reevaluations |

An unknown name prints `No shape facts found for SYMBOL.` An ambiguous
one lists candidates. Neither answer is a failed semantic check.
Rules, traits and reevaluations are looked up after other declarations.

## shp decisions

```bash
shp decisions src/history/purge.ts
shp decisions --changed-files changed.txt tests/history.test.ts
shp decisions --expand-reachable-rules src/feed.ts
```

Start with the file you are about to edit, even if it does not exist
yet. A planned path can already match a governed implementation or a
documentation binding. Supply paths, a list or both. An existing
directory is a usage error. Query its files. A `#symbol` or line suffix
does not narrow the search.

Read each path's section from the function or implementation to its
applicable rules, decisions, required reevaluations, final forbids and
bindings. A function can be found by source or effect evidence. A test
can be found through `enforced_by`. When only the implementation matches,
look for decisions on functions of the implementing component.

For example, the [quickstart](/shapelang/learn/quickstart/) reports
these protections before the purge exists.

```text
  final forbids:
    Revision: DropStorage<Revision> (trait AppendOnly)
    Revision: HardDelete<Revision> (trait AppendOnly)
    Revision: Truncate<Revision> (trait AppendOnly)
```

A path rule can matter because its starting component already reaches
this part of the graph. Use `--expand-reachable-rules` to show those
clauses in full. The `every component` section lists provider and cycle
constraints that may apply wherever a new edge starts.

When the result says the model is silent, inspect callers, dependencies
and the source. Absence of a recorded decision establishes no permission.
Use `shp check --since REF` after editing to test the actual change.

## shp graph

```bash
shp graph stats
shp graph show RevisionLog
shp graph all --kind calls
```

Each form accepts `--kind KIND` and optional Shape paths.

- `stats` counts vertices, relations, incidences and isolated vertices.
  Arity counts participants in a relation. The filter can leave some
  vertices isolated.
- `show SYMBOL` lists incident relations for a component or resource,
  or shows a named relation. Qualify ambiguous names.
- `all` groups relations by kind. An unused kind gives no matches.

Arrows preserve endpoint order. Braces mark unordered participants.
`as` introduces a role and `//` introduces the summary in printed output.
A graph query shows declared structure. Use `explain` for applicable
rules and `check` for [forbidden paths](/shapelang/concepts/relations/#forbid-path).

### Legacy forms

Older scripts may use `shp graph` for all, `shp graph SYMBOL` for show
or `shp graph --stats` for stats. A first argument ending in `.shape`
is a file. Use `shp graph show stats` for a symbol literally named
`stats`. The legacy `--stats` flag cannot take a symbol.

## shp inspect

```bash
shp check
shp inspect --json > shape-model.json
```

`--json` is required. The export applies name resolution and `change`
entries to a model that parses. Run the check first when the consumer
requires an accepted model. Expect version fields like these.

```json
{
  "schemaVersion": 1,
  "shapeVersion": "0.11.0"
}
```

The complete object includes `documents`, `resources`, `components`,
`functions`, `relations`, `implementations`, `bindings`, `rules`,
`memories`, `rationales`, `reevaluations` and `stats`.

- Use stable qualified IDs to join records. File paths are relative to
  the working directory. The origin distinguishes `authored` from
  `generated_ast`.
- Functions include `effectsComplete` and resolved targets. Read a
  relation's entire `endpoints` array for multi-party links. `from`
  and `to` are compatibility fields.
- Context includes targets, owners, guards, reasons and `enforcedBy`
  references. Reviews refer to the decision through `satisfies`.
- Order-insensitive arrays sort by codepoint. No timestamp is added.
  Consumers should reject unknown schema versions.

## shp lsp

Launch `shp` with the single argument `lsp` using your editor's language
server configuration. Keep stdout free of banners or logs. It carries
the Language Server Protocol over standard input and output.

The server supports incremental text sync, diagnostics, hover, go to
definition, completion and whole-document formatting. Completion can
trigger on `.` and `<`. Hover and definition look in the active document
first and use a different document only when it is an unambiguous match.

File-backed workspace folders are the roots. The fallback is `rootUri`,
then the working directory. Restart the server if workspace folders change.
The server rescans `shape/**/*.shape` at validation and overlays open
buffers, including documents outside that tree. It validates after
initialisation, edits, opens, closes and watched-file notifications.

The language server reuses unchanged parses. It applies the generated
directory rule per workspace root. Unknown effects in generated drafts
are allowed. Rules and guards hidden there are rejected. Authored
unknowns remain errors. A parse error can suppress semantic diagnostics
until it is fixed.

Formatting is an edit sent to the client. The editor decides when to
apply it. The same [comment removal](#shp-fmt) applies. Save your work
and run the change check for Git comparisons, coverage, bindings,
source observations and optional freshness.

## shp memory

```bash
shp memory
shp memory shape/editor.shape
```

Lists rationales and memories grouped by target. Look for the summary,
owner, reason, confidence, review date and protected properties. Rules
appear with their clauses, including those marked `no memory or rationale`.
Use `shp explain SYMBOL` for the specific guards and review history.

## shp obligations

```bash
shp obligations
shp obligations --as-of 2027-04-01
```

Lists missing context and descriptions, guarded model changes, invalid
reevaluations and, with a reference date, stale decisions.
`--strict-freshness` uses today in UTC. Optional paths limit the model.

The command takes no changed-file list. A source edit or change to an
enforcing test can require review even with an empty obligations list.
Use [`decisions`](#shp-decisions) before the edit and
[`check`](#shp-check) afterwards.

## shp author

Every mode needs `--changed-files FILE`. The command never sends your
code anywhere. Read the resulting prompts before passing them to an agent.

```bash
shp author --changed-files changed.txt --component RevisionLog --module history

shp author --changed-files changed.txt --component RevisionLog \
  --prompt --diff pr.diff --shape-files shape/history.shape

shp author --changed-files changed.txt --critic-prompt proposed.shape \
  --diff pr.diff --shape-files shape/history.shape
```

| Mode | Additional inputs | Result |
| --- | --- | --- |
| Draft | Required `--component`, optional `--module` | Placeholders with file-only references and unknown effects. Shape files are skipped. |
| `--prompt` | Component, nonempty diff, Shape files and at least one changed path | An author prompt including the draft. |
| `--critic-prompt FILE` | Nonempty proposal, diff, Shape files and at least one changed path | A critic prompt on stdout and local advisories on stderr. |

Prompt modes also accept `--snippet-files`, `--project-prelude FILE` and
`--instructions TEXT`. Use commas for multiple Shape files and multiple
snippets. The base draft accepts none of these inputs or a diff.
The critic rejects `--component` and `--module`. Choose one mode per call.

An invalid proposal or incompatible options give exit `2`. Advisories
about missing destructive effects or guarded targets leave exit `0`.
See [Author Updates with an Agent](/shapelang/guides/authoring/).

## shp analyze

```bash
shp analyze src/history/purge.ts
shp analyze --shape-files shape/history.shape,shape/jobs.shape src/history/purge.ts
```

Without a model, the command prints `path:line`, effect, optional
`target=` and evidence for each hint. It exits `0` even when it finds a
delete. With `--shape-files` it compares the hints with complete effect
summaries.

| Result | Stream and exit |
| --- | --- |
| No mismatches | `Shape analyzer found no mismatches.` on stdout, `0` |
| Missing effect, wrong target or ambiguous attribution | Warnings on stderr, `1` |
| Unreadable inputs or invalid Shape syntax | Error on stderr, `2` |

A matching effect can still be forbidden. Run `shp check` for the
contract. Use the [analyzer guide](/shapelang/guides/analyzer/) to
interpret target names and function anchors.

## shp ast source and shp ast json

```bash
shp ast source src/history/log.rs
shp ast source --out-dir shape/generated/ast src/history/log.rs
shp ast source --out-dir shape/generated/ast --check src/history/log.rs
shp ast json --module generated.history ast.json
```

`source` accepts one or more files. `json` accepts one external syntax
tree document. Both print a semantic draft to stdout by default.

| Option | Applies to | Behaviour |
| --- | --- | --- |
| `--module NAME` | Both | Draft module name, default `generated.ast`. With an output directory use `shape.generated.ast` or a child as the base. |
| `--include-ast-layer` | Both | Add raw syntax resources and `ast_child` relations to stdout. |
| `--raw-out PATH` | Both | Write the raw layer separately under `NAME.raw`. |
| `--language LANG` | Source | Use one parser for every input. |
| `--out-dir DIR` | Source | Write a file per source and a manifest. Remove stale generated output. |
| `--check` | Source | Require an output directory. Check its contents without writing. |
| `--allow-parse-errors` | Source | Permit a draft despite Tree-sitter syntax errors. |

Choose at most one raw-output mode. Neither works with `--out-dir`.
For directory generation all sources must be within the workspace and
must map to distinct output paths. Supply the complete source list on
every regeneration. A missing file, stale file or extra generated
module fails `--check`. Keep reviewed claims outside the output tree.

### ast source --language LANG

| Language | Aliases | Extensions |
| --- | --- | --- |
| `typescript` | `ts` | `.ts`, `.mts`, `.cts` |
| `tsx` | | `.tsx` |
| `javascript` | `js`, `jsx` | `.js`, `.jsx`, `.mjs`, `.cjs` |
| `rust` | `rs` | `.rs` |
| `go` | | `.go` |
| `python` | `py` | `.py` |
| `swift` | | `.swift` |

Names are case-insensitive. An unknown extension needs an explicit
language. A missing token warning means a declaration may lack a
fingerprint. See [Generate Drafts from Source](/shapelang/guides/ast-drafts/)
for the JSON schema and a reviewed pin.

## shp update

```bash
shp update --dry-run
shp update --version v0.11.0
shp --version
```

Without a version, `update` looks up the latest release of
`timbrinded/shapelang`. An explicit version accepts `vX.Y.Z` or `X.Y.Z`.
The command refuses downgrades. A matching version needs no work.

Use `--path PATH` to target a different installation. By default the
running executable is replaced. A source checkout running under Bun
needs an explicit path. An existing target must identify itself as
`shp` through `--version` and `--help`. A missing target allows a fresh
install.

`--dry-run` can contact GitHub to select a release and platform asset.
It downloads no archive. A real update verifies SHA-256 and the extracted
binary's version before installing the executable and parser directory.
Have `tar` on your path. Windows stages the replacement for PowerShell
to finish after the process exits.

### Install manually

For a first installation, see the [quickstart](/shapelang/learn/quickstart/#install).
The release installers accept `SHAPE_INSTALL_DIR`, `SHAPE_VERSION` and
`SHAPE_REPO`. The default install directory is `~/.local/bin`.

For a manual install, download `checksums.txt` and your platform archive
from the [release](https://github.com/timbrinded/shapelang/releases/tag/v0.11.0).
Compare its SHA-256 with the entry for that filename before extracting.

| Platform | Archive |
| --- | --- |
| Linux x64 | `shp-linux-x64.tar.gz` |
| Linux ARM64 | `shp-linux-arm64.tar.gz` |
| macOS ARM64 | `shp-darwin-arm64.tar.gz` |
| Windows x64 | `shp-windows-x64.tar.gz` |

Keep `tree-sitter-language-pack` beside `shp` or `shp.exe` so
`shp ast source` can load its parser. Check the installed binary with
`shp --version`. In CI use the [pinned setup action](/shapelang/guides/ci/#pin-the-version).
