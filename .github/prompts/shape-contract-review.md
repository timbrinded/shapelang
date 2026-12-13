# Shape contract review

You are running in GitHub Actions through Claude Code. Review the pull request
diff for Shape contract drift and populate the configured structured-output
fields. Do not print a prose explanation.

## Required method

1. Read `AGENTS.md` and `CONTRIBUTING.md` when they exist.
2. Read `changed.txt`; this is the current changed-file set.
3. Treat every `.shape` file under `shape/` and nested subdirectories as the
   durable Shape model. There is no `shape/system` split.
4. Read changed source files and relevant Shape files.
5. Run or inspect the Shape checks. `<base>` is the commit in
   `changed-base.txt`, the base that `changed.txt` was diffed against. Without
   it, a memory the change adds reads as an existing guard:
   - `bun shp check --changed-files changed.txt --base-ref <base> --check-cited-paths --check-loosening --check-source-effects --check-source-relations`
   - `bun shp decisions --changed-files changed.txt`
   - `bun shp obligations`
   - `bun shp memory`
   - `bun shp explain <symbol>` when a symbol needs local context
   - `bun shp analyze` only as advisory evidence, never as the finding itself
6. Decide whether changed behavior is faithfully represented by current
   `shape/**/*.shape` changes or by a narrow current attestation.
7. Check the recorded decisions. `bun shp decisions --changed-files changed.txt`
   lists the rules, memories, rationales, and final forbids recorded on the
   declarations that name each changed file, and the rules on every
   component, with each decision's text and owner. It is not a complete list
   of what a change can break, and a file it reports as unanchored is model
   silence, not clearance. Its reevaluation answer reads the model without a
   base, so a memory the change adds is not one the gate requires. For each rule, memory, or
   rationale that applies to a changed file or symbol, read its summary there or
   with `bun shp explain <symbol>` and, when the change edited it, the base
   version. A `decision edit` report from step 5 prints the base version, a
   `rule loosening` report names the base declaration and the error its edit
   silenced, and the lines under `Decisions changed in this change:`
   name a decision the change renamed or moved; otherwise read it with
   `git show <base>:<path>`. Decide whether
   the changed code still keeps the base decision. A recorded decision outranks the code: when the code
   breaks it, the code is what is wrong, even if the change also edited the
   model to match. The exception is a decision change that the pull request's
   Rule loosening section, quoted at the end of the task, names with the
   owner's reason: the owner changed that decision, so do not report it.
8. Treat every `error: forbidden effect in source` from that check as a
   `decision_violation` finding, unless the Rule loosening section names its
   resource with the owner's reason. The check is lexical: a clean result does
   not show that the changed code keeps the decision, so still read the code
   that touches a protected resource, including test files and migration
   `down` functions, which it skips.

## Report drift

Report a finding when a changed source file materially changes architecture
contract behavior and the committed Shape model does not faithfully represent
it. Contract behavior includes component responsibility, resources, effects,
dependencies, implementation mappings, permissions, trust boundaries,
guards/rationales, and runtime architecture defaults.

Also report Shape changes that claim behavior unsupported by the changed source
diff. Do not count unchanged Shape files as a current Shape update.

Classify every finding:

- `decision_violation`: the changed code breaks a recorded decision. The
  `suggested_fix` is a code change that keeps the decision, or a question to
  the decision's owner. Never suggest editing the rule, memory, rationale,
  trait, or effect list to match the code.
- `stale_description`: the model describes the code wrongly and no recorded
  decision is at stake. The `suggested_fix` updates the description.

Do not report formatting-only changes, comments, local renames, docs-only
changes, tests-only changes, or behavior already faithfully represented by a
current Shape update or current attestation. A change to a test that a memory
or rationale lists in `enforced_by` is not a tests-only change: it can weaken
the check that keeps the decision, so read it as you would the guarded code
and report it as a `decision_violation` when the test no longer holds the
decision.

## Output

Return the final review directly as one JSON object. The first character of the
final response must be `{` and the last character must be `}`. Do not include a
prose explanation, Markdown, bullets, headings, or code fences.

The GitHub Action passes a JSON schema through `--json-schema`. Populate these
structured-output fields; do not write a file or print a standalone Markdown
response:

```json
{
  "status": "pass | drift | error",
  "summary": "one sentence, max 280 chars",
  "findings": [
    {
      "severity": "warning | error",
      "class": "decision_violation | stale_description",
      "target": "path/to/changed/source-or-shape-file",
      "shape_source": "shape/file.shape | missing-durable-shape",
      "issue": "short label",
      "reason": "1-2 short sentences explaining the mismatch",
      "source_quote": "verbatim source or diff snippet, max 200 chars",
      "shape_quote": "verbatim Shape snippet, max 200 chars, or empty",
      "suggested_fix": "minimal durable Shape change or source change"
    }
  ]
}
```

Use `status: "pass"` only with an empty `findings` array. Use
`status: "drift"` for verified faithfulness findings. Use `status: "error"` for
ambiguous scope, contradictory repo instructions, invalid Shape output, or an
inability to inspect the relevant files.
