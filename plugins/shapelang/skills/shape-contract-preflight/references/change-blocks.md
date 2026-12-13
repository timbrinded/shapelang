# Simulate a model change

Run the bundled helper from the directory containing the Shape root.
Use an absolute script path if the plugin lives elsewhere. With no `SHAPE_CMD`
the helper tries the repository's `bun shp`, then `shp`.

```bash
scripts/precheck.sh --init
SHAPE_CMD="bun shp" scripts/precheck.sh --json proposal.shape
SHAPE_CMD="bun shp" scripts/precheck.sh --strict --json proposal.shape
```

`--init` creates a temporary template. The strict baseline excludes that
proposal. The second check uses `--base-model` with a copy of the baseline
and `--check-loosening`. Only draft mode allows unknown effects. Neither
simulation supplies changed paths. Check source impact separately.

## Write one entry per target

- Use `add fn` only for a new function, `modify fn` for an existing one
  and `remove fn` for a removal. Use the matching verb for declarations.
- A modification replaces the whole declaration. Retain the source anchor,
  classifiers, descriptions and evidence the plan preserves. Include every
  material effect before claiming completeness.
- A component replacement or removal overlaps its functions. Merge
  overlapping proposal entries into the component and rerun. Also inspect
  baseline change blocks. A conflict entirely within your proposal is a
  drafting error, even if the helper says `blocked_by_contract`.
- Use module imports or qualified names where required. Preserve actual
  storage and ownership. Keep all final forbids in force.

For a planned refactor with an established source and unresolved effects,
adapt the following to the actual function and keep its existing traits.

```shape
module proposal
import editor

change ReviseMerge {
  modify fn Editor.mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects unknown
}
```

A guard can fire when a component change rewrites or drops a function.
Let the diagnostic surface. Do not fabricate a reevaluation. A known
destructive effect must be represented even if it fails.

## Interpret results

A failing baseline ends the simulation. Parse errors or missing names
invalidate the proposal. Decision edits and rule loosening require review,
including custom kinds that hide paths, a new resource on protected storage
or file mappings that borrow permission. Other violations block the plan.
Report the exact diagnostic, and distinguish the command result from what
the requested outcome requires.
