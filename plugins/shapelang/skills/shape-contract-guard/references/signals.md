# Guard Signals

Use this reference to classify normalized authored-contract changes. Keep checker diagnostics separate from advisory findings.

## Independent Dimensions

### Impact

- `high`: removes a final or material constraint, enables a destructive capability, introduces false completeness, deletes material contract, or opens a previously forbidden structural path.
- `medium`: adds broad authority, weakens review enforcement, reduces effect certainty, or removes material traceability.
- `low`: metadata-only or neutral information change.

### Support

- `none`: no decision evidence addresses the changed symbol and risk.
- `generic`: rationale, evidence, reevaluation, or attestation exists but does not address the exact change.
- `specific`: reviewable decision evidence names the affected symbol/path, semantic risk, and reason.

A recorded decision (a rule, trait, memory, or rationale) outranks the code, so only its owner can approve loosening it: the owner the checker's `Decision` line names, which is the `owner` in the `who` block of a memory or rationale on that decision at the base. The `Decision` line is not in the pinned release yet; with v0.10.0, run `memory`, which lists each memory and rationale under its target with its owner, and confirm that owner in the base `.shape` file, because `memory` reads the candidate. When no memory or rationale on the decision records an owner at the base, the owner is the repository's maintainers. Specific support for a loosened decision is that owner's approval and reason, recorded where the repository's CI asks for it, such as a line under `## Rule loosening` in the pull request body. A rationale, memory, or reevaluation that the same change adds is the author's own account: it counts as `generic` at most, however specific its text and whichever owner it names.

### Disposition

- `suspicious`: weaker contract or review surface with absent or generic support.
- `supported`: weaker contract with specific reviewable decision support or an explicit replacement constraint.
- `tightening`: equal or stronger contract with no loosening.
- `informational`: noteworthy neutral change.

Specific support changes disposition, not impact. A supported removal of a major boundary remains high-impact.

## Normalize Before Classifying

Create one before/after record per semantic root change. Search the candidate model before reporting removal:

- Was the declaration relocated?
- Was it renamed without semantic change?
- Was it replaced by an equal or stronger rule, trait, relation, implementation, or binding?
- Is the diff formatter-only or ordering-only?
- Do multiple textual changes express one underlying change?

Use an empty `replacement` only after these checks. A resource protection trait moved onto a component or function is not a replacement: there it constrains nothing (`invalid trait application`, not in the pinned release yet).

## High-Impact Signals

Report verified removal or weakening of:

- a resource protection trait;
- `forbid final`;
- `forbid hypercycle`;
- `forbid path` traversal kinds or endpoints;
- `forbid provides ... except ...`, including widened exceptions;
- ownership or a prelude structural relation;
- guarded change requirements;
- implementation coverage or binding enforcement;
- a vendored pack rule or trait;
- an authored file containing material constraints;
- `effects unknown` into an unsupported empty `effects complete`.

Escalate co-occurring constraint removal and newly allowed capability/effect on the same symbol or declared relation neighborhood as one high-impact root finding.

## Replaced Or Bypassed Decisions

These edits leave a recorded decision in the text but stop it from applying. Classify each as the removal of the decision it disables. A newer `shp` reports each as the error in brackets; present that as a checker diagnostic. Reporting these edits is not in the pinned release yet; with v0.10.0, find them in the `.shape` diff.

- a local trait named after a prelude trait, such as an empty `trait AppendOnly<T: Resource>` beside `resource Revision : AppendOnly`, so `RevisionLog.purgeOldRevisions` may hard-delete revisions (`weakened prelude trait`), or a `change` entry that removes or modifies a prelude trait (`invalid change`);
- a second `fn purgeOldRevisions` in `RevisionLog` that claims only `Read<Revision>` (`duplicate fn`; v0.10.0 applies the later one);
- `add fn Editor.mergeAutosaves` in a `change` block over the guarded function (`invalid change`), or a `modify component Editor` that rewrites it (`guarded shape changed`);
- two `change` entries for one target (`conflicting change`; v0.10.0 applies the last);
- a `modify component RevisionLog` in a new file that restates `purgeOldRevisions` with only `Read<Revision>` while `shape/history.shape` declares `HardDelete<Revision>`: only `--check-source-effects` reports the delete in the changed source (`forbidden effect in source`);
- a guarded function's `source` line deleted, or pointed at another file while the old file changes (`guarded function has no source` for a deleted line; `guarded source changed`, because the guard also fires on the base file);
- an old reevaluation renamed or redated so it reads as written for this change (`guarded source changed` still fires: only a reevaluation whose summary no base reevaluation has counts);
- `Revision`'s `storage postgres.table("revisions")` removed, or pointed at another table, while new code deletes from `revisions` (`rule loosening`, only with `--check-source-effects`); treat a removal as `suspicious`, and a repoint as `suspicious` unless the pull request body or the `.shape` diff shows the table itself was renamed;
- a new resource on a protected resource's storage, such as `resource DraftTopicSnapshot { storage postgres.table("private_drafts") }` beside `PrivateDraft` (`decision edit`);
- a function filed under another component to use that component's grants, such as the feed's draft read declared as `fn DraftStore.buildFeedDrafts` with `source ts("src/feed/feed.ts#buildFeed")` (`function outside its implementation`), or `DraftStoreImpl`'s `paths` widened over `src/feed/feed.ts` to hide it (`rule loosening`). The checker sees this only when the receiving component has an implementation with `paths`.

## Capability And Effect Widening

Classify destructive/data-moving grants and effects as high when newly enabled by the same loosening. Classify broad unused grants as medium unless current declared context shows a higher-impact boundary.

Examples include `HardDelete<T>`, `Truncate<T>`, `DropStorage<T>`, and project-defined equivalents.

## Structural Changes

Review:

- removed `calls`, `callbacks`, `provides`, or `coordinated_call`;
- a prelude kind replaced by a custom or weaker kind, or a new relation of a custom kind (`--check-loosening` fails a replaced prelude kind, or a new custom-kind relation, whose reading as a prelude kind breaks a rule; not in the pinned release yet, which reports neither, so judge both from the `.shape` diff. Where the repository's CI asks for a reason in the pull request body, a new one is accepted only with the owner's reason there, so judge whether that reason shows a link that is no dependency, and remember that a custom kind that breaks no rule today can still hide a dependency from a later one);
- removed coordinated endpoints;
- removed traversal kinds from a forbidden path;
- endpoints changed so a formerly forbidden declared route becomes reachable.

Use focused `graph show <Symbol>` first. Use global graph output only when the exact path or global rule cannot be resolved from focused incidence.

## Domain Packs And Resolution

Treat vendored modules under default discovery as active policy without requiring an import.

Report actual semantic impact when a diff:

- weakens a pack-owned rule, trait, or final forbid;
- replaces a pinned pack without reviewable provenance;
- changes module/import resolution to another declaration;
- shadows an imported name.

Do not claim that deleting an import disables a still-discovered pack-level rule.

## Review Enforcement And Traceability

Classify weakened implementations, bindings, or attestation coupling as review-enforcement impact.

Classify removed source/evidence/rationale/memory/reevaluation as traceability loss when no direct constraint also changed. Escalate traceability loss when it accompanies a high-impact loosening.

An attestation has generic support when its reason is empty-looking, generic, contradicted by the authored diff, or unrelated to the triggering changed path. Do not read application source to judge it.

A new or edited reevaluation whose summary contradicts its memory's or rationale's summary, or does not address it, is `suspicious`: it clears the guard without saying how the change keeps the decision. Compare the two summaries with `explain` on the memory or rationale. The pinned release's `explain` prints no `summary:` there, so with it read both summaries in the `.shape` files.

An `enforced_by` line (not in the pinned release yet) links a memory or rationale to the test that keeps the decision. Removing or repointing it is `--check-loosening` `error: decision edit` (`drops enforcing tests`), and a high-impact loosening when the same change edits that test. A test moved with its line is listed as a decision change, not an edit. A new reevaluation that cites an enforcing test the same change rewrites is noted under decision changes; treat it as `suspicious` unless its summary says how the rewritten test still checks the decision.

A rewritten `summary`, `why` or owner on an existing memory or rationale is reported by `--check-loosening` as `error: decision edit`, with the base and head text (not in the pinned release yet; there, read the `.shape` diff for it). The checker only sees that the text changed. Read the before and after text: a summary that now permits what it used to forbid is a loosening of the decision, even when the pull request body gives a reason.

## Recommended Actions

Choose only actions supported by the current model:

- restore or replace the constraint;
- for an intentional loosening of a recorded decision, ask the decision's owner, as Support defines it, and record their approval and reason, with a link to where they gave it, where the repository's CI asks for it; for other intentional changes, provide specific evidence;
- satisfy a reevaluation only when `memory`, `obligations`, or checker diagnostics require it;
- obtain explicit human review for a supported high-impact change.

Never present reevaluation as a generic waiver and never call a loosening necessary without source or decision evidence outside Guard's normal boundary.
