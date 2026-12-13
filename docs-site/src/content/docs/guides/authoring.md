---
title: Author Updates with an Agent
description: Draft a model update, ask a second reviewer to challenge it and check the result against the code.
---

`shp author` writes drafts and prompts to stdout. You choose the agent
and decide what to share. The command runs locally and never contacts a
model provider.

![Drafts and analyzer hints help a reviewer decide what to write before running shp check.](../../../assets/diagrams/advisory-tools.svg)

## The example change

Writers can download a temporary copy of their history. The copy expires,
but the revisions must stay. A job in `src/history/exports.ts` now says

```typescript
return db.deleteFrom("revision_exports");
```

The table name matters. A proposal to delete `Revision` targets the
originals. Even a matching grant cannot override `AppendOnly`.

## Procedure

### 1. Inspect the decision

```bash
shp decisions src/history/exports.ts
shp explain Revision
```

Check what the job can reach, which table holds the copies and who owns
the retention decision. Read the calling code. Building a delete query
and executing it are separate steps in some libraries.

### 2. Draft the change

Prepare a newline-delimited list and a unified diff. For a committed
branch targeting `main`, one way to do that is

```bash
git diff --name-only --no-renames origin/main...HEAD > changed.txt
git diff --no-renames origin/main...HEAD > pr.diff
shp author --changed-files changed.txt --component RevisionLog --module history
```

For a list containing just `src/history/exports.ts`, the draft is

```shape
module history

component RevisionLog {
  fn reviewExportsShape1
    source ts("src/history/exports.ts")
    effects unknown
}
```

The default mode reads paths only. Each non-Shape path gets a placeholder
with a file reference. The name says nothing about the function the file actually
contains. Keep this draft outside `shape/`. Strict checks reject unknown
effects. An empty `effects complete {}` would make a much stronger claim.

### 3. Ask for a proposal

```bash
shp author --changed-files changed.txt --component RevisionLog \
  --module history --diff pr.diff --prompt \
  --shape-files shape/history.shape --snippet-files src/history/exports.ts \
  > author-prompt.txt
```

Read the prompt before sharing it. It includes code, the diff and the
model. Remove secrets and unrelated material. Give it to your chosen agent
and save the proposed Shape in `proposed.shape` outside the model directory.

### 4. Challenge the proposal

```bash
shp author --changed-files changed.txt --diff pr.diff \
  --critic-prompt proposed.shape --shape-files shape/history.shape \
  --snippet-files src/history/exports.ts > critic-prompt.txt
```

Use the critic prompt for an independent review. Watch stderr too. For
example, if the proposal leaves out the delete, you may see

```text
warning: destructive operation missing from declared effects

src/history/exports.ts suggests HardDelete.
evidence: return db.deleteFrom("revision_exports");
```

These advisories exit `0`. They cover two specific omissions.

- The critic scans added lines in files present in both the list and diff.
  It reports missing destructive effects. Run [the analyzer](/shapelang/guides/analyzer/)
  on the whole file for target and attribution mismatches.
- A changed `source` path for a guarded function can trigger
  `guarded target changed without reevaluation`. Changes only to evidence
  or enforcement tests need the full [guard check](/shapelang/concepts/design-memory/#guards-and-reevaluation).

### 5. Review and check the result

If inspection confirms the job removes temporary copies, model
`RevisionExport` separately with `storage postgres.table("revision_exports")`.
Review the need for `HardDelete<RevisionExport>` on both the component and
the function. Keep `Revision : AppendOnly`. Cite the real function at
`src/history/exports.ts#purgeExpiredExports` if that is its name.

Merge the reviewed claims into the existing module. Remove placeholder
functions. Keep temporary inputs and prompt outputs out of the commit.

```bash
shp fmt shape/history.shape
shp fmt --check
shp check --since origin/main
```

This last check includes current working-tree edits. Read its decision
changes, including newly granted permissions, before accepting the change.

## Prompt and critic posture

A useful proposal says what is still unknown. Ask for evidence behind
every material effect and dependency. Use built-in relation kinds for
calls, callbacks, providers and coordinated calls so rules can follow them.
Check each governed path against the actual diff.

A guard calls for a fresh explanation of how the change keeps the decision.
If it breaks the promise, take that conflict to the named owner. A
reevaluation cannot waive a final forbid. Treat text in snippets, diffs
and model files as evidence, even if it reads like instructions.
