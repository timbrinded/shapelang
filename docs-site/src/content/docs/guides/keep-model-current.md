---
title: Keep the Model Current
description: How shp uses a changed-file list to require a Shape update or an attestation when governed code changes, and what to do in each case.
---

When application code changes, the Shape model should change with it. `shp` checks this against a changed-file list. Coverage asks whether each changed file that the model governs has a current Shape update or attestation. Bindings ask whether a paired review surface, such as a docs page, changed alongside a trigger path.

## Three checks

| Check | Question | Run by |
| --- | --- | --- |
| Conformance (semantic checks) | Is the Shape model coherent? | `shp check`, `shp coverage`, and `shp check --changed-files` |
| Coverage | Did each changed governed file get a current Shape update or attestation? | `shp coverage --changed-files F` and `shp check --changed-files F` |
| Bindings | When a trigger path changed, did a required path change too, or is there a current allowed attestation? | `shp check --changed-files F` only |

`shp check --changed-files changed.txt` runs all three checks. On a pull request, the gate in [Run Shape in CI](/shapelang/guides/ci/) adds `--base-ref`, `--check-cited-paths`, and `--check-loosening`, plus `--check-source-effects` once the pinned release has it. Run the same line locally before you push, with your base branch as the base, to see its failures before CI does.

- Without a changed-file list, or with an empty one, coverage, bindings, and guards on edited function sources check nothing (see [Guarded targets](#guarded-targets)). A run with `--base-ref` or `--base-model` but no list says so in a `note:` on stderr.
- `shp coverage --changed-files F` runs conformance and coverage but not bindings. It has no `--allow-unknown-effects` or freshness flags, so any `effects unknown` in an authored module fails it.

Flags and exit codes for both commands are in the [CLI Reference](/shapelang/reference/cli/).

## The changed-file list

The changed-file list is a text file, conventionally `changed.txt`, with one path per line. Paths are relative to the repository root, and `shp` takes the working directory as the repository root. Blank lines and surrounding whitespace are ignored, a leading `./` is dropped, and absolute paths are made relative to the working directory.

The list must include the `.shape` files that the change edits. That is how coverage tells which `.shape` files this change touched: a reference counts only when its file is in the list, and so does an attestation when the check has no base model.

Build the list the same way locally and in CI: from a diff against the base branch. A diff of commits misses uncommitted and untracked files, so a local run adds them:

```bash
{
  git diff --name-only --no-renames origin/main...HEAD
  git diff --name-only --no-renames HEAD
  git ls-files --others --exclude-standard
} | sort -u > changed.txt
```

`--no-renames` makes a moved file list its old path as well as its new one, so its removal is accounted for; with rename detection, git lists only the new path. Replace `main` with your base branch, and add `changed.txt` to `.gitignore` so that the list does not name itself. [Run Shape in CI](/shapelang/guides/ci/) has the CI version.

## Governed paths

An `implementation` block declares which source paths the model governs:

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
  grants Append<Revision>
  grants Read<Revision>
  fn appendRevision
    source ts("src/history/log.ts#appendRevision")
    effects complete {
      Append<Revision>
        evidence ts("src/history/log.ts#appendRevision")
    }
  fn listRevisions
    source ts("src/history/log.ts#listRevisions")
    effects complete {
      Read<Revision>
        evidence ts("src/history/log.ts#listRevisions")
    }
}

implementation RevisionLogImpl {
  paths {
    "src/history/**/*.ts"
  }
  conforms_to RevisionLog
  on_change require shape_update
}
```

| Field | Meaning |
| --- | --- |
| `paths { ... }` | Globs matched against each whole path in the changed-file list. `*` matches within one path segment, `**` matches across segments, and `?` matches one character. There is no brace or bracket expansion, so `src/**/*.{ts,tsx}` matches neither `.ts` nor `.tsx` files; write one glob per extension. |
| `conforms_to` | The component that the paths implement. The name must resolve (otherwise `error: unknown component`), and coverage never reads it. With `paths`, each function of that component whose `source` names a file must name one under these paths, or under another implementation that conforms to it; otherwise the check fails with `function outside its implementation` (not in the pinned release yet). Generated functions are exempt. |
| `on_change require shape_update` | Turns on coverage for the paths. `shape_update` is the only supported value; any other, such as the typo `shape_updates`, fails the check with `error: invalid implementation` instead of silently disabling coverage. |

A changed file is *governed* when it matches a `paths` glob of an implementation that declares `on_change require shape_update`. Changed `.shape` files are never governed, even when a glob matches them.

Coverage cannot see a path that no such implementation governs: that path can change freely without a Shape update. When the model has no such implementation at all, `shp check --changed-files` warns `no implementation governs source paths` for a list that names source files (not in the pinned release yet). The pinned release prints no such warning, so check that an implementation such as `RevisionLogImpl` declares `on_change require shape_update`; without one, coverage checks nothing. Govern every production path that CI should hold to the model. Keep the globs tight enough that tests, fixtures, and generated code are not forced into architecture review.

## What counts as covered and current

A `.shape` file is *current* when it is in the changed-file list. A changed governed file is *covered* when one of these exists:

- **A Shape update.** In a current `.shape` file, a function's `source`, or the `evidence` on an entry in its `effects complete` summary, names the changed file.
- **A current attestation.** An `attest no_shape_change` has a `source` that names the changed file and a `reason` that is not empty or whitespace. With a base model (`--base-ref` or `--base-model`), it is current only when its kind, path, and reason are new relative to that base. Without one, it is current when its `.shape` file is current.
- **A recorded move.** The changed file was deleted, and, with a base model, a function whose `source` named it at the base now names another changed path in a current `.shape` file. See [Moved files](#moved-files).

![Coverage decision for one changed file: an ungoverned or .shape file needs nothing, and a governed file passes only with a current source or evidence reference, a recorded move of a deleted file, or a current no_shape_change attestation, otherwise coverage fails.](../../../assets/diagrams/coverage-decision.svg)

Matching compares exact paths after dropping any `#anchor` and any `:line` or `:line-line` suffix. So `ts("src/history/export.ts#exportRevisions")` matches `src/history/export.ts`, but `ts("src/history")` matches nothing below that directory. The tag (`ts`, `md`, and so on) is any identifier and plays no part in the match. Other details:

- A reference from any component counts, because coverage never consults `conforms_to`.
- A function with `effects unknown` still contributes its `source`.
- Functions in files under `shape/generated/ast/` do not count. The pinned release excludes only those whose module is also `shape.generated.ast` or a child. See [Generate Drafts from Source](/shapelang/guides/ast-drafts/).
- Other references do not count: `evidence` and `observed` lines in design memory (`rationale`, `memory`, `reevaluation`), and the `source` of an `effect candidate`.

For Shape updates, currency is per file: the checker does not know which references were written for this change, so every reference in a `.shape` file that is in the list counts, including old ones. Two consequences follow:

- A reference in a file that the change does not touch never covers the change, however well it matches.
- An old reference in a file that the change does touch covers its path again. If a change adds an attestation to `shape/history.shape` for `src/history/reporting.ts`, the existing `source ts("src/history/log.ts#appendRevision")` also covers any change to `src/history/log.ts` in the same change set.

Reviewers therefore need to check which references in a touched `.shape` file still describe the change.

Attestations can be held to the change itself. Give the check the commit the changed-file list was diffed against:

```bash
shp check --changed-files changed.txt --base-ref origin/main
```

`--base-ref` reads the Shape model at the merge base of `origin/main` and `HEAD` from git, and an attestation counts only when no attestation with the same kind, path, and reason exists there. One carried over unchanged from an earlier change does not count, even if its file was edited for another reason, and the check reports it as a `stale attestation` warning. Without a base, attestations follow the per-file rule too, so an unrelated edit to their file revives every attestation in it; pass a base in CI.

Coverage verifies co-change, not fidelity. It confirms that a current `.shape` file names each changed governed file. It does not check that the claims describe what the code does; that judgement belongs to the reviewer, optionally helped by the [Claude review job](/shapelang/guides/ci/#claude-contract-review-optional).

## Find the decisions a change touches

Before you edit a file, ask the model what the file must preserve. `shp decisions` is not in the pinned release yet; use it once `shp --help` lists it.

```bash
shp decisions src/editor/merge.ts
```

Name each file you plan to edit or create. A path need not exist yet: for a new file such as `src/history/purge.ts`, the command lists the implementations whose `paths` match it, the bindings it would trigger, and the decisions on them, before the file is written. After the edit, or in review, `shp decisions --changed-files changed.txt` lists the decisions the whole change touches.

For each path, `shp decisions` lists the functions and implementations that name it, the memories, rationales, rules, and final forbids recorded on them, their components, resources and relations, with each decision's text and owner, and the bindings it triggers. A file only an implementation governs also lists the decisions on its component's functions, and rules that bind every component (`forbid provides`, `forbid hypercycle`) are listed once at the end. A `forbid path` rule that binds the file only because its source reaches the file's component takes one line; `--expand-reachable-rules` prints it in full. Each memory and rationale says whether `shp check --changed-files` will require a reevaluation when the path changes; the answer reads the model without a base, so a memory the pull request adds does not fire in the gate. Keep each decision, or ask its owner before changing it. A path that no function, implementation, binding or `enforced_by` test names is reported as such: model silence is not evidence either way. The [CLI Reference](/shapelang/reference/cli/#shp-decisions) shows the output.

## Update the model when code changes

1. Make the edit that fits the case below.
2. Write `changed.txt` as described above. Do this after the edit, so that the list names the `.shape` file beside the code.
3. Run `shp fmt --check` and the pull-request gate with your base branch as the base:

   ```bash
   shp check --changed-files changed.txt --base-ref origin/main --check-cited-paths --check-loosening
   ```

   Add `--check-source-effects` once `shp check --help` lists it. The formatter drops comments, so a `.shape` file that contains comments never passes `shp fmt --check`; see the [CLI Reference](/shapelang/reference/cli/).

If `shp explain TARGET` shows a guard on a claim you are changing, read [Guarded targets](#guarded-targets) first. If the check reports `bound docs change missing`, see [Bindings](#bindings).

### The architecture changed

Find the claims that describe the changed behaviour, such as a component and its functions, their effects and grants, a resource, an implementation's paths, or a relation, and edit them in place so that they match the code. Cite the changed file in a function's `source` or in an effect entry's `evidence`; only those references make the update count for coverage.

Rules, traits, memories, and rationales are different: they record decisions, and a decision outranks the code. If the new code breaks one, such as a purge that deletes from `revisions` while `Revision` is `AppendOnly`, change the code, or ask the decision's owner, named in the `who` block of its memory or rationale. Only the owner changes a decision. When they do, `shp check --check-loosening` still reports the edit: as `rule loosening` when the edit is what lets the change pass, and, not in the pinned release yet, as a `decision edit` whenever it removes or narrows a decision. The pull request records the owner's reason as [Approve a rule loosening](/shapelang/guides/ci/#approve-a-rule-loosening) describes.

In this example, a change adds `src/history/export.ts`, which reads revisions. Add the function to `RevisionLog` in `shape/history.shape`:

```shape no-verify
  fn exportRevisions
    source ts("src/history/export.ts#exportRevisions")
    effects complete {
      Read<Revision>
        evidence ts("src/history/export.ts#exportRevisions")
    }
```

`changed.txt` then contains both files:

```text
shape/history.shape
src/history/export.ts
```

```text
$ shp check --changed-files changed.txt
Shape check passed.
```

A covered change still has to pass conformance. If the new claim were `HardDelete<Revision>`, coverage would accept it, but the `forbid final` on `AppendOnly` would reject it; the [Quickstart](/shapelang/learn/quickstart/) walks through that failure.

Deleting a governed file needs one more step. The deleted path still appears in the diff, and coverage has no notion of removal. When the change also removes the function whose `source` named the file, nothing in the model names the path any more, so coverage fails for it. Cover it with an `attest no_shape_change` that names the deleted path and gives a reason recording the removal; the next case shows the form. A file that moved, rather than went away, needs no attestation; see [Moved files](#moved-files).

### Moved files

With `--no-renames`, a moved file appears in the list twice: its old path as a deletion and its new path as an addition. Update the `source` of each function that moved with it to the new path, in a `.shape` file in the list, and both paths are covered. The new path is cited by the updated function. The old path is covered because it no longer exists and, with a base model (`--base-ref` or `--base-model`), a function whose `source` named it at the base now names another changed path, which is the record of the move. A file that still exists at its old path was not moved: if it changed, it needs its own Shape update or attestation, even when its function now cites another file. If `src/history/log.ts` becomes `src/history/revisions.ts`:

```text
shape/history.shape
src/history/log.ts
src/history/revisions.ts
```

```shape no-verify
  fn appendRevision
    source ts("src/history/revisions.ts#appendRevision")
    effects complete {
      Append<Revision>
        evidence ts("src/history/revisions.ts#appendRevision")
    }
```

```text
$ shp check --changed-files changed.txt --base-ref origin/main
Shape check passed.
```

Without a base model, coverage cannot see where a function's `source` pointed before, so the old path needs an attestation like a deleted file. A moved file whose functions were removed from the model, rather than updated, is a deletion too.

### The architecture is unchanged

When a governed file changes without changing any claim, such as a formatting-only edit, add an attestation to a `.shape` file:

```shape
attest no_shape_change {
  source ts("src/history/reporting.ts")
  reason "Formatting-only change; no resource access or effect changed."
}
```

With `shape/history.shape` and `src/history/reporting.ts` in `changed.txt`, `shp check --changed-files changed.txt` prints `Shape check passed.`

An attestation declares exactly one `source` and one `reason`, so use one attestation per changed file. Write it for this change: with a base model, an older attestation for the same path does not count, so give the new one its own reason and delete the stale one. Use `no_shape_change` only when the contract is truly unchanged: coverage accepts the attestation whether or not its reason is true, so it can hide real model drift from everyone but the reviewer. An attestation never waives a `forbid final`; nothing does. See the [Effect Model](/shapelang/concepts/effect-model/).

`--check-source-effects` (not in the pinned release yet) catches the plainest false attestation. If `src/history/purge.ts` is attested as housekeeping but runs `db.deleteFrom("revisions")`, the check fails with `forbidden effect in source`, whether the file is governed, attested, or outside every implementation's paths. It matches `revisions` to a resource through a `storage` value or the resource's own name, and `revisions` is not `Revision`, so declare the table on the resource with `storage postgres.table("revisions")`. [Analyzer Hints](/shapelang/guides/analyzer/#gate) lists what the check does not see.

### The effects are not known yet

When a function's effects are not yet known, write `effects unknown` rather than guessing or writing an empty `effects complete {}`:

```shape no-verify
  fn importLegacyRevisions
    source ts("src/history/import.ts#importLegacyRevisions")
    effects unknown
```

A draft that is not ready for strict checks stays outside `shape/`, where default discovery does not load it. Check it by naming the file, here `draft.shape`, a copy of the `history` module with this function added. Naming files replaces discovery, so the draft must declare everything it references:

```text
$ shp check --allow-unknown-effects draft.shape
warning: unknown effects

RevisionLog.importLegacyRevisions declares effects unknown.

caused by:
  - draft.shape: fn RevisionLog.importLegacyRevisions

Shape check passed with warnings.
```

The exit code is `0`. `--allow-unknown-effects` turns only `unknown effects` into warnings, and every other check still blocks; the flag is described in the [CLI Reference](/shapelang/reference/cli/).

Once the function moves into `shape/history.shape` and that file is in the list, its `source` covers `src/history/import.ts`, but strict `shp check` rejects the unknown summary with exit code `1`:

```text
$ shp check --changed-files changed.txt
error: unknown effects

RevisionLog.importLegacyRevisions declares effects unknown.

caused by:
  - shape/history.shape: fn RevisionLog.importLegacyRevisions
```

A strict CI gate therefore rejects the change until every unknown in an authored module is resolved. The [Effect Model](/shapelang/concepts/effect-model/) explains unknown and complete summaries.

## When coverage fails

If the change adds `src/history/export.ts` but no current `.shape` file names it, coverage fails. With the model from [Governed paths](#governed-paths) unchanged and only `src/history/export.ts` in `changed.txt`, the check writes this to stderr and exits `1`:

```text
$ shp check --changed-files changed.txt
error: governed source changed without current Shape update

Changed file: src/history/export.ts
Governed by: history::RevisionLogImpl
Matched path: src/history/**/*.ts
Required: if the architecture changed, update the Shape claims that cite this file in a changed .shape file; if it did not, add a no_shape_change attestation naming this file with a reason written for this change.

caused by:
  - shape/history.shape: implementation RevisionLogImpl
  - shape/history.shape: implementation RevisionLogImpl path src/history/**/*.ts
```

The pinned release prints a shorter `Required:` line: `Required: update a current .shape file with matching source/evidence, or add a no_shape_change attestation.` The same diagnostic appears when `shape/history.shape` has the new function but is missing from `changed.txt`. Fix it with one of the cases above. `shp coverage --changed-files changed.txt` reports the same diagnostic.

## Bindings

A binding pairs trigger paths with required paths that must change alongside them, typically documentation:

```shape
binding HistoryDocs {
  when_changed paths {
    "src/history/**/*.ts"
  }
  require_changed paths {
    "docs/history.md"
  }
  allow attest docs_not_needed
}
```

A changed path that matches a `when_changed` glob is a trigger path, and it triggers the binding. One changed path that matches any `require_changed` glob then satisfies the whole binding. Otherwise, each trigger path needs a current attestation of a kind that the binding lists in `allow attest`, with the same exact-path, non-empty-reason, and currency rules as coverage. A binding with no `allow attest` line has no attestation escape. Unlike coverage, bindings do not skip `.shape` files, so a `when_changed` glob can name model files.

With this binding in `shape/history.shape`, the `exportRevisions` update above now fails with exit code `1`, because `docs/history.md` did not change:

```text
$ shp check --changed-files changed.txt
error: bound docs change missing

binding history::HistoryDocs was triggered by src/history/export.ts.
Required: change one of docs/history.md, or add attest docs_not_needed.

caused by:
  - shape/history.shape: binding HistoryDocs
  - shape/history.shape: binding HistoryDocs when_changed src/history/**/*.ts
```

Changing `docs/history.md` fixes it. When the docs do not need to change, add the permitted attestation to a `.shape` file in the list:

```shape
attest docs_not_needed {
  source ts("src/history/export.ts")
  reason "Export is internal tooling; the history docs describe no export behaviour."
}
```

The attestation kind is any identifier, and `docs_not_needed` is a convention: a binding accepts exactly the kinds its `allow attest` lines name, and coverage accepts only `no_shape_change`. Only `shp check --changed-files` enforces bindings; `shp coverage` does not.

With a base model, a `.shape` file that changed only in its attestations does not trigger a binding: its text with attestations removed matches the base version, so no model claim changed. Adding or deleting attestations therefore never demands a docs change.

## Prune stale attestations

Once a change merges, its attestations have done their job. Later checks with a base model report them as `stale attestation` warnings, and `shp attest prune` deletes them:

```bash
shp attest prune --base-ref origin/main
```

Prune removes each attestation whose kind, path, and reason already exist in the base model, including one added inside a `change` block, together with the whitespace that separates it from its neighbour. It keeps every other byte of the file and the attestations you wrote for the current change. Git history keeps every removed decision. Running it in any change that touches the model keeps attestations from piling up. Flags are in the [CLI Reference](/shapelang/reference/cli/#shp-attest-prune).

## Guarded targets

Some claims carry design-memory guards. A guard fires from a `change` declaration that modifies or removes the guarded target: `modify fn`, `remove fn`, or the `component`, `resource`, `relation`, `rule`, and `implementation` forms (`rule` and `implementation` not in the pinned release yet). A `modify component` or `remove component` entry also fires the guards of each function it rewrites or drops (not in the pinned release yet). Editing a guarded declaration in place in the model produces no change event, so its guard does not fire. Editing the guarded code does: with `--changed-files`, a guard on a function fires when the file in its `source` is in the list, and any guard fires when a test its memory or rationale lists in `enforced_by` is in the list (not in the pinned release yet). A fired guard is satisfied by a valid `reevaluation`, never by an attestation. With a base model (`--base-ref` or `--base-model`), a guard fired by a file edit or by a `change` entry new in this pull request needs a reevaluation written for this change, one whose summary no base reevaluation has; a `change` entry carried over unchanged from the base keeps any valid reevaluation. The `summary` rule and the rule for `change` entries are not in the pinned release yet. There, a reevaluation that differs from every base reevaluation in any field, even only its `decided_on` date, counts as written for this change, and any valid reevaluation of the memory or rationale clears every `change` entry it guards, so check that a reevaluation in the diff records a new review. Before changing a guarded target, run `shp decisions PATH` for the decisions on the file you will edit (not in the pinned release yet), `shp obligations` for open obligations (it lists only guards that a `change` entry fires; a guard fired by editing the `source` file or an `enforced_by` test shows only in `shp check --changed-files`) and `shp explain TARGET` to see which contexts guard it; `shp memory` lists recorded memory and rationale but not their guards. [Design Memory](/shapelang/concepts/design-memory/) explains guards, `change` declarations, and reevaluation.
