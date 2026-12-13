import {
  checkShapeFiles,
  checkShapeModules,
  formatDiagnostics,
  parseShapeModule,
  type CheckModuleInput
} from "@shape/shp-checker";
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// CLI contract matrix and CLI/library semantic parity (behavioural area #60).
//
// Anchors (packages/shp-checker/TESTING.md, "Vision-anchored" convention):
//   - shape/tooling.shape memory CliCommandDispatchOrder, which protects shape
//     CommandDispatch and requires a reevaluation on change:
//       "CLI commands must dispatch to the same checker/formatter/helper
//        semantics used by tests ... reject ambiguous output modes before
//        running command work ...".
//   - docs-site/src/content/docs/reference/cli.md "Exit codes":
//       0 = passed, 1 = semantic, coverage, formatting, or similar failure,
//       2 = invalid CLI arguments or unsupported update target.
//
// Like index.test.ts, these tests spawn the source CLI (`cliPath`) with `bun`
// rather than a packaged binary.

const repoRoot = resolve(import.meta.dir, "../../..");
const cliPath = resolve(repoRoot, "packages/shp-cli/src/index.ts");

// `bun test` runs from the repository root, and runCli spawns the CLI with
// cwd === repoRoot, so these relative paths resolve identically in-process and
// in the child. The parity test depends on this to compare output byte for byte
// without rewriting paths.
const NO_CHANGED_FILES_NOTE =
  "note: coverage, bindings, guarded sources and source effects were not checked: no --changed-files\n";
const PASS_FIXTURE = "fixtures/pass/append_only_append/audit.shape";
const FAIL_FIXTURE = "fixtures/fail/append_only_hard_delete/audit.shape";
const UNKNOWN_EFFECTS_FIXTURE = "fixtures/fail/unknown_effects/audit.shape";

// Top-level commands in the cli.md "## Commands" table, whose rows may link
// the name ("[`check`](#shp-check)") or add a subcommand ("graph all" -> "graph").
async function documentedCommands(): Promise<string[]> {
  const doc = await Bun.file(
    resolve(repoRoot, "docs-site/src/content/docs/reference/cli.md")
  ).text();
  const section = doc.split("\n## Commands\n")[1]?.split("\n## ")[0] ?? "";
  const names = [...section.matchAll(/^\| \[?`([a-z][a-z0-9-]*)[ `]/gm)].map(
    (match) => match[1] ?? ""
  );
  return [...new Set(names)].sort();
}

// Command names from the COMMANDS section of `shp --help`.
function helpCommands(help: string): string[] {
  const section = help.split("\nCOMMANDS\n")[1] ?? "";
  return [...section.matchAll(/^ {2}([a-z][a-z0-9-]*) {2,}/gm)]
    .map((match) => match[1] ?? "")
    .sort();
}

async function runCli(
  args: string[],
  executable = cliPath,
  cwd = repoRoot
): Promise<{
  exitCode: number;
  stdout: string;
  stderr: string;
}> {
  const process = Bun.spawn(["bun", executable, ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe"
  });

  const [exitCode, stdout, stderr] = await Promise.all([
    process.exited,
    new Response(process.stdout).text(),
    new Response(process.stderr).text()
  ]);

  return { exitCode, stdout, stderr };
}

describe("shp CLI contract matrix (area #60)", () => {
  // Invariant 1: required flags fail with exit 2 BEFORE doing work, and stderr
  // names the missing input rather than dumping a stack trace.
  test(
    "[locked-intended] missing required flags exit 2 and name the problem " +
      "— anchor: shape/tooling.shape memory CliCommandDispatchOrder " +
      "(reject ambiguous output modes before running command work)",
    async () => {
      // `coverage` requires --changed-files (cli.md usage: `coverage
      // --changed-files changed.txt`). Running it on a real fixture but with no
      // flag must fail on the missing flag, not on the fixture contents.
      const coverage = await runCli(["coverage", PASS_FIXTURE]);
      expect(coverage.exitCode).toBe(2);
      expect(coverage.stdout).toBe("");
      expect(coverage.stderr).toContain("--changed-files");
      // Argument validation, not an exception leak.
      expect(coverage.stderr).not.toContain("at ");
      expect(coverage.stderr).not.toMatch(/Error: .*\n\s+at /);

      // `author` always requires --changed-files.
      const author = await runCli(["author"]);
      expect(author.exitCode).toBe(2);
      expect(author.stdout).toBe("");
      expect(author.stderr).toContain("--changed-files");
      expect(author.stderr).not.toContain("at ");
    }
  );

  // Invariant 2: invalid enum-like values. `graph stats --kind` accepts any
  // value, so its test is a characterization (TESTING.md: current behaviour not
  // yet ratified as ideal, with a reason and follow-up) rather than a locked law.
  // `ast source --language` rejects an unknown value with exit 2.
  test(
    "[characterization] graph stats --kind <unknown> is tolerated (exit 0, " +
      "empty filtered view) rather than rejected " +
      "— anchor: docs-site/src/content/docs/reference/cli.md graph stats --kind KIND",
    async () => {
      // REASON: `--kind` is a free-text relation-kind filter, not a closed enum
      // at the argument layer; an unknown kind simply matches zero hyperedges.
      // FOLLOW-UP (#34/#60): decide whether an unknown relation kind SHOULD be a
      // usage error (exit 2) and, if so, promote this to a [shouldBe]/[locked].
      const unknown = await runCli([
        "graph",
        "stats",
        "--kind",
        "definitely-not-a-relation-kind",
        PASS_FIXTURE
      ]);
      expect(unknown.exitCode).toBe(0);
      expect(unknown.stderr).toBe("");
      // The echoed filter and the zero-edge count show that the value was
      // applied, not silently ignored.
      expect(unknown.stdout).toContain("filter: kind=definitely-not-a-relation-kind");
      expect(unknown.stdout).toContain("hyperedges: 0");

      // Negative control: a valid kind takes the same success path and echoes
      // its own name, so the assertions above test acceptance of the value
      // rather than a constant output string.
      const valid = await runCli(["graph", "stats", "--kind", "calls", PASS_FIXTURE]);
      expect(valid.exitCode).toBe(0);
      expect(valid.stdout).toContain("filter: kind=calls");
      expect(valid.stdout).not.toContain("filter: kind=definitely-not-a-relation-kind");
    }
  );

  test(
    "[locked-intended] ast source --language <unknown> fails as a usage error " +
      "(exit 2, stderr) before parser loading " +
      "— anchor: docs-site/src/content/docs/reference/cli.md ast source --language LANG",
    async () => {
      const unknown = await runCli([
        "ast",
        "source",
        "--language",
        "definitely-not-a-language",
        PASS_FIXTURE
      ]);
      expect(unknown.exitCode).toBe(2);
      expect(unknown.stdout).toBe("");
      expect(unknown.stderr.length).toBeGreaterThan(0);
      expect(unknown.stderr).toContain("definitely-not-a-language");
      expect(unknown.stderr).toContain("unsupported source language");
      expect(unknown.stderr).not.toContain("at ");

      // Negative control: a valid alias on the same subcommand passes argument
      // validation and fails later, on ordinary file loading, before any parser
      // can initialize.
      const alias = await runCli([
        "ast",
        "source",
        "--language",
        "ts",
        "fixtures/missing-source.ts"
      ]);
      expect(alias.exitCode).toBe(2);
      expect(alias.stderr).toContain("failed to read fixtures/missing-source.ts");
      expect(alias.stderr).not.toContain("unsupported source language");
    }
  );

  // Invariant 3: help completeness, driven from the documented command table.
  test(
    "[locked-intended] --help exits 0, writes only stdout, and lists exactly the " +
      "documented commands — anchor: docs-site/src/content/docs/reference/cli.md Commands",
    async () => {
      const help = await runCli(["--help"]);
      expect(help.exitCode).toBe(0);
      expect(help.stderr).toBe("");

      const documented = await documentedCommands();
      expect(documented).toContain("check");
      expect(helpCommands(help.stdout)).toEqual(documented);
    }
  );
});

describe("shp CLI / library semantic parity (area #60)", () => {
  // Invariant 4: `shp check` reports exactly what the library computes.
  //
  // The CLI `check` command (commands/check/impl.ts, through check-runner.ts)
  // calls checkShapeFiles(files, { enforceBindings: true, ... }), writes
  // formatDiagnostics(result) verbatim to stdout on exit 0 or to stderr
  // otherwise, and sets result.exitCode. The library calls below must use the
  // same options and relative paths for the comparison to be exact rather than
  // coincidental.
  test(
    "[locked-intended] check exit code and rendered diagnostics equal the " +
      "library's checkShapeFiles + formatDiagnostics — anchor: shape/tooling.shape " +
      "memory CliCommandDispatchOrder (dispatch to the same checker/formatter semantics)",
    async () => {
      // Passing fixture: exit codes match, and CLI stdout is byte-equal to the
      // library-rendered diagnostics because the CLI adds no prefix or suffix
      // on the success path.
      const passCliResult = await runCli(["check", PASS_FIXTURE]);
      const passLibResult = await checkShapeFiles([PASS_FIXTURE], {
        enforceBindings: true
      });
      const passLibBody = formatDiagnostics(passLibResult);

      expect(passCliResult.exitCode).toBe(passLibResult.exitCode);
      expect(passCliResult.exitCode).toBe(0);
      expect(passCliResult.stdout).toBe(passLibBody);
      expect(passCliResult.stderr).toBe("");

      // Failing fixture: exit codes match, and CLI stderr carries the
      // library-rendered diagnostic body. checkShapeFiles is the independent
      // oracle: the library computes the expected body, not this test.
      const failCliResult = await runCli(["check", FAIL_FIXTURE]);
      const failLibResult = await checkShapeFiles([FAIL_FIXTURE], {
        enforceBindings: true
      });
      const failLibBody = formatDiagnostics(failLibResult);

      expect(failCliResult.exitCode).toBe(failLibResult.exitCode);
      expect(failCliResult.exitCode).toBe(1);
      expect(failCliResult.stdout).toBe("");
      // Negative control for parity: a CLI that rendered diagnostics through
      // its own path would fail this containment check. The body is a full
      // multi-line causal chain, so the check cannot pass vacuously.
      expect(failLibBody.length).toBeGreaterThan(0);
      expect(failCliResult.stderr).toContain(failLibBody.trimEnd());

      // The two fixtures render differently, so the parity assertions do not
      // compare one constant rendering with itself.
      expect(passLibResult.exitCode).not.toBe(failLibResult.exitCode);
      expect(passLibBody).not.toBe(failLibBody);
    }
  );

  test(
    "[locked-intended] draft validation only softens unknown effects " +
      "— anchor: docs-site/src/content/docs/reference/cli.md Draft validation",
    async () => {
      const strict = await runCli(["check", UNKNOWN_EFFECTS_FIXTURE]);
      expect(strict.exitCode).toBe(1);
      expect(strict.stdout).toBe("");
      expect(strict.stderr).toContain("error: unknown effects");

      const draft = await runCli(["check", "--allow-unknown-effects", UNKNOWN_EFFECTS_FIXTURE]);
      expect(draft.exitCode).toBe(0);
      expect(draft.stderr).toBe("");
      expect(draft.stdout).toContain("warning: unknown effects");
      expect(draft.stdout).toContain("Shape check passed with warnings.");

      const forbidden = await runCli(["check", "--allow-unknown-effects", FAIL_FIXTURE]);
      expect(forbidden.exitCode).toBe(1);
      expect(forbidden.stdout).toBe("");
      expect(forbidden.stderr).toContain("error: forbidden effect");
    }
  );
});

describe("shp check --check-loosening / library parity over fixtures/loosening", () => {
  // Invariant: `shp check --base-model ../base --check-loosening` run in a
  // fixture's head directory reports exactly what checkShapeModules computes for
  // the same head and base files at the same repository paths. The library is
  // the oracle; the CLI adds only the base loading and the flag.
  const fixturesDir = resolve(repoRoot, "fixtures/loosening");
  const fixtures = [...new Bun.Glob("*/head/shape/*.shape").scanSync({ cwd: fixturesDir })]
    .map((path) => path.split("/")[0] ?? "")
    .filter((name, index, names) => names.indexOf(name) === index)
    .sort();

  async function modulesAt(directory: string): Promise<CheckModuleInput[]> {
    const paths = [...new Bun.Glob("shape/**/*.shape").scanSync({ cwd: directory })].sort();
    return Promise.all(
      paths.map(async (filePath) => {
        const parsed = parseShapeModule(await Bun.file(join(directory, filePath)).text(), filePath);
        if (!parsed.ok) {
          throw new Error(`fixture ${directory}/${filePath} does not parse`);
        }
        const origin = filePath.startsWith("shape/generated/ast/") ? "generated_ast" : "authored";
        return { module: parsed.module, filePath, origin } satisfies CheckModuleInput;
      })
    );
  }

  test("the fixture set holds cases that are reported and cases that are not", () => {
    expect(fixtures).toContain("trait_removed_from_resource");
    expect(fixtures).toContain("unused_rule_removed");
  });

  for (const fixture of fixtures) {
    test(
      `[locked-intended] ${fixture}: CLI output equals the library's ` +
        "— anchor: docs-site/src/content/docs/reference/cli.md Rule loosening and decision edits",
      async () => {
        const directory = join(fixturesDir, fixture);
        const changedList = Bun.file(join(directory, "changed-files.txt"));
        const changedFiles = (await changedList.exists())
          ? (await changedList.text()).split("\n").filter((line) => line.trim().length > 0)
          : undefined;
        const cli = await runCli(
          [
            "check",
            "--base-model",
            "../base",
            "--check-loosening",
            ...(changedFiles ? ["--changed-files", "../changed-files.txt"] : [])
          ],
          cliPath,
          join(directory, "head")
        );
        const library = checkShapeModules(await modulesAt(join(directory, "head")), {
          baseModules: await modulesAt(join(directory, "base")),
          changedFiles,
          checkLoosening: true,
          // The CLI treats a listed path that is missing from the head as deleted.
          deletedFiles: changedFiles?.filter((path) => !existsSync(join(directory, "head", path))),
          enforceBindings: true,
          repoRoot: join(directory, "head")
        });

        // Without a changed-file list the CLI also notes, on stderr, what it skipped.
        const note = changedFiles === undefined ? NO_CHANGED_FILES_NOTE : "";
        expect(cli.exitCode).toBe(library.exitCode);
        expect(cli.exitCode === 0 ? cli.stdout : cli.stderr).toBe(
          cli.exitCode === 0 ? formatDiagnostics(library) : `${note}${formatDiagnostics(library)}`
        );
        if (cli.exitCode === 0) {
          expect(cli.stderr).toBe(note);
        }
      }
    );
  }
});

describe("shp inspect decisions", () => {
  const feed = (reasons: string) => `module feed

resource PrivateDraft

component Feed {
  fn buildFeed
    effects complete {
    }
}

rule no_feed_to_drafts {
  forbid path Feed -> PrivateDraft over calls or provides
}
${reasons}`;

  const reasons = `
rationale DraftsStayPrivate : PrivacyDecision<rule no_feed_to_drafts> {
  applies_to rule no_feed_to_drafts
  why Privacy
  summary "Readers must never see another author's unpublished drafts."
  who {
    owner FeedTeam
  }
  enforced_by test("src/feed/feed-hides-drafts.test.ts")
}

reevaluation DraftsStayPrivateRechecked {
  satisfies rationale DraftsStayPrivate
  outcome Confirmed
  summary "The feed still reads only published stories."
  reviewer FeedTeam
  decided_on "2026-09-28"
  evidence test("src/feed/feed.test.ts")
}
`;

  async function inspect(source: string): Promise<Record<string, unknown>> {
    const directory = await mkdtemp(join(tmpdir(), "shp-inspect-decisions-"));
    try {
      await writeFile(join(directory, "feed.shape"), source);
      const result = await runCli(["inspect", "--json", "feed.shape"], cliPath, directory);
      expect(result.exitCode).toBe(0);
      const parsed: unknown = JSON.parse(result.stdout);
      if (typeof parsed !== "object" || parsed === null) {
        throw new Error(`inspect printed ${result.stdout}`);
      }
      return Object.fromEntries(Object.entries(parsed));
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  test(
    "[locked-intended] inspect --json lists rationales and reevaluations with their text, " +
      "keeping schemaVersion 1 — anchor: docs-site/src/content/docs/reference/cli.md shp inspect",
    async () => {
      const inspection = await inspect(feed(reasons));
      expect(inspection.schemaVersion).toBe(1);
      expect(inspection.rationales).toEqual([
        {
          id: "feed::DraftsStayPrivate",
          name: "DraftsStayPrivate",
          module: "feed",
          file: "feed.shape",
          origin: "authored",
          contextType: "PrivacyDecision",
          target: { kind: "rule", id: "feed::no_feed_to_drafts" },
          appliesTo: { kind: "rule", id: "feed::no_feed_to_drafts" },
          why: "Privacy",
          summary: "Readers must never see another author's unpublished drafts.",
          owner: "FeedTeam",
          protects: [],
          guards: [],
          forbiddenTransforms: [],
          evidence: [],
          enforcedBy: [{ language: "test", path: "src/feed/feed-hides-drafts.test.ts" }]
        }
      ]);
      expect(inspection.reevaluations).toEqual([
        {
          id: "feed::DraftsStayPrivateRechecked",
          name: "DraftsStayPrivateRechecked",
          module: "feed",
          file: "feed.shape",
          origin: "authored",
          satisfies: { kind: "rationale", id: "feed::DraftsStayPrivate" },
          outcome: "Confirmed",
          summary: "The feed still reads only published stories.",
          reviewer: "FeedTeam",
          decidedOn: "2026-09-28",
          evidence: [{ language: "test", path: "src/feed/feed.test.ts" }]
        }
      ]);
      expect(inspection.stats).toMatchObject({ rationales: 1, reevaluations: 1 });

      // Control: the same model without them exports empty arrays.
      const bare = await inspect(feed(""));
      expect(bare.rationales).toEqual([]);
      expect(bare.reevaluations).toEqual([]);
    }
  );
});

// `shp decisions` reads the model from the working directory, so these tests
// run it in the escape corpus base, a small writing-app repository with a
// committed model. The behavioural suite owns what the report lists
// (packages/shp-checker/src/behavioural/path-decisions.test.ts); these tests
// own the command's inputs, exit codes and determinism across processes.
describe("shp decisions", () => {
  const DECISIONS = "docs-site/src/content/docs/reference/cli.md shp decisions";
  const corpusBase = resolve(repoRoot, "fixtures/escapes/base");

  test(`[locked-intended] decisions with neither a path nor --changed-files exits 2 before reading the model — anchor: ${DECISIONS}`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "shp-decisions-usage-"));
    try {
      // No model in this directory: a usage error must win over the model check.
      const result = await runCli(["decisions"], cliPath, directory);
      expect(result.exitCode).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr.trim()).toBe(
        "error: decisions needs at least one path or --changed-files"
      );

      // Control: with a path the same directory reaches the model check,
      // which fails with 1 because no model was read.
      const noModel = await runCli(["decisions", "src/editor/merge.ts"], cliPath, directory);
      expect(noModel.exitCode).toBe(1);
      expect(noModel.stdout).toBe("");
      expect(noModel.stderr).toContain("no Shape files found under shape/");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test(`[locked-intended] decisions given a directory exits 2 instead of reporting silence about files the model governs — anchor: ${DECISIONS}`, async () => {
    for (const directory of ["src/editor", "src/editor/"]) {
      const result = await runCli(["decisions", directory], cliPath, corpusBase);
      expect({ directory, exitCode: result.exitCode, stdout: result.stdout }).toEqual({
        directory,
        exitCode: 2,
        stdout: ""
      });
      expect(result.stderr.trim()).toBe(
        `error: decisions takes file paths, and ${directory} is a directory; list the files under it`
      );
    }

    // Control: a file in that directory is answered.
    const file = await runCli(["decisions", "src/editor/merge.ts"], cliPath, corpusBase);
    expect(file.exitCode).toBe(0);
    expect(file.stdout).toContain("memory MergeRefactorConstraint");
  });

  test(`[locked-intended] decisions reads paths from --changed-files and prints the same bytes whatever the argument order — anchor: ${DECISIONS}`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "shp-decisions-list-"));
    try {
      const list = join(directory, "changed.txt");
      await writeFile(list, "src/feed/feed.ts\nsrc/editor/merge.ts\n");
      const fromList = await runCli(["decisions", "--changed-files", list], cliPath, corpusBase);
      const fromArguments = await runCli(
        ["decisions", "src/editor/merge.ts", "src/feed/feed.ts"],
        cliPath,
        corpusBase
      );
      const mixed = await runCli(
        ["decisions", "--changed-files", list, "src/feed/feed.ts"],
        cliPath,
        corpusBase
      );
      expect(fromList.exitCode).toBe(0);
      expect(fromList.stderr).toBe("");
      expect(fromArguments.stdout).toBe(fromList.stdout);
      expect(mixed.stdout).toBe(fromList.stdout);
      expect(fromList.stdout).toContain(
        "reevaluation required if this path changes: yes, src/editor/merge.ts is the source of fn Editor.mergeAutosaves"
      );

      // Control: a different path set prints a different report.
      const other = await runCli(["decisions", "src/history/purge.ts"], cliPath, corpusBase);
      expect(other.exitCode).toBe(0);
      expect(other.stdout).not.toBe(fromList.stdout);
      expect(other.stdout).toContain("Revision: HardDelete<Revision> (trait AppendOnly)");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test(`[locked-intended] decisions --expand-reachable-rules prints in full a rule that binds the path only through reachability — anchor: ${DECISIONS}`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "shp-decisions-reachable-"));
    try {
      await mkdir(join(directory, "shape"));
      await writeFile(
        join(directory, "shape/feed.shape"),
        `module feed

resource PrivateDraft

component Feed {
}

component Ranker {
}

relation FeedCallsRanker {
  kind calls
  connects Feed -> Ranker
}

implementation RankerImpl {
  paths {
    "src/ranking/**/*.ts"
  }
  conforms_to Ranker
  on_change require shape_update
}

rule no_feed_to_drafts {
  forbid path Feed -> PrivateDraft over calls or provides
}
`
      );
      const clause = "      forbid path Feed -> PrivateDraft over calls or provides";
      const collapsed = await runCli(["decisions", "src/ranking/score.ts"], cliPath, directory);
      expect(collapsed.exitCode).toBe(0);
      expect(collapsed.stdout).toContain("    rule no_feed_to_drafts: no memory or rationale\n");
      expect(collapsed.stdout).not.toContain(clause);

      const expanded = await runCli(
        ["decisions", "--expand-reachable-rules", "src/ranking/score.ts"],
        cliPath,
        directory
      );
      expect(expanded.exitCode).toBe(0);
      expect(expanded.stdout).toContain(`    rule no_feed_to_drafts\n${clause}\n`);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
