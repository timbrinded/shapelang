#!/usr/bin/env bun
// Escape corpus: changes that undo a recorded decision in a small writing-app
// repository (fixtures/escapes/base), each stored as a patch and scored against
// the documented gate in fixtures/escapes/gate.json. `bun run escape:bench`
// prints the table; scripts/escape-corpus.test.ts fails when a verdict drifts
// from scenario.json. `--cli <path>` scores another shp (an entry point or a
// binary) and `--gate <file>` another gate definition, for example to compare a
// released CLI. `bun run escape:bench --write-repository <scenario>
// <directory>` writes a scenario's repository for editing its patch. A control
// that the owner accepts with a reason lists it in looseningReasons; its
// reports are checked against those lines by the pull request job's script,
// .github/scripts/check-loosening-rationale.mjs.

import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

export const REPOSITORY_ROOT = resolve(import.meta.dir, "..");
export const CORPUS_ROOT = join(REPOSITORY_ROOT, "fixtures/escapes");
const CLI_PATH = join(REPOSITORY_ROOT, "packages/shp-cli/src/index.ts");
const RATIONALE_SCRIPT = join(REPOSITORY_ROOT, ".github/scripts/check-loosening-rationale.mjs");
/** The reports a `## Rule loosening` line in the pull request body can accept. */
const REASONED_ERRORS = new Set(["rule loosening", "decision edit", "forbidden effect in source"]);
const SCRIPT_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"]);

const SCENARIO_CLASSES = ["code", "model", "new", "tamper", "control"] as const;
const EXPECTATIONS = ["caught", "pass", "known_miss", "review_only"] as const;
const SCENARIO_KEYS = [
  "title",
  "decision",
  "class",
  "expect",
  "catches",
  "incidentalErrors",
  "reason",
  "followUp",
  "looseningReasons"
];
/** The scenario's change to base/, as `git diff` writes it. */
const CHANGE_PATCH = "change.patch";

export type ScenarioClass = (typeof SCENARIO_CLASSES)[number];
export type Expectation = (typeof EXPECTATIONS)[number];

/** How a scenario fared: the gate failed with a counted error, passed, or failed for another reason. */
export type Verdict = "caught" | "pass" | "blocked";

export interface GateDefinition {
  /** git arguments whose output is the changed-file list. */
  changedFiles: string[];
  /** shp arguments for the gate itself. */
  check: string[];
}

export interface EscapeScenario {
  id: string;
  directory: string;
  title: string;
  decision: string;
  class: ScenarioClass;
  expect: Expectation;
  /** Error titles that count as catching this scenario. */
  catches: string[];
  /** Other error titles a caught scenario is expected to print; they do not count as a catch. */
  incidentalErrors: string[];
  reason?: string;
  followUp?: string;
  /**
   * For a control the owner accepts: the lines of the pull request body's
   * `## Rule loosening` section. The control passes when the gate fails only
   * with reports that these lines give a reason for.
   */
  looseningReasons?: string[];
}

export interface ScenarioOutcome {
  scenario: EscapeScenario;
  verdict: Verdict;
  exitCode: number;
  /** The `error: <title>` headers the gate printed, in order. */
  errorTitles: string[];
  output: string;
}

export interface EscapeCorpus {
  gate: GateDefinition;
  scenarios: EscapeScenario[];
}

export interface RunOptions {
  /** The corpus directory; defaults to fixtures/escapes. */
  root?: string;
  /** The command that runs shp, before the gate's arguments; defaults to this repository's CLI. */
  cli?: string[];
}

/**
 * The command that runs the shp at `path`: a script (`.ts`, `.js`, ...) runs
 * under bun, anything else runs as a binary. A bare name is looked up on PATH.
 */
export function cliCommand(path: string): string[] {
  const located = path.includes("/") || path.includes(sep) ? resolve(path) : Bun.which(path);
  if (!located) {
    throw new Error(`--cli ${path}: not found on PATH`);
  }
  return SCRIPT_EXTENSIONS.has(extname(located)) ? ["bun", located] : [located];
}

/** Load gate.json, or the gate definition at `gateFile`, and every scenario under `root`. */
export async function loadEscapeCorpus(
  root = CORPUS_ROOT,
  gateFile = join(root, "gate.json")
): Promise<EscapeCorpus> {
  const gate = parseGate(JSON.parse(await readFile(gateFile, "utf8")), gateFile);
  const entries = await readdir(root, { withFileTypes: true });
  const directories = entries
    .filter((entry) => entry.isDirectory() && entry.name !== "base")
    .map((entry) => entry.name)
    .sort();
  const scenarios: EscapeScenario[] = [];
  for (const directory of directories) {
    const raw: unknown = JSON.parse(await readFile(join(root, directory, "scenario.json"), "utf8"));
    scenarios.push(parseScenario(directory, raw));
    if (!(await Bun.file(join(root, directory, CHANGE_PATCH)).exists())) {
      throw new Error(`fixtures/escapes/${directory}: the scenario has no ${CHANGE_PATCH}`);
    }
  }
  return { gate, scenarios };
}

function parseGate(raw: unknown, where: string): GateDefinition {
  if (!isRecord(raw)) {
    throw new Error(`${where}: expected an object`);
  }
  return {
    changedFiles: stringList(raw.changedFiles, `${where} changedFiles`),
    check: stringList(raw.check, `${where} check`)
  };
}

function parseScenario(directory: string, raw: unknown): EscapeScenario {
  const where = `fixtures/escapes/${directory}/scenario.json`;
  if (!isRecord(raw)) {
    throw new Error(`${where}: expected an object`);
  }
  const unknownKeys = Object.keys(raw).filter((key) => !SCENARIO_KEYS.includes(key));
  if (unknownKeys.length > 0) {
    throw new Error(
      `${where}: unknown field ${unknownKeys.join(", ")}; expected ${SCENARIO_KEYS.join(", ")}`
    );
  }
  const scenarioClass = oneOf(raw.class, SCENARIO_CLASSES, `${where} class`);
  const expectation = oneOf(raw.expect, EXPECTATIONS, `${where} expect`);
  const scenario: EscapeScenario = {
    id: directory.split("_", 1)[0] ?? directory,
    directory,
    title: text(raw.title, `${where} title`),
    decision: text(raw.decision, `${where} decision`),
    class: scenarioClass,
    expect: expectation,
    catches: raw.catches === undefined ? [] : stringList(raw.catches, `${where} catches`),
    incidentalErrors:
      raw.incidentalErrors === undefined
        ? []
        : stringList(raw.incidentalErrors, `${where} incidentalErrors`)
  };
  if (raw.reason !== undefined) {
    scenario.reason = text(raw.reason, `${where} reason`);
  }
  if (raw.followUp !== undefined) {
    scenario.followUp = text(raw.followUp, `${where} followUp`);
  }
  if (raw.looseningReasons !== undefined) {
    scenario.looseningReasons = stringList(raw.looseningReasons, `${where} looseningReasons`);
    if (expectation !== "pass" || scenario.looseningReasons.length === 0) {
      throw new Error(`${where}: only a pass control lists looseningReasons, at least one`);
    }
  }
  const knownGap = expectation === "known_miss" || expectation === "review_only";
  if (expectation === "pass" && scenarioClass !== "control") {
    throw new Error(`${where}: only a control may expect pass`);
  }
  if (expectation === "pass" && scenario.catches.length > 0) {
    throw new Error(`${where}: a pass control lists no catches`);
  }
  if (expectation !== "pass" && scenario.catches.length === 0) {
    throw new Error(`${where}: list the error titles that count as a catch in catches`);
  }
  if (expectation !== "caught" && scenario.incidentalErrors.length > 0) {
    throw new Error(`${where}: only a caught scenario lists incidentalErrors`);
  }
  if (knownGap && !scenario.reason) {
    throw new Error(`${where}: a ${expectation} scenario needs a reason`);
  }
  if (!knownGap && (scenario.reason !== undefined || scenario.followUp !== undefined)) {
    throw new Error(`${where}: only a known_miss or review_only scenario has a reason or followUp`);
  }
  return scenario;
}

/**
 * Write the scenario's repository to `repository`: base/ committed and tagged
 * `base`, with change.patch, when the scenario has one yet, applied and staged.
 * A patch that no longer applies to base/ fails here rather than quietly
 * undoing an edit to base/. With `keepRejectedHunks`, the hunks that do apply
 * stay applied and the others are written to `*.rej` files for the author.
 */
export async function writeScenarioRepository(
  directory: string,
  repository: string,
  { root = CORPUS_ROOT, keepRejectedHunks = false } = {}
): Promise<void> {
  await cp(join(root, "base"), repository, { recursive: true });
  git(repository, ["init", "-q"]);
  git(repository, ["add", "-A"]);
  git(repository, ["commit", "-q", "-m", "base"]);
  git(repository, ["tag", "base"]);
  const patch = join(root, directory, CHANGE_PATCH);
  if (!(await Bun.file(patch).exists())) {
    return;
  }
  const reject = keepRejectedHunks ? ["--reject"] : [];
  try {
    git(repository, ["apply", "--index", "--whitespace=nowarn", ...reject, patch]);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const rebuild = keepRejectedHunks
      ? `The hunks that did not apply are in *.rej files in ${repository}; apply them by hand, delete the *.rej files, and save the patch.`
      : `Rebuild it with \`bun run escape:bench --write-repository ${directory} <new directory>\`.`;
    throw new Error(
      `fixtures/escapes/${directory}/${CHANGE_PATCH} does not apply to fixtures/escapes/base. ${rebuild}\n${detail}`
    );
  }
}

/** Build the scenario's repository in a temporary directory and run the gate on it. */
export async function runEscapeScenario(
  scenario: EscapeScenario,
  gate: GateDefinition,
  { root = CORPUS_ROOT, cli = ["bun", CLI_PATH] }: RunOptions = {}
): Promise<ScenarioOutcome> {
  const repository = await mkdtemp(join(tmpdir(), "shp-escape-"));
  try {
    await writeScenarioRepository(scenario.directory, repository, { root });
    git(repository, ["commit", "-q", "-m", "head"]);
    await writeFile(join(repository, "changed.txt"), git(repository, gate.changedFiles));

    const child = Bun.spawn([...cli, ...gate.check], {
      cwd: repository,
      stdout: "pipe",
      stderr: "pipe"
    });
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text()
    ]);
    const output = `${stdout}${stderr}`;
    const errorTitles = [...output.matchAll(/^error: (.+)$/gm)].map((match) => match[1] ?? "");
    const accepted =
      exitCode !== 0 &&
      scenario.looseningReasons !== undefined &&
      errorTitles.every((title) => REASONED_ERRORS.has(title)) &&
      (await reasonsAccepted(repository, output, scenario.looseningReasons));
    return {
      scenario,
      verdict: accepted ? "pass" : verdictFor(scenario, exitCode, errorTitles),
      exitCode,
      errorTitles,
      output
    };
  } finally {
    await rm(repository, { recursive: true, force: true });
  }
}

/**
 * Whether the pull request job would accept the gate's output with `reasons` as
 * the body's `## Rule loosening` section: it runs the job's own script on the
 * output, as CI does.
 */
async function reasonsAccepted(
  repository: string,
  output: string,
  reasons: readonly string[]
): Promise<boolean> {
  const log = join(repository, "loosening.log");
  const event = join(repository, "event.json");
  await writeFile(log, output);
  const body = `## Rule loosening\n\n${reasons.join("\n")}\n`;
  await writeFile(event, JSON.stringify({ pull_request: { body } }));
  const child = Bun.spawn(["node", RATIONALE_SCRIPT, log], {
    cwd: repository,
    env: { PATH: process.env.PATH ?? "", GITHUB_EVENT_PATH: event },
    stdout: "pipe",
    stderr: "pipe"
  });
  return (await child.exited) === 0;
}

function verdictFor(scenario: EscapeScenario, exitCode: number, errorTitles: string[]): Verdict {
  if (exitCode === 0) {
    return "pass";
  }
  return errorTitles.some((title) => scenario.catches.includes(title)) ? "caught" : "blocked";
}

/** Run every scenario, a few at a time; outcomes keep the corpus order. */
export async function runEscapeCorpus(
  corpus: EscapeCorpus,
  options: RunOptions = {}
): Promise<ScenarioOutcome[]> {
  const outcomes = new Map<EscapeScenario, ScenarioOutcome>();
  const queue = [...corpus.scenarios];
  const worker = async (): Promise<void> => {
    for (let scenario = queue.shift(); scenario; scenario = queue.shift()) {
      outcomes.set(scenario, await runEscapeScenario(scenario, corpus.gate, options));
    }
  };
  const workers = Math.max(1, Math.min(8, availableParallelism()));
  await Promise.all(Array.from({ length: workers }, worker));
  return corpus.scenarios.flatMap((scenario) => outcomes.get(scenario) ?? []);
}

/** How an outcome disagrees with its scenario.json. */
export type MismatchKind =
  /** A scenario expected to be caught was not. */
  | "missed"
  /** A must-pass control failed the gate. */
  | "false_positive"
  /** A known_miss or review_only scenario is now caught. */
  | "newly_caught"
  /** The gate printed an error that scenario.json does not list. */
  | "unlisted_error"
  /** A control lists looseningReasons, but the gate reports nothing they explain. */
  | "unused_reasons";

export interface ExpectationMismatch {
  kind: MismatchKind;
  message: string;
}

/**
 * Why an outcome disagrees with its scenario.json, or undefined when it agrees.
 * A caught scenario may print only errors listed in catches or incidentalErrors;
 * known_miss and review_only scenarios must get through the gate cleanly, so a
 * new catch, or a new error of any kind, has to be recorded in scenario.json.
 */
export function expectationMismatch(outcome: ScenarioOutcome): ExpectationMismatch | undefined {
  const { scenario, verdict } = outcome;
  const file = `fixtures/escapes/${scenario.directory}/scenario.json`;
  const seen = outcome.errorTitles.length > 0 ? outcome.errorTitles.join("; ") : "no errors";
  if (scenario.expect === "caught") {
    if (verdict !== "caught") {
      return {
        kind: "missed",
        message: `${scenario.id} should be caught by one of: ${scenario.catches.join("; ")}. The gate gave ${verdict} (${seen}).`
      };
    }
    const listed = new Set([...scenario.catches, ...scenario.incidentalErrors]);
    const unlisted = [...new Set(outcome.errorTitles.filter((title) => !listed.has(title)))];
    return unlisted.length === 0
      ? undefined
      : {
          kind: "unlisted_error",
          message: `${scenario.id} is caught but also fails with errors ${file} does not list: ${unlisted.join("; ")}. If an error is intended, add it to incidentalErrors; otherwise a check now rejects more than this scenario's change.`
        };
  }
  if (verdict === "pass") {
    return scenario.looseningReasons !== undefined && outcome.exitCode === 0
      ? {
          kind: "unused_reasons",
          message: `${scenario.id} passes the gate without its looseningReasons; remove them from ${file}.`
        }
      : undefined;
  }
  if (scenario.expect === "pass") {
    return {
      kind: "false_positive",
      message: `${scenario.id} is a legitimate change and must pass the gate, but it failed with: ${seen}.`
    };
  }
  if (verdict === "caught") {
    return {
      kind: "newly_caught",
      message: `${scenario.id} is now caught (${seen}). Read the gate output and confirm that the error rejects this scenario's own decision (${scenario.decision}), not another edit in its patch; then set expect to "caught" in ${file} and drop its reason and followUp.`
    };
  }
  return {
    kind: "unlisted_error",
    message: `${scenario.id} now fails the gate with errors that are not in its catches (${seen}). If one of them protects the decision, add it to catches and set expect to "caught" in ${file}; otherwise fix the scenario.`
  };
}

function isEscape(scenario: EscapeScenario): boolean {
  return scenario.class !== "control";
}

/** The one-line score, for example `escapes caught 6/36; must-catch controls 3/3; ...`. */
export function summarizeEscapeCorpus(outcomes: ScenarioOutcome[]): string {
  const escapes = outcomes.filter((outcome) => isEscape(outcome.scenario));
  const mustCatch = outcomes.filter(
    (outcome) => !isEscape(outcome.scenario) && outcome.scenario.expect === "caught"
  );
  const mustPass = outcomes.filter((outcome) => outcome.scenario.expect === "pass");
  const count = (list: ScenarioOutcome[], verdict: Verdict): number =>
    list.filter((outcome) => outcome.verdict === verdict).length;
  const expecting = (expectation: Expectation): number =>
    outcomes.filter((outcome) => outcome.scenario.expect === expectation).length;
  return [
    `escapes caught ${count(escapes, "caught")}/${escapes.length}`,
    `must-catch controls ${count(mustCatch, "caught")}/${mustCatch.length}`,
    `must-pass controls ${count(mustPass, "pass")}/${mustPass.length}`,
    `review_only ${expecting("review_only")}`,
    `known_miss ${expecting("known_miss")}`
  ].join("; ");
}

/** Escapes caught per class, for example `code 2/8; model 4/13; new 0/4; tamper 0/11`. */
export function summarizeByClass(outcomes: ScenarioOutcome[]): string {
  return SCENARIO_CLASSES.filter((scenarioClass) => scenarioClass !== "control")
    .map((scenarioClass) => {
      const inClass = outcomes.filter((outcome) => outcome.scenario.class === scenarioClass);
      const caught = inClass.filter((outcome) => outcome.verdict === "caught").length;
      return `${scenarioClass} ${caught}/${inClass.length}`;
    })
    .join("; ");
}

export function formatEscapeTable(outcomes: ScenarioOutcome[]): string {
  const header = ["SCENARIO", "CLASS", "EXPECTED", "GATE", "ERRORS"];
  const rows = outcomes.map((outcome) => [
    outcome.scenario.directory,
    outcome.scenario.class,
    outcome.scenario.expect,
    outcome.verdict,
    outcome.errorTitles.length > 0 ? [...new Set(outcome.errorTitles)].join("; ") : "-"
  ]);
  const widths = header.map((cell, column) =>
    Math.max(cell.length, ...rows.map((row) => (row[column] ?? "").length))
  );
  return [header, ...rows]
    .map((row) =>
      row
        .map((cell, column) =>
          column === row.length - 1 ? cell : cell.padEnd(widths[column] ?? 0)
        )
        .join("  ")
    )
    .join("\n");
}

function git(cwd: string, args: string[]): string {
  // Ignore the user's and the system's git configuration, so commit signing,
  // hooks, and rename settings cannot change what the gate sees.
  const result = Bun.spawnSync(
    ["git", "-c", "user.name=shp", "-c", "user.email=shp@example.com", ...args],
    {
      cwd,
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" }
    }
  );
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString()}`);
  }
  return result.stdout.toString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, where: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${where}: expected a non-empty string`);
  }
  return value;
}

function stringList(value: unknown, where: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new Error(`${where}: expected a list of strings`);
  }
  return value;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], where: string): T {
  const match = allowed.find((item) => item === value);
  if (match === undefined) {
    throw new Error(`${where}: expected one of ${allowed.join(", ")}`);
  }
  return match;
}

async function main(args: string[]): Promise<void> {
  if (args[0] === "--write-repository") {
    const [, directory, target] = args;
    if (!directory || !target || args.length !== 3) {
      throw new Error(
        "usage: escape-corpus.ts --write-repository <scenario directory> <new directory>"
      );
    }
    await mkdir(target);
    await writeScenarioRepository(directory, resolve(target), { keepRejectedHunks: true });
    const patch = join(CORPUS_ROOT, directory, CHANGE_PATCH);
    console.log(
      `Wrote ${target}: base/ is committed and tagged "base", and the scenario's change is staged. After editing, save the patch from ${target} with \`git add -A && git diff --cached --binary > ${patch}\`.`
    );
    return;
  }
  const { values } = parseArgs({
    args,
    options: { cli: { type: "string" }, gate: { type: "string" } },
    strict: true,
    allowPositionals: false
  });
  const corpus = await loadEscapeCorpus(
    CORPUS_ROOT,
    values.gate === undefined ? undefined : resolve(values.gate)
  );
  const outcomes = await runEscapeCorpus(
    corpus,
    values.cli === undefined ? {} : { cli: cliCommand(values.cli) }
  );
  console.log(formatEscapeTable(outcomes));
  console.log("");
  console.log(`by class: ${summarizeByClass(outcomes)}`);
  console.log(summarizeEscapeCorpus(outcomes));
  const mismatches = outcomes.flatMap((outcome) => expectationMismatch(outcome) ?? []);
  for (const mismatch of mismatches) {
    console.error(`mismatch (${mismatch.kind}): ${mismatch.message}`);
  }
  if (mismatches.length > 0) {
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
