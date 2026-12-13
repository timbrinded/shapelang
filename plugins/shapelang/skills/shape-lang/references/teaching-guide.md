# Teaching Guide

Use this when explaining Shape to another agent or human. Teach by running or showing CLI-backed outcomes, not by describing syntax in isolation.

## Concept Ladder

1. Shape files are typed architecture claims.
2. The checker validates model coherence, not full source correctness.
3. Resources carry traits and invariants.
4. Components own resources and grant effects. Structural links between components and resources live in top-level `relation` declarations.
5. Functions summarize effects with source/evidence.
6. Global model updates keep Shape claims aligned with source changes.
7. Coverage rules require current model updates or attestations for governed source changes.
8. Rules express project constraints such as final forbids and hypercycle bans over the directed hypergraph of relations.
   A recorded decision (a rule, trait, memory, or rationale) outranks the code:
   an error it raises is fixed in the code or taken to its owner, never by
   editing the decision. The error quotes the decision and its owner on a
   `Decision` line (not in the pinned release yet).
9. Memory Guards add typed design memory for non-obvious or refactor-sensitive shapes — on functions, components, and resources.
   A guard fires on a `change` entry that modifies or removes its target, on
   an edit to the guarded function's `source` file, and on an edit to a test
   the memory or rationale lists in `enforced_by` (not in the pinned release
   yet). Each
   needs a reevaluation written for the change; editing the guarded
   declaration in place fires nothing.
10. Guards can be precise (`protects shape`/`description`, `guards forbid transform`) and can carry review policy: `sensitive` memories under an approver `policy` need an `approver`, declared `role`s validate identities, and `review_by` enables opt-in freshness via `--strict-freshness`.
11. Projects can define their own obligations with `require_context`; a same-named trait shadows the built-in.
12. `forbid path A -> B over calls or provides` constrains multi-hop declared
    architecture paths, not just direct edges. Over `provides`, a function
    whose `effects complete` lists an effect on `B` also completes a path, so a
    `Recommender` function that declares `Read<PrivateDraft>` is a step from
    `Recommender` to `PrivateDraft` (not in the pinned release yet).
13. Vendored domain packs are ordinary discovered Shape modules. Vendoring
    installs policy; imports provide names.
14. Generated AST and analyzer results help navigate source but remain advisory.
    The one exception is `shp check --check-source-effects` (not in the
    pinned release yet), which fails a change whose source deletes,
    truncates, or drops a resource that a final forbid protects.
15. Provider-neutral author/critic prompts and the LSP improve authoring; strict
    checker validation remains the acceptance boundary.

## CLI-Backed Teaching Path

Start with a passing model:

```bash
shp check fixtures/pass/append_only_append/audit.shape
```

Introduce a final-forbid failure:

```bash
shp check fixtures/fail/append_only_hard_delete/audit.shape
```

Inspect the resource or function:

```bash
shp explain AuditEvent fixtures/fail/append_only_hard_delete/audit.shape
```

Show changed-source coverage:

```bash
shp coverage --changed-files fixtures/changed/audit_purge.txt fixtures/fail/missing_shape_update/audit.shape
```

Show source hints as advisory:

```bash
shp analyze --shape-files shape/system/audit.shape fixtures/source/audit_purge.ts
```

Show explicit graph modes and a forbidden path:

```bash
shp graph stats fixtures/fail/forbidden_path/deps.shape
shp graph all --kind calls fixtures/fail/forbidden_path/deps.shape
shp graph show RequestHandler fixtures/fail/forbidden_path/deps.shape
shp check fixtures/fail/forbidden_path/deps.shape
```

Show draft validation without weakening other diagnostics:

```bash
shp check --allow-unknown-effects draft.shape
shp check draft.shape
```

Show Memory Guard review:

```bash
shp memory fixtures/pass/memory_guard_modify_with_reevaluation/audit.shape
shp obligations fixtures/fail/memory_guard_modify_without_reevaluation/audit.shape
```

Show a guard error that quotes its decision, then the decisions recorded on
the file a change would edit:

```bash
shp check fixtures/skills/lang/decision-authority/shape/editor.shape
cd fixtures/skills/lang/decision-authority
shp decisions src/editor/merge.ts
cd -
```

The `Decision` line and `shp decisions` are not in the pinned release yet; run
`decisions` once `shp --help` lists it. It reads `shape/` from the working
directory, hence the `cd`.

Show opt-in freshness (stale design memory surfaces only with the flag):

```bash
shp obligations --strict-freshness fixtures/pass/memory_guard_review_freshness/bridge.shape
```

End with validation:

```bash
shp fmt --check
shp check
```

## Teaching Prompts

- Ask: what architectural claim does this line make?
- Ask: is this known complete, explicitly unknown, or unsupported?
- Ask: which command would reveal this failure?
- Ask: does this diagnostic come from a recorded decision (keep it: change the code, add a reevaluation that says how the change keeps it, or ask its owner), or from a description that no longer matches the code (update the description)?

## Counter-Teaching

Do not teach: Shape proves source correctness.

Teach instead: Shape validates reviewed architecture claims.

Do not teach: analyzer hints are facts.

Teach instead: analyzer hints help find omissions that humans must review.

Do not teach: edit the rule or memory until the check passes.

Teach instead: a recorded decision outranks the code; change the code or ask
the decision's owner.

Do not teach: `forbid Export<T>` protects drafts.

Teach instead: only `forbid final` rejects an effect. The pinned release
accepts a plain `forbid` and enforces nothing; later releases reject it (not in
the pinned release yet).

Do not teach: Memory Guards are exceptions.

Teach instead: Memory Guards add obligations and cannot waive final forbids.

Do not teach: `effects complete` is aspirational.

Teach instead: `effects complete` claims every material effect is represented.

Do not teach: importing a domain pack turns its rules on.

Teach instead: discovery installs the pack; imports make its declarations easy
to reference.

Do not teach: generated AST is the lower architecture layer to trust.

Teach instead: generated AST is a deterministic navigation layer whose
candidates require source review before promotion.

## Useful Analogies

- A `.shape` file is a reviewable contract for architecture.
- A model update is a direct edit to the global architecture contract.
- A rationale explains an intentional shape.
- A memory preserves a refactor constraint.
- A reevaluation is a typed review record for changing guarded shape.
- A `sensitive` memory plus an approver `policy` is a two-person review rule.
- `review_by` is a self-imposed review deadline the team opts into checking.
