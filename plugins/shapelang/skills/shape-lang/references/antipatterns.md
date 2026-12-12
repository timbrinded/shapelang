# Antipatterns

Use this when reviewing Shape authored by an agent. Report the concrete invariant that is missing and the smallest Shape change that fixes it.

## Review Findings

### Long prose instead of typed claims

Detect: summaries or reasons carry architecture facts that should be declarations.

Why wrong: prose is not typechecked.

Smallest fix: move the claim into `resource`, `component`, `grants`, `effects`, `relation`, `rationale`, `memory`, or `reevaluation`.

### Broad grant added to silence a diagnostic

Detect: a new `grants HardDelete<T>` appears without an architectural decision.

Why wrong: grants are capabilities, not checker appeasement.

Smallest fix: remove the grant unless the component is genuinely allowed to emit the effect.

### Uncertainty hidden as complete effects

Detect: `effects complete` appears with missing evidence, empty body, or known unresolved analysis.

Why wrong: complete means exhaustive.

Smallest fix: use `effects unknown`, or add every material effect with evidence.

### Governed source changed without a real model update

Detect: a changed file matches an implementation path, but only vague attestation or no model update exists.

Why wrong: coverage must show how the architecture model changed or why it did not.

Smallest fix: update the owning global model with `source`/`evidence`, or add a narrow `attest no_shape_change`.

### Memory Guard missing context

Detect: `PreserveInline`, `RequiresDescription`, `RefactorSensitive`, `NonIdiomatic`, `ProtectedCheckOrder`, or `TestOnly` appears without the required rationale/memory/description.

Why wrong: shape traits derive typed review obligations.

Smallest fix: add the required context for the exact target — `fn Component.name`, `component Name`, or `resource Name` — matching where the trait is borne.

### Context target mismatch

Detect: `InlineRationale<fn A.x>` with `applies_to fn A.y`.

Why wrong: the checker treats context targets structurally.

Smallest fix: make the generic target and `applies_to` identical.

### Guarded change without reevaluation

Detect: a `modify fn` or `remove fn` entry, or a `modify component` or `remove component` entry that rewrites or drops a function, touches a target protected by `guards on_change require ReEvaluation<Self>`. A component entry firing the guard is not in the pinned release yet; with the pinned release, run `shp explain` on each function the entry rewrites and treat the guards it lists as fired.

Why wrong: guarded targets require explicit review evidence before change.

Smallest fix: preserve the protected shape. If the change keeps the guarded decision, add a `reevaluation` written for this change whose summary says how. If it drops the decision, stop and ask the context's owner; do not edit or remove the memory or rationale.

### Forbidden transform applied without reevaluation

Detect: a `change` declares `modify fn X.y transform <Label>` while a memory/rationale on that target has `guards forbid transform <Label>`, and no reevaluation satisfies it.

Why wrong: a named transform was explicitly gated for review.

Smallest fix: do not apply that transform. If the change keeps the guarded decision, add a `reevaluation` written for this change whose summary says how. If it drops the decision, stop and ask the context's owner. Do not remove the `forbid transform` guard.

### Sensitive memory reevaluated without an approver

Detect: a `policy` with `require approver` exists, a memory is `sensitive`, and its reevaluation names only a `reviewer` (`missing approver required by policy`).

Why wrong: sensitive design memory under an approver policy needs a second, approving identity.

Smallest fix: ask the approving identity to review the change, and name them as `approver` only after they approve; if roles are declared, use a declared `role`. Never name an approver who did not review the change, and do not remove `sensitive` or the policy.

### Unknown reviewer or approver role

Detect: at least one `role` is declared and a reevaluation's `reviewer`/`approver` is not one of them.

Why wrong: declaring roles turns on identity validation; an undeclared name is likely a typo.

Smallest fix: declare the `role`, or correct the reviewer/approver to an existing one.

### Stale design memory

Detect: under `--strict-freshness`, a `rationale`/`memory` `review_by` date is before today (`stale design memory`).

Why wrong: the design claim is past its own review deadline.

Smallest fix: re-review and update `review_by`, or replace the entry with a `reevaluation`. Do not bump the date without a real review.

### Invalid or redundant user obligation

Detect: a `require_context C<T>` whose `<T>` names no declared type parameter or uses an unrecognised bound (`invalid require_context`); or a user trait re-declaring a built-in name expecting to add to, rather than replace, the built-in obligation.

Why wrong: the bound selects the target kind, and a same-named trait shadows (replaces) the built-in.

Smallest fix: bind `T` to `Fn`/`Component`/`Resource`; if shadowing a built-in, re-state every obligation the trait should still carry.

### Memory used as a waiver

Detect: a memory/rationale is added next to a final-forbidden effect.

Why wrong: final forbids win over grants and design memory.

Smallest fix: change the code so it no longer performs the forbidden effect, for example hide old revisions instead of deleting them, then update the effect to match. If the forbid itself should change, stop and ask its owner; do not edit the trait or rule, and do not suppress the diagnostic.

### Plain forbid used as a protection

Detect: a trait or rule writes `forbid Export<T>` without `final`.

Why wrong: only `forbid final` rejects an effect. The pinned release accepts a plain forbid and enforces nothing; later releases reject it as `invalid trait` or `invalid rule` (not in the pinned release yet).

Smallest fix: write `forbid final`. If that surfaces real forbidden effects, change the code or ask the decision's owner. Remove the forbid only when the owner agrees.

### Resource trait on a component or function

Detect: a component or function that bears a trait which has a final forbid, takes a `Resource`-bound type parameter, or is tested by a rule with a final forbid (`when T has`), such as `component RevisionLog : AppendOnly` or `fn purgeOldRevisions : NeverHardDeletes`, where `NeverHardDeletes<T: Resource>` forbids `HardDelete<T>`.

Why wrong: a final forbid applies to the resource that has the trait, so on a component or function it constrains nothing. Later releases report `invalid trait application` (not in the pinned release yet).

Smallest fix: move the trait to the resource: `resource Revision : AppendOnly`.

### Function declared outside its implementation

Detect: `fn DraftStore.buildFeedDrafts` cites `source ts("src/feed/feed.ts")`, a file that none of DraftStore's implementation `paths` hold.

Why wrong: code in the feed would borrow DraftStore's grants. Later releases report `function outside its implementation` (not in the pinned release yet).

Smallest fix: declare the function under the component whose implementation holds the file, or correct the `source` path. Never widen DraftStore's `paths` over the feed's files. If the moved function needs a grant its new component lacks, ask the owner.

### Prelude trait name reused

Detect: a project declares `trait AppendOnly`, or another prelude trait name, that leaves out one of the prelude trait's final forbids.

Why wrong: in the pinned release the project trait replaces the prelude one, so the forbid it leaves out stops applying. Later releases report `weakened prelude trait` and keep the prelude forbids (not in the pinned release yet).

Smallest fix: give the trait its own name, or restate every final forbid of the prelude trait.

### Duplicate function or change entry

Detect: a component declares the same `fn` twice; a `change` uses `add fn` for a function that already exists; or two change entries name one target, counting a `modify component` or `remove component` entry for each of the component's functions.

Why wrong: only one declaration applies. In the pinned release, `add fn` replaces a guarded function without firing its guard, and the last entry applied wins. Later releases report `duplicate fn`, `invalid change`, and `conflicting change` (not in the pinned release yet).

Smallest fix: declare each function once; use `modify fn` for an existing function; merge the entries into one per target.

### Decision in a generated file

Detect: a `rule`, `memory`, `rationale`, `reevaluation`, `change`, or `attest` in a file under `shape/generated/ast/`.

Why wrong: every file there counts as generated whatever its `module` line (not in the pinned release yet; there, only when its module is also `shape.generated.ast` or a child), and reviewers and the CI review jobs skip that directory, so a decision there changes the verdict unread. Later releases report `invalid generated declaration` and leave it out (not in the pinned release yet).

Smallest fix: move the declaration to an authored file outside `shape/generated/ast/`.

### Analyzer output copied blindly

Detect: source hints are added without reading the source or evidence span.

Why wrong: `shp analyze` is advisory.

Smallest fix: inspect source, then add reviewed effects with evidence.

### Generated AST treated as architecture truth

Detect: generated anchors, candidate effects, or `generated_from` relations are
copied into authored invariants without inspecting implementation source.

Why wrong: generated Shape records syntax evidence and deliberately preserves
unknowns; it does not decide architecture.

Smallest fix: use the anchor to locate source, review the behavior, then promote
only the supported claim into authored Shape.

### Numbered source or evidence reference

Detect: `source` or `evidence` includes a line number or range.

Why wrong: line movement churns fingerprints and review evidence without a
semantic change.

Smallest fix: use `file#symbol`, or file-only when no durable symbol exists.

### Import treated as domain-pack activation

Detect: an agent assumes a pack-level rule is inactive because no project module
imports the pack.

Why wrong: default discovery loads every `.shape` file below the Shape root;
imports affect name resolution, not activation.

Smallest fix: evaluate the full discovered model and reserve pack-level rules
for install-time policy.

### Draft flag used as acceptance

Detect: work is handed off after only
`shp check --allow-unknown-effects`.

Why wrong: the flag is an authoring aid that makes explicit unknown-effect
diagnostics non-fatal; accepted models still require strict validation.

Smallest fix: resolve or deliberately model the uncertainty according to project
policy, then run strict `shp check`.

### Parser success treated as semantic success

Detect: an agent stops after syntax parses.

Why wrong: Shape has semantic checks after parsing.

Smallest fix: run `shp fmt --check` and `shp check`; use `coverage` when changed files are available.
