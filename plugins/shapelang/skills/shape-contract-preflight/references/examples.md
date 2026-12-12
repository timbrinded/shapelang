# Preflight Examples

Use these current-CLI cases to calibrate concise planning briefs.

## Guarded Refactor With Unknown Effects

Task:

```text
Refactor Editor.mergeAutosaves without changing behavior.
```

Record the function as known, likely implementation details as assumptions, and effects as unknown until source inspection. When `<SHAPE_CMD> --help` lists `decisions`, start with `<SHAPE_CMD> decisions src/editor/merge.ts`. Its section for the file names the decision, its owner, and that editing the file requires a reevaluation:

```text
src/editor/merge.ts
  functions:
    fn Editor.mergeAutosaves (source, effect evidence)
  implementations:
    EditorImpl: conforms_to Editor, on_change require shape_update
  memories and rationales:
    Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."
      applies to fn Editor.mergeAutosaves, status Explained
      reevaluation required if this path changes: yes, src/editor/merge.ts is the source of fn Editor.mergeAutosaves
```

Run focused `explain`, `graph show`, `memory`, and `obligations`.

Simulate:

```shape
module editor

change MergeRefactor {
  modify fn Editor.mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects unknown
}
```

Return `blocked_by_contract` if the valid baseline plus proposal reports an unsatisfied guard. Draft unknown-effect allowance does not weaken that obligation. Pass on the three ways forward that the guard error's `Required:` gives:

```text
Required:
  keep the protected shape;
  if the change keeps the decision, add a reevaluation satisfying memory MergeRefactorConstraint, written for this change, whose summary says how;
  if it drops the decision, stop and ask EditorTeam.
```

For a refactor that keeps the sort, the reevaluation is the expected route. In the pinned release, `Required:` says only to add a reevaluation satisfying memory MergeRefactorConstraint or preserve the protected shape, and names no owner; `explain MergeRefactorConstraint` prints `owner: EditorTeam`.

## Invalid Baseline

When strict baseline checking already fails, return:

```text
decision: baseline_invalid
```

Include the baseline diagnostics and do not attribute them to the proposed change.

## Destructive Effect Against Final Rule

Task:

```text
Add purgeExpired to delete old audit events.
```

Simulate the source-supported `HardDelete<AuditEvent>` effect. Return `blocked_by_contract` when the current model derives a final forbid.

Do not propose removing the final forbid as a simulation fix.

## Plan That Narrows A Decision

Task:

```text
Show coming-soon teasers from followed authors' drafts in the feed.
```

The outcome needs a `calls` relation from `Feed` to `DraftStore`, and rule `no_feed_to_drafts` forbids every path from `Feed` to `PrivateDraft` over `calls` or `provides`. A proposal with that relation alone returns `blocked_by_contract` with the `forbidden path` witness. A proposal that also narrows the rule returns `loosens_contract`:

```shape
module feed

change UpcomingStoriesTeaser {
  add relation FeedCallsDraftStore {
    kind calls
    connects Feed -> DraftStore
  }
  modify rule no_feed_to_drafts {
    forbid path Feed -> PrivateDraft over provides
  }
}
```

```text
error: decision edit

This change narrows rule no_feed_to_drafts.
  base: forbid path feed::Feed -> feed::PrivateDraft over calls or provides
  head: forbid path feed::Feed -> feed::PrivateDraft over provides
Decision (rationale DraftsStayPrivate, why Privacy, owner FeedTeam): "Readers must never see another author's unpublished drafts, so nothing the feed reaches may read private drafts."
```

Report that FeedTeam must decide; do not plan the narrowing. The pinned release answers `proceed` for the narrowed proposal, because it cannot see a decision edit inside a `change` block.

## Misspelled Target

When a `modify` or `remove` entry names a target that does not exist, the helper returns `proposal_invalid`. The function here is `listRevisions`:

```shape
module history

change ListRecentRevisions {
  modify fn RevisionLog.listRevision
    source ts("src/history/log.ts#listRevisions")
    effects complete {
      Read<Revision>
        evidence ts("src/history/log.ts#listRevisions")
    }
}
```

```text
error: invalid change

An entry of change ListRecentRevisions is not applied: modify fn RevisionLog.listRevision names no existing fn; use add fn to declare a new one.
```

Fix the name and re-run; this answer says nothing yet about the contract. The missing-target check is not in the pinned release yet: the pinned release answers `proceed` for this proposal, so check `modify` and `remove` names by hand.

## Complete Multi-Leg Outcome

Task:

```text
Preflight a workflow whose requested outcome crosses several declared endpoints.
```

List every architecture-significant leg needed to produce the outcome before creating a proposal. Include a missing leg only when its endpoints and relation kind are known. If any required leg would need to be invented, return `model_gap`. Do not treat a checker-valid partial route as evidence that the complete outcome may proceed.

Return `architecture_decision_required` only when two source-supported architectures remain and have materially different contract consequences. Return `blocked_by_contract` when the complete supported outcome conflicts with a current final rule.

## Exact Coverage Forecast

Task:

```text
Move the parser entrypoint to packages/shp-checker/src/parser/index.ts.
```

When that exact path and the governing implementation are known, report the expected implementation and binding updates. When `decisions` is available, run it on the new path: its `implementations:` and `bindings:` lines are that forecast. When the implementation symbol or destination is inferred, stay in orientation and label coverage as a forecast.

A move also changes the old path. List every `source`, `evidence`, and `enforced_by` line that cites it (`enforced_by` is not in the pinned release yet): `check --check-cited-paths` fails a line left pointing at the old path, and a changed-file list from `git diff --name-only --no-renames` names the old path, so moving a guarded function's source file fires its guard as an edit does.

When authoring or recommending the final declaration, preserve a stable symbol anchor:

```shape no-verify
source ts("packages/shp-checker/src/parser/index.ts#parseShapeModule")
```

Use the same stable anchor as effect evidence when it supports the effect. Use a file-only reference only when the target has no stable symbol.

## Thin Model

Task:

```text
Change the UI copy for the settings page.
```

Return `model_gap` only when the model is expected to cover the work but cannot locate it. For non-architecture-significant copy, state that normal repository inspection may proceed and no Shape update is implied by model silence.
