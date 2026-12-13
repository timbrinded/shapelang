---
title: Quickstart
description: Install a pinned shp, write a first Shape model for a writing app's revision history, watch a final forbid reject a change, and resolve it.
---

This page installs the released `shp` binary, builds a small Shape model for the revision history of a writing app, and walks through the most common failure: a change that performs an effect the model finally forbids, first with the model left out and then with the effect declared. The [home page](/shapelang/) describes what the checker decides and where it stops.

## Install

Pin a release version in scripts and CI. The current docs pin is `v0.10.0`:

```bash
curl --proto '=https' --tlsv1.2 -LsSf https://github.com/timbrinded/shapelang/releases/download/v0.10.0/install.sh | sh
```

On Windows:

```powershell
irm https://github.com/timbrinded/shapelang/releases/download/v0.10.0/install.ps1 | iex
```

The installer downloads the release archive for your platform and verifies it against the release's `checksums.txt` (SHA-256). It then installs `shp`, with the `tree-sitter-language-pack` parser directory beside it for `shp ast`. Archives exist for Linux x64 and ARM64, macOS ARM64, and Windows x64, and each GitHub release also attaches them with `checksums.txt` for manual download. The released binary needs neither Bun nor Node.

- **Location.** The default directory is `~/.local/bin`, or `$HOME\.local\bin` on Windows. Set `SHAPE_INSTALL_DIR` to install elsewhere. The POSIX installer also accepts `--install-dir`, passed through `sh`: `curl … install.sh | sh -s -- --install-dir DIR`.
- **Version.** An installer downloaded from a release installs that release. To pin another one, replace `v0.10.0` in the URL, or set `SHAPE_VERSION` to a release tag.
- **Updates.** `shp update` replaces the running binary with the latest release, or with the tag passed to `--version`. It is for local installs; CI should pin a version instead. See the [CLI Reference](/shapelang/reference/cli/).

If the install directory is not on your `PATH`, the installer prints the line to add. For the default directory in a POSIX shell, that line is equivalent to:

```bash
export PATH="$HOME/.local/bin:$PATH"
```

The PowerShell installer prints the equivalent `$env:PATH = "<dir>;$env:PATH"` line. Confirm the install; this prints the installed version:

```bash
shp --version
```

The sample output on this page comes from the current `shp` source. The pinned release leaves out the parts marked as not in the pinned release yet, and words a few lines differently, such as the `Required:` line of a coverage error.

## Write a first model

In the writing app, each save in the editor appends a revision to the document's history, and history is append-only so that edits can always be recovered. Revisions live in the `revisions` table, and the code that touches them is under `src/history/`. Create `shape/history.shape` in your repository:

```shape
module history

resource Revision : AppendOnly {
  storage postgres.table("revisions")
}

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

rationale RevisionsAreRecoverable : DesignRationale<resource Revision> {
  applies_to resource Revision
  why Recoverability
  summary "Writers must always be able to recover an earlier revision, so revisions are never deleted."
  who {
    owner HistoryTeam
  }
}
```

Each declaration is a claim:

- `module history` names the namespace the declarations belong to.
- `resource Revision : AppendOnly` declares a resource, the data the claims protect, and attaches the `AppendOnly` trait to it. The resource need not exist as a runtime type. `AppendOnly` comes from Shape's built-in prelude, which defines it with three final forbids on the resource: `HardDelete`, `Truncate`, and `DropStorage`. Do not redeclare it: a `trait AppendOnly` in the same module replaces the prelude trait, and, once the pinned release has the check, fails with `weakened prelude trait` unless it restates all three forbids.
- `storage postgres.table("revisions")` names the table that holds the resource. The gate below uses it to recognise code that deletes from `revisions`.
- `component RevisionLog` is the part of the system that owns the resource. `owns Revision` records that ownership for reviewers; the checker only checks that the resource exists, and ownership does not affect grants.
- `grants Append<Revision>` permits the component's functions to emit that effect. An effect is an operation name, optionally targeted at a resource in angle brackets; names are free identifiers that the checker matches literally against grants and final forbids. A function that emits a targeted effect its component does not grant fails with `missing grant`, so grant only what the component needs.
- `fn appendRevision` summarises a source function; it is not an implementation. `effects complete { ... }` claims that the listed effects are all the function has.
- `source` and `evidence` are refs written `tag("path#symbol")`. `source` points at the function, and `evidence` at the code behind one effect. Reviewers follow the refs to check the claim, and coverage uses their paths to match changed files to the model. Prefer `#symbol` anchors to line numbers, which go stale.
- `implementation RevisionLogImpl` governs the files under `src/history/`. With `on_change require shape_update`, a change to any of them must come with a Shape update or an attestation; without it, nothing ties the code to the model and the gate below cannot fail.
- `rationale RevisionsAreRecoverable` records why the decision exists and who owns it. Errors that come from the decision quote it on a `Decision` line (not in the pinned release yet), so the person who meets the error knows what it protects and whom to ask.

Structural links between components, such as the editor calling the revision log, are top-level `relation` declarations, never members of a component. See [Relations and Graph Rules](/shapelang/concepts/relations/).

## Check the model

Run from the repository root:

```bash
shp check
```

```text
Shape check passed.
```

With no file arguments, `shp check` loads every `shape/**/*.shape` file under the working directory as one Shape model. File arguments replace that discovery: `shp check shape/history.shape` checks only that file. With no `shape/` directory, `shp check` warns that it found no Shape files and checked nothing; once it is given a changed-file list or a base, that warning becomes an error. The warning and the error are not in the pinned release yet; there, `shp check` prints `Shape check passed.` without checking anything. The [CLI Reference](/shapelang/reference/cli/) has the full discovery rules.

Check the formatting too:

```bash
shp fmt --check
```

```text
Shape format check passed.
```

`shp fmt` without `--check` rewrites the files in canonical form. It rebuilds each file from its parsed structure, so it drops `//` and `/* */` comments.

## Make it fail

A pull request adds a job that purges old revisions, `src/history/purge.ts`:

```typescript
import type { Database } from "../db";

export function purgeOldRevisions(db: Database, before: string) {
  db.deleteFrom("revisions", { createdBefore: before });
}
```

### The model is left out

The author changes only the code. To check a change, give `shp` the list of files it touched, written from a diff against the base branch, and the base itself:

```bash
git diff --name-only --no-renames origin/main...HEAD > changed.txt
shp check --changed-files changed.txt --base-ref origin/main
```

`src/history/purge.ts` matches the implementation's `paths`, and no changed `.shape` file names it, so coverage fails with exit code `1`:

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

Coverage asks only whether the model changed with the code. An attestation that claims nothing changed satisfies it, whether or not its reason is true:

```shape no-verify
attest no_shape_change {
  source ts("src/history/purge.ts")
  reason "Housekeeping job; no change to revision handling."
}
```

With that attestation in `shape/history.shape`, the same command passes. `--check-source-effects` closes this gap for obvious deletes: it reads each changed source file lexically, and fails when the code deletes, truncates, or drops a resource that a final forbid protects, whatever the model says about that file. The flag is not in the release this page pins yet; once `shp check --help` lists it, this is what it prints:

```bash
shp check --changed-files changed.txt --base-ref origin/main --check-source-effects
```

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

The check is lexical, so it catches the obvious delete, not a determined workaround. These still pass:

- a table name held in a variable, such as `db.deleteFrom(table)`, or SQL built at runtime;
- a false reason in an attestation, for anything other than a delete, truncate, or drop that the scanner recognises;
- deletes in test code and in the rollback of a migration file, which the check skips.

[Analyzer Hints](/shapelang/guides/analyzer/#gate) lists the forms it recognises. Review still has to read the code behind every attestation.

### The model declares the purge

An honest author adds `purgeOldRevisions` to `RevisionLog`, together with `grants HardDelete<Revision>` to allow it:

```shape
module history

resource Revision : AppendOnly {
  storage postgres.table("revisions")
}

component RevisionLog {
  owns Revision
  grants Append<Revision>
  grants HardDelete<Revision>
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
  fn purgeOldRevisions
    source ts("src/history/purge.ts#purgeOldRevisions")
    effects complete {
      HardDelete<Revision>
        evidence ts("src/history/purge.ts#purgeOldRevisions")
    }
}

implementation RevisionLogImpl {
  paths {
    "src/history/**/*.ts"
  }
  conforms_to RevisionLog
  on_change require shape_update
}

rationale RevisionsAreRecoverable : DesignRationale<resource Revision> {
  applies_to resource Revision
  why Recoverability
  summary "Writers must always be able to recover an earlier revision, so revisions are never deleted."
  who {
    owner HistoryTeam
  }
}
```

Even plain `shp check` now prints this diagnostic to stderr and exits 1:

```text
error: forbidden effect

RevisionLog.purgeOldRevisions emits HardDelete<Revision>.
Revision has trait AppendOnly.
AppendOnly forbids final HardDelete<Revision>.
evidence: ts("src/history/purge.ts#purgeOldRevisions")
Decision (rationale RevisionsAreRecoverable, why Recoverability, owner HistoryTeam): "Writers must always be able to recover an earlier revision, so revisions are never deleted."

caused by:
  - shape/history.shape: effect RevisionLog.purgeOldRevisions emits HardDelete<Revision>
  - shape/history.shape: resource Revision : AppendOnly
  - standard prelude: trait AppendOnly forbids final HardDelete<T>

Errors from recorded decisions: forbidden effect. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

The first line names the check that failed. The three sentences trace the chain from the function's claim, through the resource's trait, to the final forbid, and `evidence:` repeats the effect's ref. The `Decision` line quotes the rationale behind the forbid. `caused by:` lists the declaration behind each step and where it came from. The closing line names the errors that come from recorded decisions and says how to clear them. Both lines are not in the pinned release yet, which prints the same error without them. With `--check-source-effects`, the same delete is not reported a second time, because the function that cites `src/history/purge.ts` already declares it. [Diagnostics](/shapelang/reference/diagnostics/) explains every diagnostic.

![shp check rejects a function whose effects are unknown, then rejects each targeted effect that a trait on its resource finally forbids, and only then asks whether the component grants the effect.](../../../assets/diagrams/effect-check.svg)

The checker judges each function in this order:

1. A function that declares `effects unknown` fails with `unknown effects`; see [Draft with unknown effects](#draft-with-unknown-effects).
2. For each effect with a resource target: does a trait on that resource finally forbid it? If so, the result is `forbidden effect`, and the grant question is skipped.
3. Otherwise, does the component grant the effect? If not, the result is `missing grant`.

Effects without a resource target skip steps 2 and 3. `HardDelete<Revision>` has a target and stops at step 2, so its grant is never consulted: delete the grant and the output is identical. The [Effect Model](/shapelang/concepts/effect-model/) gives the complete check order.

## Resolve it

Nothing in the model waives a final forbid: not a grant, rationale, memory, reevaluation, or attestation. To land the purge, change one of the facts the diagnostic names:

- **Remove the destructive code.** Take the hard delete out of the source, for example by hiding old revisions with a tombstone, then remove its `HardDelete<Revision>` claim and grant from the model.
- **Change the decision.** If revisions may be deleted after all, HistoryTeam, the owner that `RevisionsAreRecoverable` names, removes `AppendOnly` from `Revision`, and reviewers approve that as a design change. With `--check-loosening`, the gate reports the removal so that it cannot pass unnoticed.
- **Move the behaviour.** Have the purge act on a resource whose traits do not finally forbid `HardDelete`, and claim the effect against that resource. That resource must hold different data: `--check-loosening` reports a second resource declared on the `revisions` table as a `decision edit` (not in the pinned release yet).

Never make the check pass by deleting the `HardDelete<Revision>` entry while the code still performs the delete. The summary claims to be complete, so a missing real effect makes the model false. `--check-source-effects` catches that for an obvious delete like this one, and only review catches it for the rest.

To continue with a passing model, remove `purgeOldRevisions`, its grant, and `src/history/purge.ts`.

## Draft with unknown effects

When a function exists but its effects are not yet known, say so with `effects unknown` inside `RevisionLog`:

```shape no-verify
  fn exportRevisions
    source ts("src/history/export.ts#exportRevisions")
    effects unknown
```

Prefer this to an empty `effects complete {}`, which claims the function has no effects. Strict `shp check` rejects unknown effects in authored modules, so an unresolved summary fails the check. (A function is exempt only when its file is under `shape/generated/ast/`, whatever its module name; that is where `shp ast` writes its drafts. The pinned release also requires the module to be `shape.generated.ast` or a child; see [Generate Drafts from Source](/shapelang/guides/ast-drafts/).) Strict `shp check` exits 1 with:

```text
error: unknown effects

RevisionLog.exportRevisions declares effects unknown.

caused by:
  - shape/history.shape: fn RevisionLog.exportRevisions
```

While drafting locally, `--allow-unknown-effects` downgrades only this diagnostic to a warning. The run prints to stdout and exits 0:

```bash
shp check --allow-unknown-effects
```

```text
warning: unknown effects

RevisionLog.exportRevisions declares effects unknown.

caused by:
  - shape/history.shape: fn RevisionLog.exportRevisions

Shape check passed with warnings.
```

Every other diagnostic still fails the run. Resolve the unknowns and run strict `shp check` before review, and never pass the flag in CI. The [CLI Reference](/shapelang/reference/cli/) has the flag's full contract.

## Use Shape with Claude Code

The Shape skills ship as a Claude Code plugin. They call the `shp` CLI, so keep the binary on your `PATH`:

```text
/plugin marketplace add timbrinded/shapelang
/plugin install shapelang@shapelang
/reload-plugins
```

The marketplace installs the skills from the repository's default branch, which can be ahead of the pinned `shp`. A skill runs a command or flag that is not in the pinned release yet, such as `shp decisions src/history/purge.ts`, only when `shp --help` lists it.

| Skill | Use it to |
| --- | --- |
| `shapelang:shape-lang` | Write, repair, explain, format, and validate `.shape` files |
| `shapelang:shape-contract-preflight` | Map a planned code change onto the Shape model and its obligations before editing |
| `shapelang:shape-contract-guard` | Compare a base and a candidate `.shape` contract for changes that loosen it |
| `shapelang:shape-index` | Create or refresh a whole-repository Shape model, when asked to explicitly |
| `shapelang:shape-review` | Review a code diff for reachable bugs, using the Shape model |
| `shapelang:unix-system-visualiser` | Generate a browsable visual atlas of an authored Shape model |

`shape-lang`, `shape-contract-preflight`, and `shape-review` treat a recorded decision as outranking the code. When a change would break a rule, trait, memory, or rationale, they change the code, add a reevaluation that says how the change keeps a guarded decision, or stop and ask the decision's owner; they never edit the decision to make a check pass. `shape-index` records such a conflict as a gap for the owner to decide.

A skill's output is advice for the author. Only `shp check` decides whether the model passes.

## Add Shape to CI

In CI, install the same pin with the setup action and run the gate on each pull request:

```yaml
steps:
  - uses: actions/checkout@v4
    with:
      fetch-depth: 0
  - uses: timbrinded/shapelang@v0.10.0
  - run: shp fmt --check
  - if: github.event_name == 'pull_request'
    env:
      BASE: ${{ github.base_ref }}
    run: |
      git diff --name-only --no-renames "origin/$BASE...HEAD" > changed.txt
      shp check --changed-files changed.txt --base-ref "origin/$BASE" \
        --check-cited-paths --check-loosening
```

- `fetch-depth: 0` fetches the base branch, which the diff and `--base-ref` read.
- `--no-renames` lists a moved file's old path as well as its new one, so moving governed code out of `src/history/` cannot hide it from coverage.
- `--check-cited-paths` fails when the model cites a file that no longer exists.
- `--check-loosening` fails when an edit to the rules is what lets the change pass, such as removing `AppendOnly` from `Revision` so that the purge above passes. Not in the pinned release yet: it also fails when the change removes or narrows any recorded decision, even when nothing depends on it.
- `--check-source-effects` fails on the purge above, whatever the model says about it. It is not in the pinned release yet; once that release's `shp check --help` lists it, add it to the `shp check` line.

[Keep the Model Current](/shapelang/guides/keep-model-current/) explains how source changes and model updates travel together. [Run Shape in CI](/shapelang/guides/ci/) explains each flag and how to accept a change that the decision's owner asked for.
