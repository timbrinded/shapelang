# Contract Simulation Change Blocks

Use this reference only in `contract-simulation` mode. A temporary `change` block checks a proposed model state against the current baseline; it is not a source transition or final Shape update.

## Rules

- Validate the current baseline separately and strictly.
- Prefer underclaiming to overclaiming.
- Use `effects unknown` when implementation effects are not source-confirmed.
- Use `effects complete` only when every material planned effect is known.
- Do not synthesize resources, relations, grants, destructive effects, attestations, or reevaluations to make a proposal pass.
- Do not remove a final forbid.
- Report a thin model as `model_gap`.

## Declaration Choices

- Existing function behavior: `modify fn Component.functionName`, restating the function's current `source` line, because a `modify fn` replaces the whole function. `add fn` on an existing function fails with `invalid change` (not in the pinned release yet).
- New modeled function: `add fn Component.functionName`.
- Removed modeled function: `remove fn Component.functionName`.
- Existing component, resource, relation, implementation, or binding: `modify` with the complete intended replacement declaration.
- New declaration: `add` with the complete declaration.
- Removed declaration: `remove <kind> <Name>`.

Give each target one entry across all loaded `change` blocks. A second entry for the same target, in the proposal or in a change block the model already holds, fails with `conflicting change` and neither entry applies. This error is not in the pinned release yet; there, the last entry applied wins.

When unsure, remain in orientation rather than inventing a replacement body.

## Minimal Unknown-Effect Proposal

```shape
module preflight

change ProposedChange {
  modify fn RequestHandler.buildDecision
    effects unknown
}
```

## Known Effect Proposal

```shape
module preflight

change AppendAuditEvent {
  modify fn AuditStore.appendEvent
    effects complete {
      Append<AuditEvent>
    }
}
```

## Guarded Target

Allow the simulation to surface the existing reevaluation obligation. Keep the function's `source` line; an entry without it drops the source of a guarded function and adds `guarded function has no source`:

```shape
module preflight

change RefactorDecision {
  modify fn RequestHandler.buildDecision
    source ts("src/request-handler.ts#buildDecision")
    effects unknown
}
```

Do not add a reevaluation merely to clear the simulation. A real reevaluation needs the substantive current fields required by the loaded model.

## Destructive Effect

Draft a destructive effect only when task intent or source evidence establishes it:

```shape
module preflight

change PurgeAuditEvents {
  add fn AuditStore.purgeExpired
    effects complete {
      HardDelete<AuditEvent>
    }
}
```

If `AuditEvent` is append-only, the current checker should reject the proposal.

## Helper

Create a template:

```bash
plugins/shapelang/skills/shape-contract-preflight/scripts/precheck.sh --init
```

Run baseline and draft proposal checks with JSON output:

```bash
SHAPE_CMD="bun shp" plugins/shapelang/skills/shape-contract-preflight/scripts/precheck.sh --json proposal.shape
```

Use `--strict` only when no explicit unknown effects remain:

```bash
SHAPE_CMD="bun shp" plugins/shapelang/skills/shape-contract-preflight/scripts/precheck.sh --strict --json proposal.shape
```

The helper returns `baseline_invalid` without running or interpreting the proposal when the current model fails strict checking.
It checks the proposal with `--check-loosening` against a copy of the baseline. A proposal that does not parse, that names a component, resource, or trait that does not exist, or whose `modify` or `remove` entry names a missing target (`error: invalid change`) returns `proposal_invalid`; the missing-target check is not in the pinned release yet, so with a pinned `shp` check those names by hand. One that removes or narrows a rule, drops a final forbid, or rewrites a memory or rationale returns `loosens_contract`; with a pinned `shp` that has no decision edits yet, only an edit that hides an error gives this answer. Any other error returns `blocked_by_contract`.
Run the helper from the directory that holds the shape root.
When `SHAPE_CMD` is unset, it uses a working repository-local `bun shp` command before falling back to an installed `shp`.
