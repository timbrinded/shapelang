---
name: shape-contract-guard
description: >-
  This skill should be used to compare a base and candidate authored Shape
  contract for semantic loosening that may remain checker-valid. Review
  `.shape` and vendored-pack changes only. Do not use it for application-code
  bugs, source-to-model drift, or whole-repository modeling.
---

# Shape contract guard

Review the authored model diff for semantic risk, including changes that
pass the checker. **Do not read application source.** Use path names for
coverage, bindings, enforcing tests and attestations. Treat vendored modules
as active policy under default discovery. Exclude generated AST from
authored claims. Report invalid generated declarations as diagnostics.
On older versions without that restriction inspect generated-file edits
for hidden policy.

## Review the effective change

1. Resolve the requested base or merge base with the upstream/default
   branch. Include staged, unstaged and new local edits for a working-tree
   review. Use an exact path list and inspect both sides of moves and
   deletions without switching the checkout.
2. Verify the repository command with `shp --version` and `shp check --help`.
   Run `shp check --since REF` for the complete Git change or use
   `shp check --changed-files changed.txt --base-ref REF --check-cited-paths --check-loosening --check-source-effects --check-source-relations`
   for the supplied paths. Without a base run `shp check --changed-files changed.txt`
   or `shp check` for a model alone. State missing checks.
3. Keep deterministic results separate from advisory findings. The checker
   may read changed source. A reported operation or call is a lead. Only
   score an authored change. Inspect `rule loosening`, `decision edit`,
   `forbidden effect in source` and decision change notes, including
   rewritten reevaluations, renames and splits.
4. Read `references/signals.md`. Use `shp explain` and `shp graph show SYMBOL`
   on each affected symbol. Inspect `shp memory` and `shp obligations` for
   guarded decisions. Use `shp graph all [files...]` only for unresolved global rules.
5. For each candidate record the symbol, exact before and after facts,
   replacement, semantic effect, supporting evidence and verification
   status. Search the whole candidate model for relocations, renames and
   equal or stronger replacements. Drop formatting and ordering noise,
   group edits by root cause and retain verified findings only.

A recorded decision outranks code. Do not weaken it or its guards to
obtain a pass. A reevaluation must explain how the change keeps the
decision. Compare it with the base summary and owner. Classify impact,
support and disposition separately. Owner approval can support a high-impact
change without lowering its impact. Never call a loosening necessary.
See `references/examples.md` for calibration.

## Result

Return one raw JSON object. Put tool failures or scope limitations in the
summary. Keep checker diagnostics distinct from interpretation. Use
`pass` only with empty findings, `advisory` for findings and `error` if
verification is blocked. Omit tightenings unless asked for an inventory.

The first character of the response must be `{` and the last `}`. Do not add a greeting, Markdown fences, labels or commentary. The following object illustrates the fields.

{
  "status": "pass | advisory | error",
  "summary": "Concise result.",
  "findings": [
    {
      "impact": "high | medium | low",
      "support": "none | generic | specific",
      "disposition": "suspicious | supported | tightening | informational",
      "signal": "constraint-removal",
      "symbol": "AuditEvent",
      "before": "resource AuditEvent : AppendOnly",
      "after": "resource AuditEvent",
      "replacement": "",
      "evidence": "Exact authored diff evidence.",
      "model_context": "Relevant declared context.",
      "recommended_action": "Restore the constraint or obtain an owner decision."
    }
  ]
}
