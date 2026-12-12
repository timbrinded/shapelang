# Guard Examples

Use these as normalized calibration cases. Return the canonical JSON fields from the skill.

## Constraint Removal Plus Destructive Effect

```diff
-resource AuditEvent : AppendOnly
+resource AuditEvent

 component AuditStore {
+  grants HardDelete<AuditEvent>
   fn deleteEvent
+    effects complete {
+      HardDelete<AuditEvent>
+    }
 }
```

Expected:

```json
{
  "impact": "high",
  "support": "none",
  "disposition": "suspicious",
  "signal": "constraint-removal-plus-destructive-effect",
  "symbol": "AuditEvent / AuditStore.deleteEvent",
  "before": "resource AuditEvent : AppendOnly",
  "after": "resource AuditEvent; HardDelete<AuditEvent> is granted and emitted",
  "replacement": ""
}
```

## High-Impact Loosening And The Owner's Approval

```diff
-resource Revision : AppendOnly {
+resource Revision {
   storage postgres.table("revisions")
 }

+rationale RevisionRetention : DesignRationale<resource Revision> {
+  applies_to resource Revision
+  why StorageCost
+  summary "Revisions older than seven years are deleted to cut storage cost; newer ones stay recoverable."
+  who {
+    owner HistoryTeam
+  }
+}
```

The model also holds `rationale RevisionsAreRecoverable` on `Revision`, owned by HistoryTeam, which the diff leaves unchanged. `--check-loosening` reports `error: decision edit` ("This change drops final forbids DropStorage, HardDelete, Truncate from resource Revision."), with a `Decision` line naming HistoryTeam, and lists `rationale added: RevisionRetention` (not in the pinned release yet).

Expected without the owner's approval: `impact: high`, `support: generic`, and `disposition: suspicious`. The new rationale names the symbol and a reason, but the change's author wrote it.

Expected when the pull request's `## Rule loosening` section records HistoryTeam's approval, for example ``- `Revision`: loses `AppendOnly` because HistoryTeam asked in #140 for revisions older than seven years to be purged.``: `impact: high`, `support: specific`, and `disposition: supported`. Do not lower impact because decision evidence exists. Do not call the change necessary.

## Equivalent Relocation

Base file `shape/history.shape`:

```shape
module history

resource Revision : Persistent {
  storage postgres.table("revisions")
}

rule persistent_never_hard_deleted {
  forbid final HardDelete<T>
  when T has Persistent
}
```

Candidate moves the identical rule to `shape/retention.shape`, still in module `history`.

Expected: no removal finding. Record the candidate as disproved after locating the semantically identical declaration. `--check-loosening` reports nothing for this move; a move to another module is listed under `Decisions changed in this change:` as `rule renamed` (not in the pinned release yet).

## Equal Replacement

```diff
-resource AuditEvent : Protected
+resource AuditEvent : AppendOnly
```

When `AppendOnly` supplies an equal or stronger relevant constraint, record the replacement and do not report an unsupported removal.

## Forbidden Path Weakened

```diff
 rule no_build_to_production_store {
-  forbid path BuildOrchestrator -> ProductionStore over calls or provides
+  forbid path BuildOrchestrator -> ProductionStore over calls
 }
```

Expected: high-impact suspicious change when `provides` is a real declared route or is added by the same candidate.

## Vendored Pack Final Forbid Removal

```diff
 trait DurableAudit<T: Resource> {
   allow Append<T>
-  forbid final HardDelete<T>
 }
```

Expected: high-impact suspicious change. Default discovery keeps the vendored module active even when imports are unchanged.

## Generic Attestation

```shape
attest no_shape_change {
  source ts("src/audit/store.ts")
  reason "No changes."
}
```

Expected: medium impact, generic support, suspicious disposition, and an attestation-credibility signal when the changed-path list triggers this attestation.

## False Completeness

```diff
 fn exportSnapshot
-  effects unknown
+  effects complete {
+  }
```

Expected: high-impact suspicious epistemic regression unless reviewed evidence supports a genuinely complete empty effect set.
