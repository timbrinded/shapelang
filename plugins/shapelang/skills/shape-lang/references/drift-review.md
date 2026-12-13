# Source-To-Model Drift Review

Use this reference for `shape-lang` mode `drift-review`. Review changed source behavior against the current authored Shape model. Do not review the code for general bugs and do not score checker-valid contract loosening.

## Evidence Contract

1. Read the exact changed-file set and changed source diff.
2. Inspect authored `.shape` files recursively under the repository's Shape root.
3. Run `shp check --since REF` at the Git root. For an exact list use
   `shp check --changed-files changed.txt --base-ref REF --check-cited-paths --check-loosening --check-source-effects --check-source-relations`.
   Without a base omit `--base-ref REF` and `--check-loosening` and state
   that decision changes and review currency were not compared. Verify
   each observed operation, call or route against source. Inferred edges
   do not update an authored model.
4. Run `obligations`, `memory`, focused `explain`, or `analyze` only when the evidence requires them.
5. Confirm material source behavior and compare it with current authored components, resources, effects, relations, implementations, bindings, permissions, trust boundaries, guards, and runtime architecture defaults.
6. Report changed Shape that claims behavior unsupported by the changed source.
7. Treat unchanged Shape files as context, not as a current update.

Do not report formatting, comments, local renames, docs-only changes, tests-only changes, or behavior faithfully represented by a current authored update or narrow current attestation. A change to a test that a memory or rationale lists in `enforced_by` is not tests-only: it can weaken the check that keeps the decision, so review it like the guarded code.

## Result

Report only mismatches introduced by this diff. Group the evidence for one
cause in one finding. An unchanged limitation of the model or checker belongs
in the summary or reason, never in its own finding. A warning alone is not
drift. Coverage checks for an update. Verify its claims in source.

Cite only paths and quotes present
in the evidence. If the declaration's path is absent, say so in the reason
and use `"shape_source": ""`. If the model names the subject, cite that
declaration even if a particular claim is missing. Reserve
`missing-durable-shape` for a subject with no declaration at all.
Never infer a file name from a module name.

The first character of the response must be `{` and the last `}`. Do not add a greeting, Markdown fences, labels or commentary. The following object illustrates the fields.

{
  "status": "pass | drift | error",
  "summary": "One concise sentence.",
  "findings": [
    {
      "severity": "warning | error",
      "target": "path/to/changed/source-or-shape-file",
      "shape_source": "",
      "issue": "Short mismatch label.",
      "reason": "Verified source-to-model mismatch.",
      "source_quote": "Short source or diff evidence.",
      "shape_quote": "Short Shape evidence or empty string.",
      "suggested_fix": "Smallest durable source or Shape correction."
    }
  ]
}

Use `pass` only with an empty findings array. Use `error` only when the review cannot obtain enough evidence to decide.
