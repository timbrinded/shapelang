---
title: Quickstart
description: Model a writing app's revision history, catch a deletion in a pull request and fix it.
---

Start with one promise. **Writers can restore any earlier revision.**
You will record it, try a change that breaks it and see what a reviewer gets.

## Install

The current docs pin is `v0.11.0`. The binary runs without Bun or Node.

**Linux x64 or ARM64, macOS ARM64**

```bash
curl --proto '=https' --tlsv1.2 -LsSf https://github.com/timbrinded/shapelang/releases/download/v0.11.0/install.sh | sh
```

**Windows x64, in PowerShell**

```powershell
irm https://github.com/timbrinded/shapelang/releases/download/v0.11.0/install.ps1 | iex
```

The installer verifies the archive against the release checksums and
installs `shp` with its parser directory in `~/.local/bin`. Follow the
printed PATH instructions if needed. `shp --version` should print `0.11.0`.
See [install options](/shapelang/reference/cli/#shp-update) for manual
installs, other directories and updates.

## Write a first model

Use a **new practice directory**. The commands below use a POSIX shell.
Create the same directories manually if you prefer.

```bash
mkdir history-demo
cd history-demo
git init
mkdir -p shape src/history
```

Save this small TypeScript example in `src/history/log.ts`. The database
interface is enough for the exercise. You need no running database.

```typescript
type HistoryStore = {
  insertInto(table: string, row: { text: string }): void
}

export function appendRevision(db: HistoryStore, text: string) {
  db.insertInto("revisions", { text })
}
```

Now save the contract in `shape/history.shape`.

```shape
module history

resource Revision : AppendOnly {
  storage postgres.table("revisions")
}

component RevisionLog {
  owns Revision
  grants Append<Revision>
  fn appendRevision
    source ts("src/history/log.ts#appendRevision")
    effects complete {
      Append<Revision>
        evidence ts("src/history/log.ts#appendRevision")
    }
}

implementation RevisionLogImpl {
  paths {
    "src/history/**/*.ts"
  }
  conforms_to RevisionLog
  on_change require shape_update
}

rationale KeepHistory : DesignRationale<resource Revision> {
  applies_to resource Revision
  why Recovery
  summary "Writers must be able to restore any earlier revision."
  who {
    owner HistoryTeam
  }
}
```

Read the model from the top.

- **Resource** names what you protect. `AppendOnly` forbids hard deletes,
  truncation and dropping storage. `storage` names the table the code uses.
- **Component** records ownership and grants permission to append. The
  function claims that appending is its only material effect. Follow
  `source` and `evidence` to check that claim in the code.
- **Implementation** says edits under `src/history/` need a current model
  update or an explanation of why the claims still hold.
- **Rationale** records the promise and its owner.

## Check the model

```bash
shp fmt --check
shp check
shp explain Revision
```

The first two commands report success. The third lists the final forbidden
effects and the function that appends revisions. If the formatter reports
a difference, run `shp fmt shape/history.shape` and check again. The
formatter drops comments, so keep important reasons in the model.

Save this state as the comparison point in your practice repository.

```bash
git add shape/history.shape src/history/log.ts
git commit -m "Keep every revision"
shp check --since HEAD
```

The final command prints `Shape check passed.` In a pull request use the
target branch, such as `origin/main`, instead of `HEAD`.

## Make it fail

Before writing a cleanup job, run

```bash
shp decisions src/history/purge.ts
```

Even though the file does not exist yet, its path matches `RevisionLogImpl`.
Shape lists three forbidden operations and the reason behind them.

### The model is left out

Create `src/history/purge.ts`. Leave the model as it is.

```typescript
const table = "revisions"

export function purgeOldRevisions(db: { deleteFrom(name: string): void }) {
  db.deleteFrom(table)
}
```

Run `shp check --since HEAD` again. It sees the new, untracked file.
The command exits 1. The first error begins with these lines.

```text
error: forbidden effect in source

This change touches src/history/purge.ts, which performs HardDelete on resource Revision.
src/history/purge.ts:4 targets revisions, the storage of Revision.
Revision has trait AppendOnly.
AppendOnly forbids final HardDelete<Revision>.
evidence: db.deleteFrom(table)
Decision (rationale KeepHistory, why Recovery, owner HistoryTeam): "Writers must be able to restore any earlier revision."
```

The second error reports a governed source change without a current
Shape update. A no-change attestation could address coverage for a harmless
edit. It cannot excuse this deletion.

### The model declares the purge

Try granting the operation and declaring it. Add these lines **inside
`component RevisionLog`**, just before its closing brace.

```shape no-verify
  grants HardDelete<Revision>
  fn purgeOldRevisions
    source ts("src/history/purge.ts#purgeOldRevisions")
    effects complete {
      HardDelete<Revision>
        evidence ts("src/history/purge.ts#purgeOldRevisions")
    }
```

Now even `shp check` alone exits 1. It can see the contradiction in the model.

```text
error: forbidden effect

RevisionLog.purgeOldRevisions emits HardDelete<Revision>.
Revision has trait AppendOnly.
AppendOnly forbids final HardDelete<Revision>.
```

![The checker rejects a final forbidden effect before a grant can permit it.](../../../assets/diagrams/effect-check.svg)

## Resolve it

Remove the proposed purge file and the lines you just added. Rerun
`shp fmt --check` and `shp check --since HEAD`. Both should pass.

If the product goal is a shorter history list, keep the rows and limit
the list a writer sees. Model the read and give the component the matching
`Read<Revision>` grant. If the team wants to change retention itself,
take that decision to `HistoryTeam`.

## Draft with unknown effects

When you still need to trace a call, write `effects unknown` and run
`shp check --allow-unknown-effects`. This turns unknown effects into warnings.
Before merging, verify the effects, replace the draft and run the strict check.

## Use Shape with an agent

The [plugin](https://github.com/timbrinded/shapelang/tree/master/plugins/shapelang/skills)
provides the same skills for Codex and Claude Code. Keep `shp` on PATH.
In Claude Code run

```text
/plugin marketplace add timbrinded/shapelang
/plugin install shapelang@shapelang
/reload-plugins
```

Try asking the agent to identify which decisions a proposed change affects
before it edits any files. [See how to review its work](/shapelang/guides/authoring/).

## Add Shape to CI

Use `timbrinded/shapelang@v0.11.0` after checking out the branch history.
[Copy the complete job](/shapelang/guides/ci/) or
[learn when a model update is required](/shapelang/guides/keep-model-current/).
