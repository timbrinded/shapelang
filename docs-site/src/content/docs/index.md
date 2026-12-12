---
title: Shape
description: Shape is a small language for architecture claims, and shp is the checker that accepts or rejects them in pull requests and CI.
template: splash
video:
  name: shape-introduction
  caption: "Shape in 73 seconds: in a writing app, a coding agent's share button would leak private drafts, and the Shape check on the pull request stops the merge. Narrated, with captions."
hero:
  tagline: Architecture claims as text files, reviewed by people, checked by shp in CI.
  actions:
    - text: Quickstart
      link: /shapelang/learn/quickstart/
      variant: primary
    - text: Design Rationale
      link: /shapelang/inside-shape/design-rationale/
      variant: secondary
---

## The problem

Architecture decisions often live only in people's heads, chat threads, or outdated diagrams. Code review then depends on someone noticing that a pull request hard-deletes a document's revision history, exposes private drafts on the public feed, or breaks a dependency rule the team already agreed.

Tests check behaviour and typecheckers check types. Neither is a natural place to state a durable decision such as "revisions are append-only" or "only the publisher may serve the story endpoint", and to keep that decision visible and enforced as the code changes.

## What Shape is

Shape is a small language for writing those decisions down as claims, and `shp` is the checker that accepts or rejects them. A claim is a declaration the author asserts, such as "`Revision` is append-only" or "`RevisionLog.appendRevision` appends revisions and does nothing else".

Claims live in `.shape` files under `shape/`. Together the files form the Shape model: the checker loads every `.shape` file it finds there and checks them as one model. People, and optionally coding agents, write the claims. Reviewers read them in the pull request like any other change.

## The boundary

Shape judges only the declared Shape model. `shp check` reads `.shape` files and, when given, a changed-file list. It never runs application source, and it reads it only under `--check-source-effects` (not in the pinned release yet), which scans the changed files lexically for deletes, truncates, and table drops that a recorded final forbid rules out. It does not prove that the implementation matches the claims, and it does not replace tests, typechecks, or code review.

A passing check means the claims are coherent with each other. When CI also supplies a changed-file list, a pass also covers the change-set checks described under [Where Shape sits in review](#where-shape-sits-in-review). Whether the claims describe the code truthfully is decided in review.

## Parts of a model

| Part | Keywords | What it claims | Read more |
| --- | --- | --- | --- |
| Resources and traits | `resource`, `trait` | The data that matters, and the effects that are finally forbidden on it | [Effect Model](/shapelang/concepts/effect-model/) |
| Components | `component`, `owns`, `grants` | Which component owns a resource, and which effects its functions may have | [Effect Model](/shapelang/concepts/effect-model/) |
| Function summaries | `fn`, `effects complete`, `effects unknown`, `source`, `evidence` | What each source function does to resources, with references to the code | [Effect Model](/shapelang/concepts/effect-model/) |
| Relations and rules | `relation`, `rule` | How components and resources connect, and which providers, paths, or cycles are forbidden | [Relations and Graph Rules](/shapelang/concepts/relations/) |
| Change governance | `implementation`, `binding`, `attest` | Which source paths need a model update when they change, and which files must change together | [Keep the Model Current](/shapelang/guides/keep-model-current/) |
| Design memory | `rationale`, `memory`, `guards`, `change`, `reevaluation` | Why a fragile target looks the way it does, and which changes to it need a recorded review | [Design Memory](/shapelang/concepts/design-memory/) |
| Modules and packs | `module`, `import` | Namespaces, and shared declarations vendored under `shape/vendor/` | [Domain Packs](/shapelang/guides/domain-packs/) |

## An example

Suppose a writing app keeps every document's history so that edits can always be recovered. Each time the editor saves, it appends a revision through the revision log, and revisions must never be hard-deleted. `Revision` is an append-only resource. `RevisionLog` is the component that owns it; it may append and read revisions, and its two functions claim only those effects:

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
  grants Append<Revision>
  grants Read<Revision>
  fn appendRevision
    effects complete {
      Append<Revision>
    }
  fn listRevisions
    effects complete {
      Read<Revision>
    }
}
```

`AppendOnly` comes from Shape's built-in prelude. Because `Revision` carries it, hard delete, truncate, and drop are finally forbidden for that resource. Saved as `shape/history.shape`, this model passes, and `shp check` prints `Shape check passed.`

Later, a pull request adds a job that purges old revisions. Its author adds a grant and a function to `RevisionLog`:

```shape no-verify
  grants HardDelete<Revision>
  fn purgeOldRevisions
    source ts("src/history/purge.ts#purgeOldRevisions")
    effects complete {
      HardDelete<Revision>
        evidence ts("src/history/purge.ts#purgeOldRevisions")
    }
```

`shp check` now fails with exit code 1:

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

The diagnostic names the claim that failed and the declarations that caused it. The grant does not help, because a final forbid on a resource's trait wins over any grant. The closing line, which names the errors that come from recorded decisions, is not in the pinned release yet.

The `source` and `evidence` refs point at the purge code, but the checker never opens a ref to check the claim; `--check-source-effects` (not in the pinned release yet) scans changed files whatever the refs say. Reviewers follow the refs to check the claim against the code, and coverage uses their paths to match changed source files to the model. The [Quickstart](/shapelang/learn/quickstart/) builds this model step by step and shows how to resolve the failure.

## Where Shape sits in review

![shp check reads the authored .shape files and changed.txt, and reads changed source lexically only under --check-source-effects, then accepts or rejects the claims; it never runs the application source that evidence refs point at, which tests, typechecks, and code review still judge.](../../assets/diagrams/product-boundary.svg)

In a pull request that touches the architecture, three parties act on the same change:

- **The author** changes the code and the `.shape` claims that describe it. When a source file the model governs changes but its architecture does not, the author records an `attest no_shape_change` with a reason instead. `shp author`, `shp ast`, or a coding agent can draft the update; a draft is a suggestion until a person reviews it. Before editing a file the model names, the author can run `shp decisions` on it to list the decisions recorded for it; on the [Quickstart](/shapelang/learn/quickstart/) model, `shp decisions src/history/log.ts` lists `RevisionsAreRecoverable` and the three `AppendOnly` final forbids (not in the pinned release yet).
- **Reviewers** read the changed claims next to the code, follow the `source` and `evidence` refs, and read any rationale, memory, or reevaluation attached to guarded targets. When the gate reports a rule loosening, they check that the decision's owner gave a reason for it; [Run Shape in CI](/shapelang/guides/ci/#approve-a-rule-loosening) shows how to record that reason in the pull request body.
- **CI** runs `shp check --changed-files changed.txt --base-ref "origin/$BASE_REF" --check-cited-paths --check-loosening`, and adds `--check-source-effects` once `shp check --help` lists it. It checks the whole model, requires a Shape update or attestation in the same change for each changed governed source file, enforces bindings such as a paired docs change, fails when the model cites a file that no longer exists, and fails when an edit to a rule, trait, memory, or governed path is what lets the change pass. Not in the pinned release yet: it also fails when the change removes or narrows any recorded decision, whether or not anything depends on it. On failure, the diagnostic names the failing claim and its causes. The author changes the code, corrects a claim that described the code wrongly, or, for a guard, adds a reevaluation that says how the change keeps the decision. A recorded decision, such as `AppendOnly` on `Revision`, changes only when its owner agrees.

Tests, typechecks, and code review keep running beside Shape.

## Limits worth knowing

- **Final forbids are final.** Grants, rationale, memory, reevaluation, attestations, and imports cannot waive a `forbid final`. See [Effect Model](/shapelang/concepts/effect-model/).
- **Unknown effects must be explicit.** Write `effects unknown` while a function's effects are not known, because an empty `effects complete {}` claims the function has none. Strict `shp check` rejects `effects unknown` in authored modules, so unresolved analysis fails the check.
- **Coverage checks that the model changed, not that it is right.** A function `source` or effect `evidence` ref for the changed path satisfies coverage whenever its `.shape` file is part of the change, and so does a `no_shape_change` attestation that is new relative to the base model, whether or not the claim is accurate. See [Keep the Model Current](/shapelang/guides/keep-model-current/).
- **Guards fire on three triggers, and an in-place edit is not one.** A guard requires a `reevaluation` when a `change` entry modifies or removes its target; with `--changed-files`, when a guarded function's `source` file changed, at the head or the base; and when a test its memory or rationale lists in `enforced_by` changed (the base `source` and `enforced_by` triggers are not in the pinned release yet). Editing the guarded declaration itself in place in the Shape model fires nothing. See [Design Memory](/shapelang/concepts/design-memory/).
- **Hints and drafts are advisory.** `shp analyze`, `shp ast`, and `shp author` inform the author; only `shp check` decides whether the model passes. `shp analyze --shape-files` exits 1 when it reports a warning, but it never changes the result of `shp check`. The one route from analyzer hints to a result is `shp check --check-source-effects` (not in the pinned release yet), which fails a change whose source deletes, truncates, or drops a resource that a final forbid protects. See [Analyzer Hints](/shapelang/guides/analyzer/).

## Reading paths

| You want to | Read |
| --- | --- |
| Decide whether Shape fits your team | This page, then [Design Rationale](/shapelang/inside-shape/design-rationale/) |
| Adopt Shape in a repository | [Quickstart](/shapelang/learn/quickstart/), [Keep the Model Current](/shapelang/guides/keep-model-current/), [Run Shape in CI](/shapelang/guides/ci/) |
| Write and maintain claims | [Effect Model](/shapelang/concepts/effect-model/), [Relations and Graph Rules](/shapelang/concepts/relations/), [Design Memory](/shapelang/concepts/design-memory/), [Language Syntax](/shapelang/reference/language-syntax/) |
| Look up a command or an error | [CLI Reference](/shapelang/reference/cli/), [Diagnostics](/shapelang/reference/diagnostics/), [Glossary](/shapelang/reference/glossary/) |
| Contribute to Shape | [CONTRIBUTING.md](https://github.com/timbrinded/shapelang/blob/master/CONTRIBUTING.md), then [Checker Pipeline](/shapelang/inside-shape/checker-pipeline/) |
