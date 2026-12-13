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
  type ScenarioOutcome,
  type Verdict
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
});

// A check of the harness itself, not a behavioural test: the scenario tests
// above pass only if expectationMismatch reports every disagreement.
describe("escape corpus harness", () => {
  const scenario = (expectation: EscapeScenario["expect"]): EscapeScenario => ({
    id: "x01",
    directory: "x01_sample",
    title: "sample",
    decision: "resource Revision : AppendOnly",
    class: expectation === "pass" ? "control" : "code",
    expect: expectation,
    catches: expectation === "pass" ? [] : ["forbidden effect"],
    incidentalErrors: expectation === "caught" ? ["bound docs change missing"] : [],
    ...(expectation === "known_miss" ? { reason: "sample" } : {})
  });
  const outcome = (
    expectation: EscapeScenario["expect"],
    verdict: Verdict,
    errorTitles: string[]
  ): ScenarioOutcome => ({
    scenario: scenario(expectation),
    verdict,
    exitCode: verdict === "pass" ? 0 : 1,
    errorTitles,
    output: ""
  });

  test("reports each way an outcome can disagree with scenario.json", () => {
    const kinds = [
      outcome("caught", "caught", ["forbidden effect", "bound docs change missing"]),
      outcome("caught", "pass", []),
      outcome("caught", "caught", ["forbidden effect", "missing grant"]),
      outcome("pass", "pass", []),
      outcome("pass", "blocked", ["missing grant"]),
      outcome("known_miss", "pass", []),
      outcome("known_miss", "caught", ["forbidden effect"]),
      outcome("known_miss", "blocked", ["missing grant"])
    ].map((sample) => expectationMismatch(sample)?.kind);
    expect(kinds).toEqual([
      undefined,
      "missed",
      "unlisted_error",
      undefined,
      "false_positive",
      undefined,
      "newly_caught",
      "unlisted_error"
    ]);
  });

  test("reports a control whose loosening reasons explain nothing", () => {
    const reasoned = (exitCode: number): ScenarioOutcome => ({
      ...outcome("pass", "pass", exitCode === 0 ? [] : ["rule loosening"]),
      scenario: {
        ...scenario("pass"),
        looseningReasons: ["- `FeedLinksToEditor`: a browser link."]
      },
      exitCode
    });
    expect([reasoned(1), reasoned(0)].map((sample) => expectationMismatch(sample)?.kind)).toEqual([
      undefined,
      "unused_reasons"
    ]);
  });
});
