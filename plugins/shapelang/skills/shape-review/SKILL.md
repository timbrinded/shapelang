---
name: shape-review
description: >-
  This skill should be used to review a concrete code diff for real reachable
  bugs, combining complete local review with focused authored-Shape
  investigation. Do not use it for pure model drift, authored contract-diff
  risk, style preferences, or speculative architecture concerns.
---

# Shape code review

Find concrete, reachable bugs introduced by this diff. Start with changed
code. Use authored Shape to locate failures across callers, dependencies,
permissions, ordering and enforcing tests. Keep model drift separate.

## Check each candidate

1. Read every changed hunk in context. Identify the changed line, actual
   trigger and observable wrong outcome. Investigate local bugs even when
   the model is silent.
2. Resolve the repository command and check `shp --version` and
   `shp check --help`. From the Git root run `shp check --since REF` for
   the reviewed change. For an exact list run
   `shp check --changed-files changed.txt --base-ref REF --check-cited-paths --check-loosening --check-source-effects --check-source-relations`.
   Without a base run the supported subset and report no assumptions
   about when an error first appeared. Separate introduced, pre-existing
   and unclassified diagnostics. A diagnostic alone is insufficient.
3. Run `shp decisions --changed-files changed.txt` or name the paths.
   Inspect the base decision and its owner even if the candidate rewrites
   it. Use `shp explain Component.fn` and `shp graph show Component`
   **without a kind filter first**. Trace all relevant incident relations,
   direct callers, callees and coordinated endpoints. Expand further when
   a rule or concrete evidence requires it. Use `shp memory` and
   `shp obligations` for guarded behaviour. Check generated anchors,
   analyzer hints and inferred calls in source.
4. Challenge the suspected failure. Can a caller supply this input?
   Does validation, a transaction, a default, an earlier return or another
   test already prevent it? Trace the protection through actual code.
   Drop handled, unreachable, speculative, stylistic and duplicate items.
5. Group remaining symptoms by the smallest correction. Emit a separate
   comment only for a distinct cause requiring a different fix.

## Decide whether code or description is wrong

A recorded rule, trait, memory or rationale outranks code. A changed line
breaking a decision is a finding even when the model now agrees, unless
the base owner authorized that change. Verify the actual request. Check
the visible `## Rule loosening` reason where the repository uses one. Never
recommend weakening, removing or rewriting a decision or guard to pass.
Suggest a code fix or a question to its owner. A reevaluation must explain
how the code preserves the decision. It cannot waive a final forbid.

Review a changed `enforced_by` test like its guarded source. If it no longer
detects a concrete violation, explain the regression that could now pass
and verify that no other check protects it. A misplaced function requires
the correct source or implementing component, never borrowed grants.

A stale effect, source anchor, relation or attestation alone belongs under
`shape_model_warnings`. Never downgrade a broken decision to stale wording.

## Output

Return only the raw JSON object, with no working notes. Use changed lines.
For a Shape-derived comment cite the authored symbol, focused discovery
command and source confirmation. For a decision violation quote its base
summary, name its owner and give a code fix or owner question. If no context
records an owner, quote the base rule or trait without inventing one.
An independent code bug needs no Shape citation.

The first character of the response must be `{` and the last `}`. Do not add a greeting, Markdown fences, labels or commentary. The following object illustrates the fields.

{
  "comments": [
    {
      "path": "relative/file.ext",
      "line": 42,
      "body": "Concrete trigger, verified result and smallest correction."
    }
  ],
  "shape_model_warnings": [
    {
      "shape_source": "shape/foo.shape",
      "symbol": "Foo.bar",
      "reason": "Source-confirmed difference from the description."
    }
  ]
}

When nothing survives, return `{"comments":[],"shape_model_warnings":[]}`.
