# Make Shape Protocol

Use this when authoring or reviewing global `.shape` model updates. For command details, read `cli-workflows.md`.

## Workflow

1. Read the current model first: `shape/**/*.shape` and nearby fixtures.
2. Identify the claim type: resource invariant, component ownership, grant, structural relation, path or hypercycle rule, function effect, implementation coverage, domain-pack policy, attestation, rationale, memory, or reevaluation.
3. Update the owning global model file directly; do not create a separate staging area for model drafts.
4. Include `source` for changed functions and `evidence` for material effects. Prefer stable `#symbol` references and use file-only references when no stable symbol exists; do not add line ranges.
5. Format edited Shape files, then validate with `shp fmt --check` and
   `shp check --changed-files changed.txt` when changed files are available.
   When the base the list was diffed against is known, finish with the
   pull-request gate:

   ```bash
   shp check --changed-files changed.txt --base-ref <base> --check-cited-paths --check-loosening
   ```

   Add `--check-source-effects` once `shp check --help` lists it (not in the
   pinned release yet). A `rule loosening`, `decision edit`, or
   `forbidden effect in source` error is fixed in the code or taken to the
   decision's owner, never by editing the model. Use
   `shp coverage --changed-files changed.txt` only to isolate coverage
   diagnostics; it does not enforce bindings.
6. If generated AST points to a possible claim, inspect the named source before
   authoring it. Generated context is navigation evidence, not contract.

## Authoring Patterns

Good: a reviewable global model update with explicit uncertainty.

```shape
module audit

component AuditStore {
  fn reviewPurgeShape1
    source ts("src/audit/purge.ts")
    effects unknown
}
```

Counterexample: hiding uncertainty with an empty complete block.

```shape
component AuditStore {
  fn reviewPurgeShape1
    source ts("src/audit/purge.ts")
    effects complete {
    }
}
```

Smallest fix: use `effects unknown`, or add every material effect with evidence.

Good: a destructive effect is explicit and source-backed.

```shape
component AuditStore {
  fn purgeOldEvents
    source ts("src/audit/purge.ts#purgeOldEvents")
    effects complete {
      HardDelete<AuditEvent>
        evidence ts("src/audit/purge.ts#purgeOldEvents")
    }
}
```

Counterexample: broadening grants to silence a missing-grant diagnostic without architectural permission.

```shape
component AuditStore {
  owns AuditEvent
  grants HardDelete<AuditEvent>
}
```

Smallest fix: only add the grant if the component is genuinely allowed to perform that effect. A final forbid still fails even with the grant.

Good: prevent any declared route from the public feed to private drafts, and
record why, so each error the rule raises can name the reason and its owner:

```shape
rule no_feed_to_drafts {
  forbid path Feed -> PrivateDraft over calls or provides
}

rationale DraftsStayPrivate : DesignRationale<rule no_feed_to_drafts> {
  applies_to rule no_feed_to_drafts
  why DraftsArePrivate
  summary "Unpublished drafts belong to their writer, so the public feed must never reach them."
  who {
    owner EditorTeam
  }
}
```

A route is a chain of `calls` and `provides` relations or, not in the pinned
release yet, a function whose `effects complete` lists an effect on
`PrivateDraft`. The pinned release accepts the rationale and lists it under
`shp memory`; the `Decision` line that quotes it in each error is not in the
pinned release yet.

Counterexample: describing the same constraint only in a summary. Prose does
not constrain graph traversal.

## Domain Packs

Vendored `.shape` files under the discovered Shape root are part of the checked
model even when no project module imports them. Treat an exact vendored revision
as installed policy. Imports make references available without qualification;
they are not activation switches.

- Prefer pack traits for policy a project opts into.
- Use pack-level rules only for policy that should apply immediately on install.
- Review an upgrade like a dependency and contract change: removed final
  forbids, path rules, renamed modules, weakened traits, and new effects matter.
- Never fetch a floating pack during CI or shadow an imported declaration.

## Coverage and Attestation

Good: a governed file with no architecture-relevant change uses a narrow attestation.

```shape
attest no_shape_change {
  source ts("src/audit/reporting.ts")
  reason "Reporting-only copy change; no resource effect changed."
}
```

Counterexample: using an attestation to avoid modeling a real effect.

```shape
attest no_shape_change {
  source ts("src/audit/purge.ts")
  reason "Approved by reviewer."
}
```

Smallest fix: update the global Shape model for the effect, or make the attestation specific enough to explain why no Shape claim changed.

An attestation is evidence for one change. When the CLI checks against a base (`check --base-ref`), an attestation left over from an earlier change no longer counts and is reported as stale. Write a new one for the current change, and delete stale ones with `attest prune --base-ref <base>`.

## Review Checklist

- Does every governed changed file have a global model update or narrow attestation written for this change?
- Are effects honest, including uncertainty?
- Are grants present only where the component is actually allowed to emit the effect?
- Do final forbidden effects still fail?
- Is every protection a `forbid final`, on the resource it protects, with a `storage` value naming that resource's table?
- Does each rule and protected resource carry a `rationale` or `memory` that names an owner?
- Is each function declared once, under the component whose implementation `paths` hold its `source`?
- Does each `change` entry use `modify fn` for an existing function, and is each target named once across all change blocks, counting a component entry for each of its functions?
- Are decisions and `change` blocks only in authored files, outside `shape/generated/ast/`?
- Does a project trait avoid the name of a prelude trait such as `AppendOnly`?
- Are structural-dependency changes represented as a top-level `relation` with the right `kind` (`calls`, `callbacks`, `provides`, `coordinated_call`)?
- Do path and hypercycle rules cover the intended traversal kinds and endpoints?
- Are vendored pack changes pinned, reviewed as policy, and understood as active under discovery?
- Are Memory Guard obligations satisfied when shape traits or guarded changes appear?
- Does `shp check` still run after any filtered command such as `shp obligations` or `shp analyze`?
