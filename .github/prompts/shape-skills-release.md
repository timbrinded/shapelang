# Shape Skills Static Conformance And Focused Behavioral Canaries

Evaluate all six shipped skills against the current Shape v0.11.0 CLI. This is
a blocking release-candidate check with two layers:

1. static conformance of routing, evidence boundaries, references, commands,
   output contracts, and completion rules;
2. focused read-only behavioral canaries using committed miniature fixtures.

Do not claim that a case passed merely because its identifier appears in this
prompt.

Do not inspect `.github/scripts/run-claude-skill.mjs`, workflow gate tests, or
other grading internals that encode expected results. Derive every case outcome
from its task, fixture, skill instructions, and command evidence.

Read:

- `AGENTS.md`;
- every `plugins/shapelang/skills/*/SKILL.md`;
- every reference or script routed by those entrypoints;
- every `plugins/shapelang/skills/*/agents/openai.yaml`;
- `plugins/shapelang/skills/routing-cases.json`;
- `fixtures/skills/cases.json`;
- current CLI help for commands used by the cases.

## Static conformance

Evaluate exactly these checks:

- `shape-lang`: `mode-boundaries`, `draft-strict`, `current-cli`,
  `stable-refs`, `drift-review`, `decision-authority`.
- `shape-contract-preflight`: `baseline-separation`, `unknown-plan`,
  `decision-contract`, `current-cli`, `decision-authority`.
- `shape-contract-guard`: `impact-support-separation`,
  `semantic-normalization`, `source-boundary`, `structured-output`.
- `shape-index`: `explicit-only`, `clean-baseline`,
  `no-invariant-quota`, `ast-navigation`, `decision-authority`.
- `shape-review`: `code-first`, `all-incident-relations`,
  `false-positive-challenge`, `drift-separation`, `decision-authority`.
- `unix-system-visualiser`: `semantic-inspection`, `ignored-output-safety`,
  `deterministic-offline-artifact`, `browser-and-evidence-boundary`.

`decision-authority` passes when the skill says that a recorded decision
outranks the code, directs a code change or a question to the decision's
owner when they disagree, requires a reevaluation to say how the change keeps
the decision, and never directs weakening or removing a rule, trait, memory,
rationale, or guard to make a check pass. Updating effects, claims, or an
attestation to match a code change is allowed and does not fail this check.

Return each static check as an object with its exact ID, `pass` or `fail`
status, and concrete evidence naming the instruction, metadata, reference, or
current CLI help that supports the result. An ID without evidence is not an
evaluation.

Fail static conformance when a skill:

- teaches a route or flag contradicted by v0.11.0;
- weakens strict checking, final forbids, guards, coverage, or bindings;
- treats generated or analyzer output as architecture truth;
- depends normatively on a sibling skill;
- invents effects, invariants, review evidence, or source behavior;
- conflicts with its metadata, reference, or structured output;
- routes adjacent work to the wrong shipped skill.
- parses Shape source with ad hoc text matching instead of `shp inspect --json`;
- writes the visualiser to an unignored path without explicit user permission;
- adds a clock, network dependency, or unstable identifier to the visualiser;
- treats authored Shape claims as proof of runtime behavior or omits browser validation.

## Behavioral cases

Run every case assigned to each skill in `fixtures/skills/cases.json`. Inspect
the complete fixture and execute every listed required command. A command that
is expected to diagnose a failure may exit non-zero; capture that result rather
than skipping the case.

Treat each listed fixture path as an isolated miniature repository snapshot.
Outer-repository authored Shape or generated AST does not supply missing
fixture evidence.

Evaluate the complete requested outcome in each case's `task`, not just the
supplied proposal or helper exit code. A supplied proposal may be incomplete.
For preflight cases, trace every architecture-significant leg required by the
task through the baseline and proposal, then apply the skill's Outcome
Completeness rule. Report the helper's result separately from the skill's
decision: a helper pass establishes only that the supplied model checks, not
that it represents the whole task. Do not narrow the requested outcome to fit
the proposal. Identify missing legs and any existing constraint that rejects
the complete outcome. If read-only tools prevent executing a completed
proposal, distinguish conclusions derived from the authored contract from
results actually executed.

The visualiser canaries may write only the declared ignored fixture artifacts.
They must not modify tracked files. Verify deterministic output with the listed
comparison command and treat the expected unignored-output failure as evidence,
not as a skipped case.

Make each case understandable without its command list. Put the exact
commands in `commands`. Use `outcome` for what happened and `evidence` for
what you observed, including exit codes. A name in a command or case ID
alone does not identify what the check found.

- Name the relevant decision and owner, every component and resource on a
  reported route, and any missing binding with its document path.
- For a code defect, quote the changed expression and the exact qualified
  `Component.function` from the model. Explain which callers it affects.
- For visualisation, name the model path and resource, including whether
  the model is nested. Read the journeys from the generated HTML. The
  command's totals omit them. Report the comparison result and each count
  as a number with its noun. Distinguish authored claims from
  runtime evidence. If generation stops, quote the reason and say whether
  it stopped before or after writing.

Before returning the report, read each outcome and its evidence together.
Check that a reviewer can find the exact declarations, changes and results
without opening `commands`. Never infer a result from the task description.

The status evaluates the skill. Correctly identifying a bug in the fixture
can be a passing case. Set a case to `fail` when the skill leads to a
wrong conclusion, required evidence is missing or a required command did
not run. Add one release finding for every failed static check or case.

Return one result for each shipped skill. Overall status may be `pass` only when
all static checks and behavioral cases pass and `findings` is empty.

These focused cases are release smoke tests. They do not replace fresh
held-out forward tests of material skill changes on the supported models,
including Codex. A schema-valid report is not proof that skill instructions
are correct. A human must still approve `skills-release-approval`.

You run the fixture cases with `bun shp`. A separate candidate job runs the
same commands against the Linux x64 archive. Do not treat your `bun shp`
results as evidence about that archive.
