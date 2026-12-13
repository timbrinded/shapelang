---
title: Diagnostics
description: Look up a Shape error or warning by its first line. Find the claim that failed, the evidence behind it and the next step.
---

Search this page for the first line of a message. Each entry also gives the
diagnostic kind used by the checker API. Start with the error that explains
the others. For instance, an ambiguous name can make a later rule appear
to reference a missing resource.

## Reading a diagnostic

Suppose a writer can restore any previous draft. The revision log grants
itself permission to delete old revisions. Running `shp check history.shape`
on this model fails.

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  grants HardDelete<Revision>

  fn purgeOldRevisions
    source ts("src/history/purge.ts#purgeOldRevisions")
    effects complete {
      HardDelete<Revision>
        evidence ts("src/history/purge.ts#purgeOldRevisions")
    }
}

rationale RevisionsAreKept : HistoryRationale<resource Revision> {
  why RestoreAnyDraft
  summary "Writers can restore any earlier draft, so no revision is ever deleted."
  who {
    owner EditorTeam
  }
}
```

```text
error: forbidden effect

RevisionLog.purgeOldRevisions emits HardDelete<Revision>.
Revision has trait AppendOnly.
AppendOnly forbids final HardDelete<Revision>.
evidence: ts("src/history/purge.ts#purgeOldRevisions")
Decision (rationale RevisionsAreKept, why RestoreAnyDraft, owner EditorTeam): "Writers can restore any earlier draft, so no revision is ever deleted."

caused by:
  - history.shape: effect RevisionLog.purgeOldRevisions emits HardDelete<Revision>
  - history.shape: resource Revision : AppendOnly
  - standard prelude: trait AppendOnly forbids final HardDelete<T>
```

1. **Read the claim.** `HardDelete` conflicts with `AppendOnly`. Adding a
   grant cannot override a final forbid. The purge needs to change.
2. **Check the evidence.** Here `evidence:` repeats a citation from the
   model. For a forbidden effect found in source, it shows the matched
   code. Graph errors show the steps of a path and a `witness:` line.
3. **Read the decision.** Where the model records a reason, `Decision`
   gives the relevant summary and any owner. Here the editor team would
   need to decide whether writers can lose their revision history.
4. **Follow `caused by:`.** It lists the declarations behind the result.
   `standard prelude` means Shape supplies the declaration. A `Required:`
   block, when present, explains what would meet the obligation.

A single closing line names errors that protect recorded decisions.
Preserve the decision in code or consult its owner. Other errors in the
same run may still call for a grant, evidence or a model update.

`shp check` prints semantic errors to stderr and exits `1`. Warnings alone
go to stdout and exit `0`. A read or parse failure stops semantic checking
and exits `2`. Semantic messages sort by kind and text, parse errors by
input order. See [exit codes](/shapelang/reference/cli/#exit-codes).

Plain `shp check` checks declarations. Use [`--since`](/shapelang/reference/cli/#check-a-whole-change)
to include changed files, source observations and the base model.
`shp coverage` and the editor run checks with the inputs available to
them. `shp obligations` lists outstanding design work without failing.
[Analyzer warnings](/shapelang/guides/analyzer/#warnings) and
[critic comments](/shapelang/guides/authoring/) are advisory.

## Parse and names

### `error: parse error`

`parse` · Open `FILE:LINE:COLUMN`. If Shape reached the end of the file,
look for an unclosed block just before it. A second `effects` block can
also produce “expecting `}`”. Combine the entries in one block. For a
read error with no line number, check the path and permissions first.

`shp fmt` reports the parser's message with exit `1`. The editor marks the
position. See [language syntax](/shapelang/reference/language-syntax/).

### `error: unknown <kind>`

`unknown_name` · Shape could not find a declaration of the expected kind.
Check the spelling, the loaded files and the module's imports. Qualify
the name, for example `history::Revision`, if necessary.

| Kind in the message | Look at |
| --- | --- |
| `resource` | `owns`, an effect target, a concrete forbid target, a provider rule or a candidate pin |
| `component` | `conforms_to`, a provider exception, a change to a function or a candidate's `fn` |
| `trait` | A trait list or `when … has` |
| `relation_endpoint` | A relation or path endpoint, which can be a component or a resource |

For `component RevisionLog.missing`, check the function as well as its
component. Some references, including targets in `grants` and terms in
`requires`, can pass without a declaration. Check these directly.

### `error: ambiguous <kind>`

`ambiguous_name` · More than one import supplies the same name and no
local declaration wins. Read `matches:` and write the intended qualified
name, such as `conforms_to history::Store`. The same ambiguity can affect
a context target, a change or a `satisfies` reference. Resolve this before
chasing an accompanying `unknown` error.

### `error: duplicate <kind>`

`duplicate_declaration` · Two declarations of one kind share a name in a
module, or a component declares a function twice. The checker keeps the
first. Merge the declarations or rename one. To revise a function in a
change block, use `modify fn`.

This check covers resources, traits, components, functions, relations,
candidate effects, bindings, rationales, memories and reevaluations.
Check for repeated implementation, rule and attestation names separately.

### `error: invalid implementation`

`invalid_implementation` · The only supported change requirement is
`on_change require shape_update`. Correct the spelling. Omit the clause
only when the mapping should carry no coverage obligation.

### `error: invalid change`

`invalid_change` · Shape left the target untouched. Read the rejected
entry and check the original declaration.

- Use `modify fn` when the function exists. This lets its guards run.
- Use `add` for a new declaration. A `modify` or `remove` needs an existing target.
- A change cannot modify or remove a prelude trait. Review the resource
  with its owner if the policy itself needs to change.

### `error: conflicting change`

`conflicting_change` · Multiple entries target the same declaration, even
across files. A component edit also covers all its functions. Shape applies
none of the conflicting entries, so reordering files will not help.

Keep one entry per target. For example, replace a removal and addition
with one `modify fn`. Fold an older change into the declaration if
appropriate. Attestations never conflict.

## Effects and grants

### `error: forbidden effect`

`final_forbidden_effect` · A resource trait or matching rule rejects an
effect in a function summary. The [revision example](#reading-a-diagnostic)
shows why a grant cannot override it. Shape checks targeted effects before
grants, so the same entry will have no `missing grant` error.

Change the operation, then update its summary. A second name for the same
storage leaves the data at risk. If the policy has changed, review the
[decision edit](#error-decision-edit) with its owner. No attestation,
reevaluation or import can waive a final forbid.

### `error: weakened prelude trait`

`weakened_prelude_trait` · A local `AppendOnly` leaves out a built-in
protection. Remove or rename the local trait. To extend it under the same
name, keep `forbid final HardDelete<T>`, `forbid final Truncate<T>` and
`forbid final DropStorage<T>` on a type parameter. Shape still enforces
the missing protections, so you may also see a forbidden effect.

### `error: invalid trait`

`invalid_trait` · A plain effect `forbid` rejects nothing. Write
`forbid final Export<T>` to enforce it. Consult the owner before dropping
the recorded restriction. A plain effect forbid in a rule produces
[invalid rule](#error-invalid-rule).

### `error: invalid trait application`

`invalid_trait_application` · A component or function carries a resource
trait. Put the protection on the data, for example
`resource Revision : AppendOnly`. A trait belongs on a resource when it
has a final forbid, takes a `Resource` parameter or supplies a condition
for a rule with a final forbid. Split out any context obligations that
belong on a component or function.

### `error: function outside its implementation`

`function_outside_implementation` · A function cites a file outside every
path mapped to its component. Check the source path, then the components
listed as holding the file. Put the function under its real owner and
review the permissions there. Widen a mapping only if the file belongs
to that component.

This check needs an authored function with `source` and a component with
an implementation that names paths. Overlapping another component's files
can also trigger [rule loosening](#error-rule-loosening).

### `error: missing grant`

`missing_grant` · No grant matches both the operation and its resource.
`owns` alone gives no permission. If the component may append revisions,
add `grants Append<Revision>`. Otherwise change or move the operation.
See [ownership and grants](/shapelang/concepts/effect-model/#components-ownership-and-grants).

### `error: unknown effects`

`unknown_effects` · Review the function and replace `effects unknown` with
`effects complete { … }`. An empty block claims no effects.

`shp check --allow-unknown-effects` makes this a warning while drafting.
Run the strict check before shipping. Generated files under
`shape/generated/ast/` may keep unknown effects regardless of module name.

### `error: unsafe effects missing policy metadata`

`unsafe_effects` · Read `Missing:`. An unsafe function needs a `reason`,
an `expires` string and a required capability such as `requires Admin`.
Supply the missing members [after the effects](/shapelang/reference/language-syntax/#fn).
Shape checks their presence. Review the reason and expiry yourself.

## Relations and rules

### `error: invalid relation`

`invalid_relation` · First check `kind` and `connects`. Give each once.
Use distinct endpoints. Shape needs an ordered pair for `calls`,
`callbacks` and `provides`, and an ordered chain for `coordinated_call`.
A relation without valid connections may be absent from the graph.

- A `provides` pair runs from a component to a resource.
- A name that identifies both a component and a resource is ambiguous.
- Give at most one `roles` block and one summary. Each role must name
  one of the connected endpoints and appear only once per endpoint.
- A fingerprint expectation needs an unambiguous resource endpoint.

Fix the named member before relying on a graph result. See
[relation validity](/shapelang/concepts/relations/#validity).

### `error: invalid rule`

`invalid_rule` · Check which clause cannot run.

| Clause | Requirement |
| --- | --- |
| Effect | Write `forbid final`. Bind one subject in `when`. Several conditions on that same subject must all hold. |
| Condition | Use a trait with no type parameters or one parameter bound to `Resource`. |
| Path | Choose two distinct, unambiguous endpoints. Use `forbid hypercycle` to detect a return to the starting point. |
| Path or cycle | List only kinds with directed steps. These are `calls`, `callbacks`, `provides` and `coordinated_call`. |

Other clauses can still report errors. [Traversal](/shapelang/concepts/relations/#kinds-and-traversal)
explains which way each kind runs.

### `error: forbidden path`

`forbidden_path` · Follow the `witness:` from the first endpoint to the
last. Each line identifies a step. A path over `provides` can include a
function's declared effect on a resource. With source checks enabled a
step can point to a call or a route in a changed file.

For example, `Feed -> DraftStore -> Draft` can mean that the feed calls
a store that reads private drafts. Check those two operations. Redirect
the feed to a public reader and update the model. Narrowing the list of
kinds would change the decision.

Shape reports one shortest witness per clause. Run the check again
after fixing it to see whether another path remains.

### `error: forbidden hypercycle`

`forbidden_hypercycle` · The witness returns to its first vertex. Trace
each step, including any callback. Break the dependency in code and
update its relation. Check again for other cycles. Omitting `over` lets
the rule consider every traversable kind.

### `error: forbidden provides`

`forbidden_provides` · A component supplies a resource reserved for another
component. Without an `except` clause the rule bans every provider.
Each offending relation gets a diagnostic.

Check who actually registers the endpoint. With
[`--check-source-relations`](/shapelang/guides/analyzer/#source-relations)
a registration of a subroute can count even when its path parameter has
a different name. Move the registration and the relation to the permitted
component, or remove the forbidden service.

## Fingerprints and AST candidates

### `error: duplicate fingerprint`

`duplicate_fingerprint` · A resource has two fingerprints from one
provider. Shape uses the first. Keep one per provider. Regenerate the
file if a tool owns it.

### `error: stale fingerprint expectation`

`fingerprint_mismatch` · A relation's `expects` value differs from the
resource fingerprint. `actual: missing` means the provider has no value
on that resource.

Regenerate the [drafts](/shapelang/guides/ast-drafts/), read the code at
the anchor and check whether the claim still holds. Only then update
the expectation or revise the claim. An expectation on the wrong kind
of endpoint produces [invalid relation](#error-invalid-relation).

### `error: stale candidate effect pin`

`candidate_pin_fingerprint_mismatch` · An effect candidate's `pin` and its
resource disagree, or that resource has lost its fingerprint. Regenerate
the candidate and anchor from the same source revision. A missing
resource itself gives `unknown resource`.

### `error: invalid candidate effect`

`invalid_candidate_effect` · An `effect candidate` needs exactly one
`fn`, `effect`, `source`, `confidence` and `pin`. Correct each missing or
duplicate field in the input to the generator and regenerate.

### `error: invalid generated declaration`

`invalid_generated_declaration` · Shape rejected a declaration under
`shape/generated/ast/`. The path determines what is generated, even if
the module name changes. Put decisions and changes in an authored
`.shape` file where reviewers will see them.

Drafts may contain resources, components, relations, effect candidates,
implementations without `on_change` and empty traits with names outside
the prelude. Regenerate misplaced or edited drafts with `shp ast source`.

## Change sets

Run `shp check --since origin/main` at the repository root, substituting
your target branch. If you [supply a path list](/shapelang/guides/ci/#use-a-supplied-path-list),
include the changed Shape files and the matching base. The checks below
need those inputs or the individual flags indicated.

### `error: governed source changed without current Shape update`

`missing_shape_update` · The changed file matches an implementation with
`on_change require shape_update`. Read `Matched path:`. Decide whether
the code changed the contract.

- **It changed.** Update the affected function or effect in an authored
  file included in the change. Its `source` or `evidence` must name the
  exact source path. Anchors and line ranges do not affect the match.
- **It stayed the same.** Write a narrow `attest no_shape_change` for
  that file. Explain why this edit preserves the contract.

Generated drafts cannot satisfy coverage. With a base, an attestation's
kind, path and reason must form a new combination. Without a base, the
attestation must appear in a changed file. A blank reason never counts.
See [what counts as covered](/shapelang/guides/keep-model-current/#what-counts-as-covered-and-current).

### `error: bound docs change missing`

`missing_bound_docs_change` · The path matches a binding's `when_changed`,
but no changed file matches its `require_changed` paths. Update one of
the required files. If the binding allows an attestation, use an allowed
kind and give a current reason for the **triggering** file. Each
triggering path needs coverage.

### `warning: stale attestation`

`stale_attestation` · The same kind, source path and reason already
existed at the base. That review covers a previous change. Use
[`shp attest prune`](/shapelang/reference/cli/#shp-attest-prune) against
the same base to remove stale attestations. Review files that changed
again before writing any new reason.

### `error: missing cited path`

`missing_cited_path` · `--check-cited-paths` could not find a file cited
by `source`, `evidence`, `observed` or `enforced_by`. Read the list of
declarations under `caused by:`. Update each reference after a move.
Replace evidence that no longer exists. Attestations can cite deletions,
so this check skips their paths.

### `error: unmatched path glob`

`unmatched_path_glob` · `--check-cited-paths` found an implementation or
binding pattern that matches no file. Check spelling and directory moves
in `paths`, `when_changed` and `require_changed`. Each pattern needs a
match, even if another pattern in the same binding works. Add a new
pattern with its first file.

### `error: rule loosening`

`rule_loosening` · `--check-loosening` found a change that hides an error.
Read the quoted error first. Shape checks what would happen if it put
the original protection back. For example, removing `AppendOnly` may
let a new purge pass. Adding an implementation can also let a function
borrow another component's permissions.

For a new or changed custom relation, Shape may show `Read as calls` or
`Read as provides`. It tries the original kind where available, or a
directed reading suggested by the endpoints. A link to a page may be
harmless. A call to its private reader may break a rule. Inspect the
actual dependency before deciding.

Restore the protection and correct the behaviour. If the decision needs
to change, ask its owner and [record the reason](/shapelang/guides/ci/#approve-a-rule-loosening).
The quoted decision comes from the base. If that model cannot be read,
the comparison fails. Fix the base input before trusting the result.

### `error: decision edit`

`decision_edit` · A protection changed, even if nothing currently violates
it. Compare `base:` and `head:`. Look for a narrower rule, lost forbid,
removed guard, missing enforcing test or rewritten decision summary.
A new resource sharing protected storage also warrants review.

Follow `caused by:` to any change entry that made the edit. Restore the
decision or confirm the change with the owner named in the original
context. See [which edits count](/shapelang/reference/cli/#rule-loosening-and-decision-edits).

### `error: forbidden effect in source`

`forbidden_effect_in_source` · `--check-source-effects` found a delete,
truncate or table drop that conflicts with a final forbid. Open the
cited line and verify the target. Shape tries storage first and then
resource names. For example, `db.deleteFrom(table)` can match a table
named by an earlier local string constant.

Change the operation. A revision log could append a tombstone to hide
an entry while preserving history. An attestation and a missing function
summary both leave the check active. If a function citing the file
already declares the same forbidden effect, the ordinary model error
covers it. See the [source patterns and exclusions](/shapelang/guides/analyzer/#gate).

### `warning: no implementation governs source paths`

`ungoverned_changed_files` · Files other than `.shape` changed and no
implementation requires `shape_update`. A passing result says nothing
about coverage here. [Map the production files](/shapelang/guides/keep-model-current/#governed-paths)
and add `on_change require shape_update`. Check the paths yourself too.
One governed area can silence this warning while other areas remain
outside coverage.

## Design memory

### `error: missing required context`

`missing_required_context` · Match three things to the obligation in
`Required:` — the context type, the accepted kind and the exact target.
For instance, `PreserveInline` needs an `InlineRationale` written as a
`rationale`. `RefactorSensitive` needs a `RefactorConstraint` written as a
`memory`. See the [built-in traits](/shapelang/concepts/design-memory/#built-in-shape-traits).

### `error: missing required description`

`missing_required_description` · A function carries `RequiresDescription`
or an empty `description required`. Describe what the function does in
a nonblank string. The trait also needs a `DescriptionRationale` that
explains why the description matters.

### `error: invalid context target`

`invalid_context_target` · A rationale or memory points to a missing
function, component, resource, implementation, rule or relation. Check
the target in the type and in `applies_to`. A change may have removed it.
Correct the reference or decide with the owner where the context now belongs.

### `error: context target mismatch`

`context_target_mismatch` · The type and `applies_to` name different
targets. Make them identical or omit the optional `applies_to`.
The context fulfils no obligation until the targets agree.

### `error: invalid require_context`

`invalid_require_context` · The trait must declare the parameter used in
`require_context`. Give it a `Fn`, `Component` or `Resource` bound.
`Function` and an omitted bound both mean `Fn`. Shape drops the invalid
obligation, so correct this before checking for missing context.

### `error: guarded shape changed`

`guarded_shape_changed` · A `change` entry modifies or removes a guarded
target. Read `Decision` and the next line. It identifies an edit, a lost
trait or description, or a forbidden named transform. An edit to a whole
component can also change one of its protected functions.

Keep the protected property where possible. Otherwise review the edit
against the decision. If it still holds, write a [reevaluation](/shapelang/concepts/design-memory/#valid-reevaluations)
explaining how. If it no longer holds, consult the owner. A coverage
attestation cannot satisfy a guard.

With a base, a new change entry needs a review with a summary absent
from the base. An unchanged entry can use its previous valid review.
Comments and formatting alone leave the entry unchanged. Editing a
declaration in place creates no change event.

### `error: guarded source changed`

`guarded_source_changed` · A guarded function's file or an
[enforcing test](/shapelang/concepts/design-memory/#tests-that-enforce-a-decision)
changed. The check works at file level. A `base` citation means the
earlier model supplied the path. Removing a citation in the same change
cannot erase the obligation.

Read the diff, including any changed assertions. Restore lost behaviour
or explain, with evidence, how this change preserves the decision.
Use a new summary. Updating a previous review date is insufficient.
Without a base the review must appear in a changed Shape file.

### `error: guarded function has no source`

`guarded_function_without_source` · A guard needs to see code changes.
Give the function a `source` such as `ts("src/editor.ts#merge")`. A
`modify fn` replaces the whole function, so repeat the source there.

A guard narrowed entirely to detectable traits or `description` can
operate on the model alone. See [what `protects` can detect](/shapelang/concepts/design-memory/#narrowing-a-guard-with-protects).

### `error: invalid reevaluation`

`invalid_reevaluation` · Fix each reported field. A review needs a
`satisfies` reference to an existing rationale or memory, an outcome,
a nonblank summary, evidence, a reviewer and `decided_on`. A policy
can require an approver for sensitive memory. If the model declares
roles, use declared roles for reviewers and approvers.

An incomplete review satisfies no guard. A complete review still needs
a reader to check its claims against the evidence.

### `error: invalid review_by`

`invalid_review_by` · Write a real calendar date in `YYYY-MM-DD` form.
Both `2026-8-18` and `2026-02-30` fail. Every run validates the date,
including runs without a freshness flag.

### `error: stale design memory`

`stale_memory` · The `review_by` date falls before the
[reference date](/shapelang/reference/cli/#freshness) set with `--as-of`
or `--strict-freshness`. Review the decision and set the next review
date, or remove the date if periodic review has ended. A reevaluation
alone leaves the old date in force.
