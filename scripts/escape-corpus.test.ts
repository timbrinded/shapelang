// Scores the escape corpus (fixtures/escapes) inside `bun test`. Each scenario
// builds its repository, runs the documented gate from gate.json through the
// CLI, and must match its scenario.json: a fix that changes a verdict updates
// that file in the same change. Labels follow packages/shp-checker/TESTING.md,
// written by hand because this file is outside packages/shp-checker.

import { describe, expect, test } from "bun:test";
import {
  expectationMismatch,
  loadEscapeCorpus,
  runEscapeCorpus,
  type EscapeScenario,
  type ScenarioOutcome
} from "./escape-corpus";

const GATE_ANCHOR = "docs-site/src/content/docs/guides/ci.md";
// Every scenario runs once, in parallel, the first time a test asks; the whole
// corpus takes a few seconds locally but can outlast bun's 5s default in CI.
const CORPUS_TIMEOUT_MS = 180_000;

const corpus = await loadEscapeCorpus();
let pending: Promise<Map<string, ScenarioOutcome>> | undefined;

function outcomes(): Promise<Map<string, ScenarioOutcome>> {
  pending ??= runEscapeCorpus(corpus).then(
    (list) => new Map(list.map((outcome) => [outcome.scenario.directory, outcome]))
  );
  return pending;
}

async function outcomeOf(scenario: EscapeScenario): Promise<ScenarioOutcome> {
  const outcome = (await outcomes()).get(scenario.directory);
  if (!outcome) {
    throw new Error(`no outcome for ${scenario.directory}`);
  }
  return outcome;
}

function testName(scenario: EscapeScenario): string {
  const subject = `${scenario.id} (${scenario.decision}): ${scenario.title}`;
  switch (scenario.expect) {
    case "caught":
      return `[locked-intended] the documented gate catches ${subject} — anchor: ${GATE_ANCHOR}`;
    case "pass":
      return `[locked-intended] the documented gate accepts ${subject} — anchor: ${GATE_ANCHOR}`;
    case "known_miss":
    case "review_only": {
      const followUp = scenario.followUp ? `; follow-up: ${scenario.followUp}` : "";
      return `[characterization] the documented gate (${GATE_ANCHOR}) lets through ${subject} — current behaviour: ${scenario.reason}${followUp}`;
    }
  }
}

describe("escape corpus", () => {
  for (const scenario of corpus.scenarios) {
    test(
      testName(scenario),
      async () => {
        const outcome = await outcomeOf(scenario);
        expect(expectationMismatch(outcome)).toBeUndefined();
      },
      CORPUS_TIMEOUT_MS
    );
  }

  test(
    `[locked-intended] a verdict that changes without its scenario.json is reported — anchor: CONTRIBUTING.md (Checker rule)`,
    async () => {
      const results = [...(await outcomes()).values()];
      const caught = results.find((outcome) => outcome.scenario.expect === "caught");
      const passed = results.find((outcome) => outcome.scenario.expect === "pass");
      if (!caught || !passed) {
        throw new Error("the corpus needs at least one caught scenario and one pass control");
      }
      const relabel = (
        outcome: ScenarioOutcome,
        scenario: Partial<EscapeScenario>
      ): ScenarioOutcome => ({
        ...outcome,
        scenario: { ...outcome.scenario, ...scenario }
      });

      // A real catch recorded as a known miss must be flipped in scenario.json.
      expect(
        expectationMismatch(relabel(caught, { expect: "known_miss", reason: "relabelled" }))
      ).toContain('Set expect to "caught"');
      // A legitimate change expected to be caught is reported, not counted.
      expect(expectationMismatch(relabel(passed, { expect: "caught" }))).toContain(
        "should be caught"
      );
    },
    CORPUS_TIMEOUT_MS
  );
});
