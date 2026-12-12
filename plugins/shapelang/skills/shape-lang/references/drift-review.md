# Source-To-Model Drift Review

Use this reference for `shape-lang` mode `drift-review`. Review changed source behavior against the current authored Shape model. Do not review the code for general bugs and do not score checker-valid contract loosening.

## Evidence Contract

1. Read the exact changed-file set and changed source diff.
2. Inspect authored `.shape` files recursively under the repository's Shape root.
3. Run the current combined check when changed files are available, against
   the base the list was diffed against:

   ```bash
   <SHAPE_CMD> check --changed-files changed.txt --base-ref <base>
   ```

   With the base, only attestations written for this change count, and a guard
   still fires on the `source` and `enforced_by` paths the base recorded when the
   change drops those lines (not in the pinned release yet). Add
   `--check-source-effects` once `<SHAPE_CMD> check --help` lists it (not in the
   pinned release yet); it reports changed code that deletes, truncates, or
   drops a table a final forbid protects, such as a new `db.deleteFrom("revisions")`,
   whatever the model says. Without a base, run
   `<SHAPE_CMD> check --changed-files changed.txt` and say in the summary that
   attestations and guards were not compared with the base.

4. Run `obligations`, `memory`, focused `explain`, or `analyze` only when the evidence requires them.
5. Confirm material source behavior and compare it with current authored components, resources, effects, relations, implementations, bindings, permissions, trust boundaries, guards, and runtime architecture defaults.
6. Report changed Shape that claims behavior unsupported by the changed source.
7. Treat unchanged Shape files as context, not as a current update.

Do not report formatting, comments, local renames, docs-only changes, tests-only changes, or behavior faithfully represented by a current authored update or narrow current attestation. A change to a test that a memory or rationale lists in `enforced_by` is not tests-only: it can weaken the check that keeps the decision, so review it like the guarded code.

## Result

Return:

```json
{
  "status": "pass | drift | error",
  "summary": "One concise sentence.",
  "findings": [
    {
      "severity": "warning | error",
      "target": "path/to/changed/source-or-shape-file",
      "shape_source": "shape/file.shape | missing-durable-shape",
      "issue": "Short mismatch label.",
      "reason": "Verified source-to-model mismatch.",
      "source_quote": "Short source or diff evidence.",
      "shape_quote": "Short Shape evidence or empty string.",
      "suggested_fix": "Smallest durable source or Shape correction."
    }
  ]
}
```

Use `pass` only with an empty findings array. Use `error` only when the review cannot obtain enough evidence to decide.
