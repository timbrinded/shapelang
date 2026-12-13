# Shape

Shape is a small language for writing architecture claims in `.shape` files, and `shp` is the checker that accepts or rejects them in review and CI. A claim states something the team has decided, such as "a document's revisions are append-only", "saving a draft only appends a revision", or "the public feed never reads private drafts".

`shp check` judges only those declared claims. It reads `.shape` files and, when given, a list of changed files. It never runs application source, and reads it only under `--check-source-effects` (not in the pinned release yet), which scans changed files lexically for deletes that a recorded final forbid rules out. So it does not prove that the implementation matches them, and it does not replace tests, typechecks, or code review.

![shp check reads the authored .shape files and changed.txt, and reads changed source lexically only under --check-source-effects, then accepts or rejects the claims; it never runs the application source that evidence refs point at, which tests, typechecks, and code review still judge.](docs-site/src/assets/diagrams/product-boundary.svg)

## Example

In a writing app, `Revision` is an append-only resource, so a function that hard-deletes revisions is rejected, even though its component grants the delete:

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
  grants Append<Revision>
  grants HardDelete<Revision>
  fn appendRevision
    effects complete {
      Append<Revision>
    }
  fn purgeOldRevisions
    source ts("src/history/purge.ts#purgeOldRevisions")
    effects complete {
      HardDelete<Revision>
        evidence ts("src/history/purge.ts#purgeOldRevisions")
    }
}
```

Saved as `shape/history.shape`, `shp check` prints this to stderr and exits 1:

```text
error: forbidden effect

RevisionLog.purgeOldRevisions emits HardDelete<Revision>.
Revision has trait AppendOnly.
AppendOnly forbids final HardDelete<Revision>.
evidence: ts("src/history/purge.ts#purgeOldRevisions")

caused by:
  - shape/history.shape: effect RevisionLog.purgeOldRevisions emits HardDelete<Revision>
  - shape/history.shape: resource Revision : AppendOnly
  - standard prelude: trait AppendOnly forbids final HardDelete<T>

Errors from recorded decisions: forbidden effect. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.
```

The closing `Errors from recorded decisions:` line is not in the pinned release yet; the pinned release prints the same error without it.

`AppendOnly` is built in. It finally forbids `HardDelete`, `Truncate`, and `DropStorage` on the resource that carries it, and nothing in the model can waive a final forbid.

## Install

Pin the version in scripts and CI:

```bash
curl --proto '=https' --tlsv1.2 -LsSf https://github.com/timbrinded/shapelang/releases/download/v0.10.0/install.sh | sh
```

On Windows:

```powershell
irm https://github.com/timbrinded/shapelang/releases/download/v0.10.0/install.ps1 | iex
```

The installer verifies the archive against the release's SHA-256 checksums and installs `shp` into `~/.local/bin` (`$HOME\.local\bin` on Windows). The binary needs neither Bun nor Node.

## GitHub Actions

On a pull request, check the model against the files the pull request changes:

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

The next release adds `--check-source-effects`; it is not in the pinned release yet. Once `shp check --help` lists it, add it to the `shp check` line. With it, a pull request that adds `db.deleteFrom("revisions")` to the writing app fails, whether the model declares the purge, attests the file, or leaves it out, as long as `Revision` names its table with `storage postgres.table("revisions")`. [Run Shape in CI](https://timbrinded.github.io/shapelang/guides/ci/) explains each flag and how to accept a reviewed exception.

The setup action installs the release named by `version` when given; otherwise, the release named by a version-tag ref such as `@v0.10.0`; otherwise, the latest release:

```yaml
- uses: timbrinded/shapelang@master
  with:
    version: v0.10.0
```

## Claude Code plugin

```text
/plugin marketplace add timbrinded/shapelang
/plugin install shapelang@shapelang
/reload-plugins
```

The plugin adds six skills: `shapelang:shape-lang`, `shapelang:shape-contract-preflight`, `shapelang:shape-contract-guard`, `shapelang:shape-index`, `shapelang:shape-review`, and `shapelang:unix-system-visualiser`. They drive the `shp` CLI, so keep the binary on your `PATH`. `shape-lang`, `shape-contract-preflight`, and `shape-review` hold a recorded decision (a rule, trait, memory, or rationale) above the code: when the code breaks one, they direct a code change or a question to the decision's owner, and never weaken or reword the decision to make a check pass. `shape-index` keeps every recorded decision and records a conflict with the code as a gap for the decision's owner. The plugin is released as `shapelang--v0.10.0` from the same commit as `v0.10.0`, but the marketplace installs the skills from the default branch, `master`, which can use commands newer than the pinned `shp`. A skill runs such a step, for example `shp decisions src/editor/merge.ts` before an edit, only when `shp --help` lists the command, so the full procedure needs the next release.

## Documentation

- [Shape](https://timbrinded.github.io/shapelang/): what the checker decides and where it stops
- [Quickstart](https://timbrinded.github.io/shapelang/learn/quickstart/): install, write a first model, and resolve a failing check
- [Language Syntax](https://timbrinded.github.io/shapelang/reference/language-syntax/)
- [CLI Reference](https://timbrinded.github.io/shapelang/reference/cli/)
- [Diagnostics](https://timbrinded.github.io/shapelang/reference/diagnostics/)

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers the Bun workspace, the local checks CI runs, and how code, docs, and the repository's own Shape model change together. [RELEASING.md](RELEASING.md) is the release procedure. [AGENTS.md](AGENTS.md) states the project's purpose for coding agents and points them to CONTRIBUTING.md.

## License

BSD 3-Clause
