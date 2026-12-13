import { describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { extractShapeFences } from "../../../docs-site/scripts/verify-shape-blocks.ts";

const repoRoot = resolve(import.meta.dir, "../../..");
const cliPath = resolve(repoRoot, "packages/shp-cli/src/index.ts");

describe("shp CLI", () => {
  test("[locked-intended] the quickstart reproduces the documented model and source failures — anchor: docs-site/src/content/docs/learn/quickstart.md", async () => {
    const page = await readFile(
      join(repoRoot, "docs-site/src/content/docs/learn/quickstart.md"),
      "utf8"
    );
    const fences = extractShapeFences(page);
    const example = (info: string, fragment: string) => {
      const found = fences.find((block) => block.info === info && block.code.includes(fragment));
      if (!found) throw new Error(`Missing ${info} quickstart example containing ${fragment}`);
      return found.code;
    };
    // Read examples as data. Never execute a shell command or application code from the page.
    const history = example("shape", "component RevisionLog");
    const proposal = example("shape no-verify", "fn purgeOldRevisions");
    const repo = await mkdtemp(join(tmpdir(), "shp-quickstart-"));
    const check = (...flags: string[]) => runCli(["check", ...flags], cliPath, repo);
    try {
      git(repo, ["init", "-q"]);
      await mkdir(join(repo, "shape"));
      await mkdir(join(repo, "src/history"), { recursive: true });
      const model = join(repo, "shape/history.shape");
      await writeFile(model, history);
      await writeFile(
        join(repo, "src/history/log.ts"),
        example("typescript", "function appendRevision")
      );
      git(repo, ["add", "."]);
      git(repo, [
        "-c",
        "user.name=shp",
        "-c",
        "user.email=shp@example.com",
        "commit",
        "-qm",
        "history baseline"
      ]);
      expect((await runCli(["fmt", "--check"], cliPath, repo)).exitCode).toBe(0);
      expect((await check("--since", "HEAD")).exitCode).toBe(0);
      const purge = join(repo, "src/history/purge.ts");
      await writeFile(purge, example("typescript", "function purgeOldRevisions"));
      const changed = await check("--since", "HEAD");
      expect(changed.exitCode).toBe(1);
      expect(changed.stderr).toContain(example("text", "error: forbidden effect in source"));
      expect(changed.stderr).toContain(
        "error: governed source changed without current Shape update"
      );
      const end = history.indexOf("\n}", history.indexOf("component RevisionLog"));
      expect(end).toBeGreaterThan(0);
      await writeFile(
        model,
        history.slice(0, end) + "\n" + proposal.trimEnd() + history.slice(end)
      );
      const declared = await check();
      expect(declared.exitCode).toBe(1);
      expect(declared.stderr).toContain(example("text", "error: forbidden effect\n"));
      await rm(purge);
      await writeFile(model, history);
      expect((await check("--since", "HEAD")).exitCode).toBe(0);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  }, 15000);

  test("[locked-intended] --since compares the merge base to committed, staged, unstaged and untracked code — anchor: docs-site/src/content/docs/guides/ci.md", async () => {
    const repo = await mkdtemp(join(tmpdir(), "shp-change-check-"));
    const commit = (message: string) =>
      git(repo, [
        "-c",
        "user.name=shp",
        "-c",
        "user.email=shp@example.com",
        "commit",
        "-qm",
        message
      ]);
    const write = (path: string, text: string) => writeFile(join(repo, path), text);
    try {
      await mkdir(join(repo, "shape"));
      git(repo, ["init", "-q"]);
      await write(
        "shape/01 résumé.shape",
        'module journal\nresource Journal : AppendOnly { storage postgres.table("journal") }\n'
      );
      await write("shape/02 records.shape", "module records\nresource Record : AppendOnly\n");
      await write("before.ts", 'db.selectFrom("journal");');
      await write(".gitignore", "ignored.ts\n");
      git(repo, ["add", "."]);
      commit("baseline");
      git(repo, ["tag", "base"]);
      const clean = await runCli(["check", "--since", "base"], cliPath, repo);
      expect(clean.exitCode).toBe(0);
      expect(clean.stdout).toContain("Shape check passed.");
      await write("committed.ts", 'db.deleteFrom("journal")');
      git(repo, ["add", "committed.ts"]);
      commit("committed change");
      await write("staged.ts", 'db.deleteFrom("Record")');
      git(repo, ["add", "staged.ts"]);
      await write("before.ts", 'db.deleteFrom("journal")');
      await write("untracked café.ts", 'const table = "journal"; db.deleteFrom(table)');
      await write("ignored.ts", 'db.deleteFrom("journal")');
      const actual = await runCli(["check", "--since", "base"], cliPath, repo);
      expect(actual.exitCode).toBe(1);
      expect(
        [...actual.stderr.matchAll(/^This change touches (.+?), which performs/gm)].map(
          (match) => match[1]
        )
      ).toEqual(["before.ts", "committed.ts", "staged.ts", "untracked café.ts"]);
      expect(await Bun.file(join(repo, "changed.txt")).exists()).toBe(false);
      await write("changed.txt", "before.ts\ncommitted.ts\nstaged.ts\nuntracked café.ts\n");
      const explicit = await runCli(
        [
          "check",
          "--base-ref",
          "base",
          "--changed-files",
          "changed.txt",
          "--check-cited-paths",
          "--check-source-effects",
          "--check-source-relations",
          "--check-loosening"
        ],
        cliPath,
        repo
      );
      expect(actual).toEqual(explicit);
      await write("shape/02 records.shape", "module records\nresource Record\n");
      const loosened = await runCli(["check", "--since", "base"], cliPath, repo);
      expect(loosened.exitCode).toBe(1);
      expect(loosened.stderr).toContain("error: rule loosening");
      expect(loosened.stderr).toContain("staged.ts");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  }, 15000);

  test("[locked-intended] --since reports a skipped parse and refuses to silently narrow the repository boundary — anchor: docs-site/src/content/docs/guides/ci.md", async () => {
    const directory = await mkdtemp(join(tmpdir(), "shp-boundary-"));
    const repo = join(directory, "project");
    try {
      await mkdir(join(repo, "shape"), { recursive: true });
      git(repo, ["init", "-q"]);
      await writeFile(join(repo, "shape/service.shape"), "module service\nresource Book\n");
      git(repo, ["add", "."]);
      git(repo, [
        "-c",
        "user.name=shp",
        "-c",
        "user.email=shp@example.com",
        "commit",
        "-qm",
        "baseline"
      ]);
      const nested = await runCli(["check", "--since", "HEAD"], cliPath, join(repo, "shape"));
      expect(nested.exitCode).toBe(2);
      expect(nested.stderr).toContain("root of the Git repository");
      await writeFile(join(repo, "invalid.ts"), "function broken(");
      const warning = await runCli(["check", "--since", "HEAD"], cliPath, repo);
      expect(warning.stderr).toContain("invalid.ts:1: syntax error");
      expect(warning.exitCode).toBe(0);
      if (process.platform !== "win32") {
        await writeFile(join(directory, "external.ts"), "external");
        await symlink("../external.ts", join(repo, "link.ts"));
        const link = await runCli(["check", "--since", "HEAD"], cliPath, repo);
        expect(link.exitCode).toBe(2);
        expect(link.stderr).toContain("cannot read link.ts outside the Git repository");
        expect(link.stdout).toBe("");
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 15000);

  test("[locked-intended] --since rejects narrowed checks and source relations require a change list — anchor: docs-site/src/content/docs/reference/cli.md", async () => {
    for (const args of [
      ["--changed-files", "missing"],
      ["--base-ref", "HEAD"],
      ["--base-model", "."],
      ["--allow-unknown-effects"],
      ["--no-check-cited-paths"],
      ["--no-check-source-effects"],
      ["--no-check-source-relations"],
      ["--no-check-loosening"],
      ["shape/tooling.shape"]
    ]) {
      const result = await runCli(["check", "--since", "HEAD", ...args]);
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("error: --since");
      expect(result.stdout).toBe("");
    }
    const missing = await runCli(["check", "--check-source-relations"]);
    expect(missing.exitCode).toBe(2);
    expect(missing.stderr).toContain("--check-source-relations needs --changed-files");
  }, 15000);

  test("checks default shape files", async () => {
    const result = await runCli(["check"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Shape check passed");
    expect(result.stderr).toBe("");
  });

  test("exports a deterministic JSON inspection from recursive default discovery", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "shp-inspect-test-"));
    const shapeFile = join(projectRoot, "shape", "nested", "system.shape");
    try {
      await mkdir(join(projectRoot, "shape", "nested"), { recursive: true });
      await writeFile(
        shapeFile,
        `module demo

resource Record

component Reader {
  grants Read<Record>
  fn load
    effects complete {
      Read<Record>
    }
}

relation ReaderProvidesRecord {
  kind provides
  connects Reader -> Record
}
`
      );

      const discovered = await runCli(["inspect", "--json"], cliPath, projectRoot);
      const explicit = await runCli(["inspect", "--json", shapeFile], cliPath, projectRoot);

      expect(discovered.exitCode).toBe(0);
      expect(discovered.stderr).toBe("");
      expect(discovered.stdout).toBe(explicit.stdout);
      const inspection: unknown = JSON.parse(discovered.stdout);
      expect(inspection).toMatchObject({
        schemaVersion: 1,
        shapeVersion: (await readCliManifest()).version,
        documents: [
          {
            file: "shape/nested/system.shape",
            module: "demo",
            imports: []
          }
        ],
        stats: {
          documents: 1,
          modules: 1,
          resources: 1,
          components: 1,
          functions: 1,
          effects: 1,
          relations: 1
        }
      });
      expect(discovered.stdout).not.toContain("generatedAt");
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  test("requires the explicit inspect JSON output mode", async () => {
    const result = await runCli(["inspect"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("`shp inspect` requires --json");
    expect(result.stdout).toBe("");
  });

  test("loads a vendored domain pack for check, format, and explain", async () => {
    const projectRoot = resolve(repoRoot, "fixtures/projects/domain-pack-consumer");
    const [checkResult, formatResult, explainResult] = await Promise.all([
      runCli(["check"], cliPath, projectRoot),
      runCli(["fmt", "--check"], cliPath, projectRoot),
      runCli(["explain", "CheckoutAudit"], cliPath, projectRoot)
    ]);

    expect(checkResult.exitCode).toBe(0);
    expect(checkResult.stdout).toContain("Shape check passed");
    expect(checkResult.stderr).toBe("");

    expect(formatResult.exitCode).toBe(0);
    expect(formatResult.stdout).toContain("Shape format check passed");
    expect(formatResult.stderr).toBe("");

    expect(explainResult.exitCode).toBe(0);
    expect(explainResult.stdout).toContain("CheckoutAudit");
    expect(explainResult.stdout).toContain("domain.audit.v1::DurableAudit");
    expect(explainResult.stderr).toBe("");
  });

  test("evaluates an unimported pack rule during default discovery", async () => {
    const projectRoot = resolve(repoRoot, "fixtures/projects/domain-pack-global-rule");
    const [defaultResult, projectOnlyResult] = await Promise.all([
      runCli(["check"], cliPath, projectRoot),
      runCli(["check", "shape/project.shape"], cliPath, projectRoot)
    ]);

    expect(defaultResult.exitCode).toBe(1);
    expect(defaultResult.stderr).toContain("error: forbidden hypercycle");
    expect(defaultResult.stderr).toContain("rule no_call_cycles");

    expect(projectOnlyResult.exitCode).toBe(0);
    expect(projectOnlyResult.stdout).toContain("Shape check passed");
    expect(projectOnlyResult.stderr).toBe("");
  });

  test("rejects unknown options without a stack trace", async () => {
    const result = await runCli(["check", "--not-a-real-option"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--not-a-real-option");
    expect(result.stderr).toContain("No flag registered");
    expect(result.stderr).not.toContain("ArgumentScannerError");
    expect(result.stdout).toBe("");
  });

  test("reports missing changed-file lists without a stack trace", async () => {
    const result = await runCli([
      "coverage",
      "--changed-files",
      "fixtures/missing-changed-files.txt",
      "fixtures/pass/append_only_append/audit.shape"
    ]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("error: failed to read fixtures/missing-changed-files.txt");
    expect(result.stderr).not.toContain("readChangedFiles");
    expect(result.stdout).toBe("");
  });

  test("runs coverage with changed-file input", async () => {
    const result = await runCli([
      "coverage",
      "--changed-files",
      "fixtures/changed/audit_purge.txt",
      "fixtures/fail/missing_shape_update/audit.shape"
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("governed source changed without current Shape update");
    expect(result.stderr).toContain("src/audit/purge.ts");
    expect(result.stdout).toBe("");
  });

  test("does not enforce bindings during coverage-only runs", async () => {
    const result = await runCli([
      "coverage",
      "--changed-files",
      "fixtures/changed/audit_store_with_shape.txt",
      "fixtures/pass/coverage_binding_only/audit.shape"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Shape check passed");
    expect(result.stderr).toBe("");
  });

  test("enforces bindings during changed-file checks", async () => {
    const result = await runCli([
      "check",
      "--changed-files",
      "fixtures/changed/audit_store_with_shape.txt",
      "fixtures/pass/coverage_binding_only/audit.shape"
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("bound docs change missing");
    expect(result.stderr).toContain("AuditDocs");
    expect(result.stdout).toBe("");
  });

  test("compares attestations against a base model read from git or a directory", async () => {
    const repo = await mkdtemp(join(tmpdir(), "shp-base-model-test-"));
    const baseDir = await mkdtemp(join(tmpdir(), "shp-base-model-dir-"));
    try {
      const fixture = await readFile(
        resolve(repoRoot, "fixtures/fail/missing_shape_update/audit.shape"),
        "utf8"
      );
      const attested = `${fixture}\nattest no_shape_change {\n  source ts("src/audit/purge.ts")\n  reason "Reviewed in an earlier change."\n}\n`;
      await mkdir(join(repo, "shape"));
      await mkdir(join(repo, "src/audit"), { recursive: true });
      await writeFile(join(repo, "shape/audit.shape"), attested);
      await writeFile(join(repo, "src/audit/purge.ts"), "export const purge = 1;\n");
      await mkdir(join(baseDir, "shape"));
      await writeFile(join(baseDir, "shape/audit.shape"), attested);
      git(repo, ["init", "-q"]);
      git(repo, ["add", "."]);
      git(repo, [
        "-c",
        "user.name=shp",
        "-c",
        "user.email=shp@example.com",
        "commit",
        "-qm",
        "base"
      ]);

      // The later change edits the governed source and moves the model to a new
      // .shape file, but only carries the earlier attestation over. Naming just
      // the new file must still find the attestation in the base's old file.
      await writeFile(join(repo, "src/audit/purge.ts"), "export const purge = 2;\n");
      await rm(join(repo, "shape/audit.shape"));
      await writeFile(join(repo, "shape/moved.shape"), `${attested}\nresource AuditExport\n`);
      await writeFile(
        join(repo, "changed.txt"),
        "src/audit/purge.ts\nshape/audit.shape\nshape/moved.shape\n"
      );

      for (const files of [[], ["shape/moved.shape"]]) {
        const fallback = await runCli(
          ["check", "--changed-files", "changed.txt", ...files],
          cliPath,
          repo
        );
        expect(fallback.exitCode).toBe(0);

        for (const baseFlags of [
          ["--base-ref", "HEAD"],
          ["--base-model", baseDir]
        ]) {
          const result = await runCli(
            ["check", "--changed-files", "changed.txt", ...baseFlags, ...files],
            cliPath,
            repo
          );
          expect(result.exitCode).toBe(1);
          expect(result.stderr).toContain("governed source changed without current Shape update");
          expect(result.stderr).toContain("warning: stale attestation");
        }
      }

      // A directory without the repository layout would otherwise be an empty base.
      const misplaced = await runCli(
        ["check", "--changed-files", "changed.txt", "--base-model", join(baseDir, "shape")],
        cliPath,
        repo
      );
      expect(misplaced.exitCode).toBe(2);
      expect(misplaced.stderr).toContain("holds no .shape files at their repository paths");
    } finally {
      await rm(repo, { recursive: true, force: true });
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test("prunes only attestations that are unchanged from the base model", async () => {
    const repo = await mkdtemp(join(tmpdir(), "shp-attest-prune-test-"));
    try {
      const fixture = await readFile(
        resolve(repoRoot, "fixtures/fail/missing_shape_update/audit.shape"),
        "utf8"
      );
      // CRLF endings and a change block check that prune finds stale attestations
      // wherever they are and keeps every other byte.
      const crlf = (text: string): string => text.replace(/\r?\n/g, "\r\n");
      const earlier = `attest no_shape_change {\n  source ts("src/audit/purge.ts")\n  reason "Reviewed in an earlier change."\n}\n`;
      const fresh = `attest no_shape_change {\n  source ts("src/audit/store.ts")\n  reason "Reviewed for this change."\n}\n`;
      const proposal = (entries: string): string =>
        `change Proposal {\n  add resource AuditArchive\n${entries}}\n`;
      const proposed = `  add attest no_shape_change {\n    source ts("src/audit/archive.ts")\n    reason "Proposed with the archive."\n  }\n`;
      const base = `${fixture}\n${earlier}\n${proposal(proposed)}`;
      await mkdir(join(repo, "shape"));
      await writeFile(join(repo, "shape/audit.shape"), crlf(base));
      git(repo, ["init", "-q"]);
      git(repo, ["add", "."]);
      git(repo, [
        "-c",
        "user.name=shp",
        "-c",
        "user.email=shp@example.com",
        "commit",
        "-qm",
        "base"
      ]);
      await writeFile(join(repo, "shape/audit.shape"), crlf(`${base}\n${fresh}`));

      const pruned = await runCli(["attest", "prune", "--base-ref", "HEAD"], cliPath, repo);
      expect(pruned.exitCode).toBe(0);
      expect(pruned.stdout).toBe("Removed 2 stale attestation(s) from 1 file(s).\n");
      expect(await readFile(join(repo, "shape/audit.shape"), "utf8")).toBe(
        crlf(`${fixture}\n${proposal("")}\n${fresh}`)
      );

      const again = await runCli(["attest", "prune", "--base-ref", "HEAD"], cliPath, repo);
      expect(again.stdout).toBe("No stale attestations.\n");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("checks that cited paths exist in the git repository", async () => {
    const repo = await mkdtemp(join(tmpdir(), "shp-cited-paths-test-"));
    try {
      await mkdir(join(repo, "shape"));
      await mkdir(join(repo, "src"));
      await writeFile(
        join(repo, "shape/docs.shape"),
        [
          "module docs_cited",
          "",
          "resource Page",
          "",
          "component Docs {",
          "  owns Page",
          "  grants Read<Page>",
          "  fn verify",
          `    source ts("src/committed.ts#verify")`,
          "    effects complete {",
          "      Read<Page>",
          `        evidence ts("src/untracked.ts")`,
          "      Read<Page>",
          `        evidence ts("src/sparse.ts")`,
          "      Read<Page>",
          `        evidence ts("src/deleted.ts")`,
          "      Read<Page>",
          `        evidence md("docs/missing.md")`,
          "    }",
          "}",
          ""
        ].join("\n")
      );
      await writeFile(join(repo, "src/committed.ts"), "export const verify = 1;\n");
      await writeFile(join(repo, "src/sparse.ts"), "export const sparse = 1;\n");
      await writeFile(join(repo, "src/deleted.ts"), "export const deleted = 1;\n");
      git(repo, ["init", "-q"]);
      git(repo, ["add", "."]);
      git(repo, [
        "-c",
        "user.name=shp",
        "-c",
        "user.email=shp@example.com",
        "commit",
        "-qm",
        "base"
      ]);
      await writeFile(join(repo, "src/untracked.ts"), "export const helper = 1;\n");
      // A sparse checkout leaves a tracked file off disk without deleting it; an
      // unstaged deletion does delete it.
      git(repo, ["sparse-checkout", "set", "--no-cone", "/*", "!/src/sparse.ts"]);
      await rm(join(repo, "src/deleted.ts"));

      const result = await runCli(["check", "--check-cited-paths"], cliPath, repo);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("docs/missing.md is cited by the model");
      expect(result.stderr).toContain("src/deleted.ts is cited by the model");
      expect(result.stderr).not.toContain("src/committed.ts is cited");
      expect(result.stderr).not.toContain("src/untracked.ts is cited");
      expect(result.stderr).not.toContain("src/sparse.ts is cited");

      const withoutFlag = await runCli(["check"], cliPath, repo);
      expect(withoutFlag.exitCode).toBe(0);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("fails when a rule edit is what lets the change pass, with the base read from git", async () => {
    const repo = await mkdtemp(join(tmpdir(), "shp-loosening-test-"));
    const fixture = (path: string) =>
      readFile(resolve(repoRoot, "fixtures/loosening/trait_removed_from_resource", path), "utf8");
    try {
      await mkdir(join(repo, "shape"));
      await writeFile(join(repo, "shape/history.shape"), await fixture("base/shape/history.shape"));
      git(repo, ["init", "-q"]);
      git(repo, ["add", "."]);
      git(repo, [
        "-c",
        "user.name=shp",
        "-c",
        "user.email=shp@example.com",
        "commit",
        "-qm",
        "base"
      ]);
      await writeFile(join(repo, "shape/history.shape"), await fixture("head/shape/history.shape"));

      const loosened = await runCli(
        ["check", "--base-ref", "HEAD", "--check-loosening"],
        cliPath,
        repo
      );
      expect(loosened.exitCode).toBe(1);
      expect(loosened.stderr).toContain(
        "error: rule loosening\n\nThis change removes trait AppendOnly from resource Revision."
      );
      expect(loosened.stderr).toContain("  error: forbidden effect");

      const withoutFlag = await runCli(["check", "--base-ref", "HEAD"], cliPath, repo);
      expect(withoutFlag.exitCode).toBe(0);

      const withoutBase = await runCli(["check", "--check-loosening"], cliPath, repo);
      expect(withoutBase.exitCode).toBe(2);
      expect(withoutBase.stderr).toContain("--check-loosening needs --base-ref or --base-model");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("does not count narrowed paths that follow a moved directory", async () => {
    const repo = await mkdtemp(join(tmpdir(), "shp-loosening-move-test-"));
    const fixture = (path: string) =>
      readFile(resolve(repoRoot, "fixtures/loosening/governed_directory_moved", path), "utf8");
    try {
      await mkdir(join(repo, "shape"));
      await mkdir(join(repo, "src/share"), { recursive: true });
      await writeFile(join(repo, "shape/sharing.shape"), await fixture("base/shape/sharing.shape"));
      await writeFile(join(repo, "src/share/public.ts"), "export function sharePublished() {}\n");
      git(repo, ["init", "-q"]);
      git(repo, ["add", "."]);
      git(repo, [
        "-c",
        "user.name=shp",
        "-c",
        "user.email=shp@example.com",
        "commit",
        "-qm",
        "base"
      ]);
      await mkdir(join(repo, "src/sharing"));
      git(repo, ["mv", "src/share/public.ts", "src/sharing/public.ts"]);
      await writeFile(join(repo, "shape/sharing.shape"), await fixture("head/shape/sharing.shape"));
      await writeFile(join(repo, "changed.txt"), await fixture("changed-files.txt"));
      const args = [
        "check",
        "--changed-files",
        "changed.txt",
        "--base-ref",
        "HEAD",
        "--check-loosening"
      ];

      const moved = await runCli([...args, "--check-cited-paths"], cliPath, repo);
      expect(moved.stderr).toBe("");
      expect(moved.exitCode).toBe(0);

      // Without the repository file list, the function that moved with the
      // deleted file still covers its old path.
      const withoutList = await runCli(args, cliPath, repo);
      expect(withoutList.stderr).toBe("");
      expect(withoutList.exitCode).toBe(0);

      // A copy left at the old path was not moved, so it needs its own update.
      await writeFile(join(repo, "src/share/public.ts"), "export function sharePublished() {}\n");
      const kept = await runCli(args, cliPath, repo);
      expect(kept.exitCode).toBe(1);
      expect(kept.stderr).toContain("Changed file: src/share/public.ts");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("fires a guard when its function's source changes until a new reevaluation is written", async () => {
    const repo = await mkdtemp(join(tmpdir(), "shp-guarded-source-test-"));
    const model = [
      "module editor",
      "",
      "resource Autosave",
      "",
      "component Editor {",
      "  owns Autosave",
      "  grants Read<Autosave>",
      "  fn mergeAutosaves : RefactorSensitive",
      `    source ts("src/editor/merge.ts#mergeAutosaves")`,
      "    effects complete {",
      "      Read<Autosave>",
      "    }",
      "}",
      "",
      "memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {",
      "  applies_to fn Editor.mergeAutosaves",
      "  status Explained",
      "  confidence High",
      `  summary "The sync library sends autosaves out of order, so keep the sort."`,
      "  who {",
      "    owner EditorTeam",
      "  }",
      "  guards {",
      "    on_change require ReEvaluation<Self>",
      "  }",
      "}",
      ""
    ].join("\n");
    const reevaluation = (summary: string) =>
      [
        "",
        "reevaluation MergeRechecked {",
        "  satisfies memory MergeRefactorConstraint",
        "  outcome Confirmed",
        `  summary "${summary}"`,
        "  reviewer EditorTeam",
        `  decided_on "2026-09-28"`,
        `  evidence test("src/editor/merge.test.ts")`,
        "}",
        ""
      ].join("\n");
    try {
      await mkdir(join(repo, "shape"));
      await mkdir(join(repo, "src/editor"), { recursive: true });
      await writeFile(join(repo, "shape/editor.shape"), model + reevaluation("Reviewed before."));
      await writeFile(join(repo, "src/editor/merge.ts"), "export const merge = 1;\n");
      git(repo, ["init", "-q"]);
      git(repo, ["add", "."]);
      git(repo, [
        "-c",
        "user.name=shp",
        "-c",
        "user.email=shp@example.com",
        "commit",
        "-qm",
        "base"
      ]);
      await writeFile(join(repo, "src/editor/merge.ts"), "export const merge = 2;\n");
      await writeFile(join(repo, "changed.txt"), "src/editor/merge.ts\nshape/editor.shape\n");
      const args = ["check", "--changed-files", "changed.txt", "--base-ref", "HEAD"];

      // The reevaluation in the base was written for an earlier change.
      const carried = await runCli(args, cliPath, repo);
      expect(carried.exitCode).toBe(1);
      expect(carried.stderr).toContain(
        "error: guarded source changed\n\nsrc/editor/merge.ts changed. It is the source of fn Editor.mergeAutosaves"
      );

      await writeFile(
        join(repo, "shape/editor.shape"),
        model + reevaluation("Sync library v5 delivers autosaves in order.")
      );
      const written = await runCli(args, cliPath, repo);
      expect(written.stderr).toBe("");
      expect(written.exitCode).toBe(0);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("[locked-intended] --check-source-effects reads every changed source file that still exists, governed or not — anchor: docs-site/src/content/docs/guides/analyzer.md (Gate)", async () => {
    const repo = await mkdtemp(join(tmpdir(), "shp-source-effects-test-"));
    const files: Record<string, string> = {
      "shape/history.shape": [
        "module history",
        "",
        "resource Revision : AppendOnly {",
        `  storage postgres.table("revisions")`,
        "}",
        "",
        "component RevisionLog {",
        "  owns Revision",
        "  grants Read<Revision>",
        "  fn purgeOldRevisions",
        `    source ts("src/history/purge.ts#purgeOldRevisions")`,
        "    effects complete {",
        "      Read<Revision>",
        "    }",
        "}",
        "",
        "implementation RevisionLogImpl {",
        "  paths {",
        `    "src/history/**/*.ts"`,
        "  }",
        "  conforms_to RevisionLog",
        "  on_change require shape_update",
        "}",
        "",
        "attest no_shape_change {",
        `  source ts("src/history/purge.ts")`,
        `  reason "Retention job simplified."`,
        "}",
        ""
      ].join("\n"),
      "src/history/purge.ts": [
        "export function purgeOldRevisions(db: Database): void {",
        `  db.deleteFrom("revisions");`,
        "}",
        ""
      ].join("\n"),
      "migrations/001_prune.sql": "DELETE FROM revisions;\n",
      "tests/history/purge.test.ts": `afterEach(() => db.deleteFrom("revisions"));\n`,
      "docs/history.md": `Never call db.deleteFrom("revisions").\n`
    };
    try {
      for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(repo, path)), { recursive: true });
        await writeFile(join(repo, path), text);
      }
      // src/jobs/gone.ts was deleted by the change, so there is no code left to read.
      await writeFile(
        join(repo, "changed.txt"),
        [...Object.keys(files), "src/jobs/gone.ts", ""].join("\n")
      );
      const args = ["check", "--changed-files", "changed.txt"];

      const checked = await runCli([...args, "--check-source-effects"], cliPath, repo);
      expect(checked.exitCode).toBe(1);
      expect(
        [...checked.stderr.matchAll(/^This change touches (\S+), which performs (\w+)/gm)].map(
          (match) => `${match[1]} ${match[2]}`
        )
      ).toEqual(["migrations/001_prune.sql HardDelete", "src/history/purge.ts HardDelete"]);
      expect(checked.stderr).toContain(
        "src/history/purge.ts:2 targets revisions, the storage of Revision."
      );

      const unchecked = await runCli(args, cliPath, repo);
      expect(unchecked.stderr).toBe("");
      expect(unchecked.exitCode).toBe(0);

      const withoutList = await runCli(["check", "--check-source-effects"], cliPath, repo);
      expect(withoutList.exitCode).toBe(2);
      expect(withoutList.stderr).toBe("error: --check-source-effects needs --changed-files\n\n");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("reads a changed-file list in which git quoted a path", async () => {
    const repo = await mkdtemp(join(tmpdir(), "shp-quoted-path-test-"));
    try {
      await mkdir(join(repo, "shape"));
      await mkdir(join(repo, "src/history"), { recursive: true });
      await writeFile(
        join(repo, "shape/history.shape"),
        [
          "module history",
          "",
          "resource Revision : AppendOnly {",
          `  storage postgres.table("revisions")`,
          "}",
          ""
        ].join("\n")
      );
      await writeFile(join(repo, "src/history/purgé.ts"), `db.deleteFrom("revisions");\n`);
      // git writes a path with a non-ASCII byte quoted, with the byte in octal.
      await writeFile(join(repo, "changed.txt"), `"src/history/purg\\303\\251.ts"\n`);
      const result = await runCli(
        ["check", "--changed-files", "changed.txt", "--check-source-effects"],
        cliPath,
        repo
      );
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(
        "This change touches src/history/purgé.ts, which performs HardDelete on resource Revision."
      );
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("[locked-intended] check says when it checked nothing or skipped the changed-file checks — anchor: docs-site/src/content/docs/reference/cli.md (shp check)", async () => {
    // The message names the working directory as the process sees it.
    const repo = await realpath(await mkdtemp(join(tmpdir(), "shp-nothing-checked-test-")));
    try {
      const empty = await runCli(["check"], cliPath, repo);
      expect(empty.exitCode).toBe(0);
      expect(empty.stderr).toBe(
        `warning: no Shape files found under shape/ in ${repo}; nothing was checked\n`
      );

      await writeFile(join(repo, "changed.txt"), "src/history/purge.ts\n");
      const gate = await runCli(["check", "--changed-files", "changed.txt"], cliPath, repo);
      expect(gate.exitCode).toBe(1);
      expect(gate.stderr).toBe(
        `error: no Shape files found under shape/ in ${repo}; nothing was checked\n\n`
      );
      expect(gate.stdout).toBe("");

      await mkdir(join(repo, "shape"));
      await mkdir(join(repo, "base/shape"), { recursive: true });
      const model = "module history\n\nresource Revision : AppendOnly\n";
      await writeFile(join(repo, "shape/history.shape"), model);
      await writeFile(join(repo, "base/shape/history.shape"), model);
      const withBase = await runCli(["check", "--base-model", "base"], cliPath, repo);
      expect(withBase.exitCode).toBe(0);
      expect(withBase.stderr).toBe(
        "note: coverage, bindings, guarded sources and source effects were not checked: no --changed-files\n"
      );
      expect(withBase.stdout).toBe("Shape check passed.\n");
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("rejects empty changed-file path during checks", async () => {
    const result = await runCli([
      "check",
      "--changed-files",
      "",
      "fixtures/pass/coverage_binding_only/audit.shape"
    ]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("error: failed to read");
    expect(result.stdout).toBe("");
  });

  test("checks formatting", async () => {
    const result = await runCli(["fmt", "--check", "fixtures/pass/append_only_append/audit.shape"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Shape format check passed");
    expect(result.stderr).toBe("");
  });

  test("generates authoring scaffolds", async () => {
    const result = await runCli([
      "author",
      "--changed-files",
      "fixtures/changed/audit_purge.txt",
      "--component",
      "AuditStore",
      "--module",
      "audit"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(`module audit

component AuditStore {
  fn reviewPurgeShape1
    source ts("src/audit/purge.ts")
    effects unknown
}
`);
    expect(result.stderr).toBe("");
  });

  test("leaves changed .shape files out of authoring scaffolds", async () => {
    const directory = await mkdtemp(join(tmpdir(), "shp-author-shape-test-"));
    try {
      await writeFile(
        join(directory, "changed.txt"),
        "shape/history.shape\nsrc/history/purge.ts\n"
      );
      const result = await runCli(
        ["author", "--changed-files", "changed.txt", "--component", "RevisionLog"],
        cliPath,
        directory
      );
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('source ts("src/history/purge.ts")');
      expect(result.stdout).not.toContain("shape/history.shape");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("requires a component outside critic mode", async () => {
    const result = await runCli(["author", "--changed-files", "fixtures/changed/audit_purge.txt"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--component is required unless --critic-prompt is used");
    expect(result.stdout).toBe("");
  });

  test("rejects diff context outside prompt or critic mode", async () => {
    const result = await runCli([
      "author",
      "--changed-files",
      "fixtures/changed/audit_purge.txt",
      "--component",
      "AuditStore",
      "--module",
      "audit",
      "--diff",
      "fixtures/diffs/audit_purge.diff"
    ]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--diff requires --prompt or --critic-prompt");
    expect(result.stderr).not.toContain("at author");
    expect(result.stdout).toBe("");
  });

  test("emits a provider-neutral authoring prompt bundle with explicit context", async () => {
    const result = await runCli([
      "author",
      "--changed-files",
      "fixtures/changed/audit_purge.txt",
      "--component",
      "AuditStore",
      "--module",
      "audit",
      "--diff",
      "fixtures/diffs/audit_purge.diff",
      "--prompt",
      "--shape-files",
      "fixtures/pass/append_only_append/audit.shape",
      "--snippet-files",
      "fixtures/source/audit_purge.ts",
      "--project-prelude",
      "fixtures/pass/memory_guard_preserve_inline/audit.shape",
      "--instructions",
      "Keep the proposed update narrow."
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toStartWith(
      "You are authoring a Shape .shape global model update for human review."
    );
    expect(result.stdout).toContain("--- fixtures/pass/append_only_append/audit.shape ---");
    expect(result.stdout).toContain("--- fixtures/source/audit_purge.ts ---");
    expect(result.stdout).toContain(
      "--- fixtures/pass/memory_guard_preserve_inline/audit.shape ---"
    );
    expect(result.stdout).toContain(
      'Initial conservative draft:\nmodule audit\n\ncomponent AuditStore {\n  fn reviewPurgeShape1\n    source ts("src/audit/purge.ts")\n    effects unknown'
    );
    expect(result.stdout).not.toContain("Candidate evidence spans:");
    expect(result.stdout).not.toContain("src/audit/purge.ts:1-3");
    expect(result.stdout).toContain("Human instructions:\nKeep the proposed update narrow.");
    expect(result.stdout.endsWith("\n")).toBe(true);
    expect(result.stderr).toBe("");
  });

  test("emits a critic prompt on stdout and advisory warnings on stderr without failing", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-critic-test-"));
    const existingShape = join(tempDir, "audit.shape");
    const proposedShape = join(tempDir, "proposed.shape");
    try {
      await Promise.all([
        writeFile(existingShape, guardedCriticShape()),
        writeFile(proposedShape, "module audit.update\n\ncomponent AuditUpdate {\n}\n")
      ]);

      const result = await runCli([
        "author",
        "--changed-files",
        "fixtures/changed/audit_purge.txt",
        "--diff",
        "fixtures/diffs/audit_purge.diff",
        "--critic-prompt",
        proposedShape,
        "--shape-files",
        existingShape,
        "--snippet-files",
        "fixtures/source/audit_purge.ts",
        "--instructions",
        "Review only the proposed delta."
      ]);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toStartWith(
        "Review this proposed Shape .shape model update before a deterministic checker runs."
      );
      expect(result.stdout).toContain(`--- ${existingShape} ---`);
      expect(result.stdout).toContain("--- fixtures/source/audit_purge.ts ---");
      expect(result.stdout).toContain(`--- ${proposedShape} ---`);
      expect(result.stdout).toContain("Human instructions:\nReview only the proposed delta.");
      expect(result.stderr).toContain("warning: guarded target changed without reevaluation");
      expect(result.stderr).toContain(
        "warning: destructive operation missing from declared effects"
      );
      expect(result.stderr).toContain("src/audit/purge.ts suggests HardDelete");
      expect(result.stderr).not.toContain("src/audit/purge.ts:");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("keeps a clean critic review advisory-free and successful", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-critic-test-"));
    const existingShape = join(tempDir, "audit.shape");
    const proposedShape = join(tempDir, "proposed.shape");
    try {
      await Promise.all([
        writeFile(existingShape, guardedCriticShape()),
        writeFile(proposedShape, cleanCriticProposal())
      ]);

      const result = await runCli([
        "author",
        "--changed-files",
        "fixtures/changed/audit_purge.txt",
        "--diff",
        "fixtures/diffs/audit_purge.diff",
        "--critic-prompt",
        proposedShape,
        "--shape-files",
        existingShape
      ]);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("Proposed shape update:");
      expect(result.stderr).toBe("");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("rejects conflicting or malformed critic input as usage errors", async () => {
    const conflicting = await runCli([
      "author",
      "--changed-files",
      "fixtures/missing-changed-files.txt",
      "--component",
      "AuditStore",
      "--diff",
      "fixtures/diffs/audit_purge.diff",
      "--prompt",
      "--critic-prompt",
      "fixtures/missing-proposed.shape",
      "--shape-files",
      "fixtures/pass/append_only_append/audit.shape"
    ]);
    expect(conflicting.exitCode).toBe(2);
    expect(conflicting.stderr).toContain("--prompt and --critic-prompt cannot be used together");
    expect(conflicting.stderr).not.toContain("failed to read");
    expect(conflicting.stdout).toBe("");

    for (const [flag, value] of [
      ["--component", "IgnoredComponent"],
      ["--module", "ignored.module"]
    ] as const) {
      const ignoredDraftFlag = await runCli([
        "author",
        "--changed-files",
        "fixtures/missing-changed-files.txt",
        "--diff",
        "fixtures/missing.diff",
        "--critic-prompt",
        "fixtures/missing-proposed.shape",
        "--shape-files",
        "fixtures/missing-existing.shape",
        flag,
        value
      ]);
      expect(ignoredDraftFlag.exitCode).toBe(2);
      expect(ignoredDraftFlag.stderr).toContain(`${flag} cannot be used with --critic-prompt`);
      expect(ignoredDraftFlag.stderr).not.toContain("failed to read");
      expect(ignoredDraftFlag.stdout).toBe("");
    }

    const tempDir = await mkdtemp(join(tmpdir(), "shp-critic-test-"));
    const proposedShape = join(tempDir, "proposed.shape");
    try {
      await writeFile(proposedShape, "not valid Shape");
      const malformed = await runCli([
        "author",
        "--changed-files",
        "fixtures/changed/audit_purge.txt",
        "--diff",
        "fixtures/diffs/audit_purge.diff",
        "--critic-prompt",
        proposedShape,
        "--shape-files",
        "fixtures/pass/append_only_append/audit.shape"
      ]);

      expect(malformed.exitCode).toBe(2);
      expect(malformed.stderr).toContain(`error: failed to parse ${proposedShape}`);
      expect(malformed.stderr).not.toContain("\n    at ");
      expect(malformed.stdout).toBe("");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("rejects incomplete authoring prompt context without a stack trace", async () => {
    const missingDiff = await runCli([
      "author",
      "--changed-files",
      "fixtures/changed/audit_purge.txt",
      "--component",
      "AuditStore",
      "--prompt",
      "--shape-files",
      "fixtures/pass/append_only_append/audit.shape"
    ]);
    expect(missingDiff.exitCode).toBe(2);
    expect(missingDiff.stderr).toContain("--prompt requires --diff");
    expect(missingDiff.stderr).not.toContain("at author");
    expect(missingDiff.stdout).toBe("");

    const missingShape = await runCli([
      "author",
      "--changed-files",
      "fixtures/changed/audit_purge.txt",
      "--component",
      "AuditStore",
      "--diff",
      "fixtures/diffs/audit_purge.diff",
      "--prompt"
    ]);
    expect(missingShape.exitCode).toBe(2);
    expect(missingShape.stderr).toContain("--prompt requires --shape-files");
    expect(missingShape.stderr).not.toContain("at author");
    expect(missingShape.stdout).toBe("");
  });

  test("rejects prompt-only context flags outside prompt mode", async () => {
    const result = await runCli([
      "author",
      "--changed-files",
      "fixtures/changed/audit_purge.txt",
      "--component",
      "AuditStore",
      "--shape-files",
      "fixtures/pass/append_only_append/audit.shape"
    ]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--shape-files requires --prompt");
    expect(result.stderr).not.toContain("at author");
    expect(result.stdout).toBe("");
  });

  test("rejects invalid author flags before reading input files", async () => {
    const result = await runCli([
      "author",
      "--changed-files",
      "fixtures/missing-changed-files.txt",
      "--component",
      "AuditStore",
      "--shape-files",
      "fixtures/pass/append_only_append/audit.shape"
    ]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--shape-files requires --prompt");
    expect(result.stderr).not.toContain("failed to read");
    expect(result.stderr).not.toContain("at author");
    expect(result.stdout).toBe("");
  });

  test("rejects empty or unreadable authoring prompt context without a stack trace", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-author-test-"));
    const emptyDiff = join(tempDir, "empty.diff");
    const emptyChangedFiles = join(tempDir, "empty-changed.txt");
    try {
      await Promise.all([writeFile(emptyDiff, " \n"), writeFile(emptyChangedFiles, "\n")]);

      const emptyDiffResult = await runCli([
        "author",
        "--changed-files",
        "fixtures/changed/audit_purge.txt",
        "--component",
        "AuditStore",
        "--diff",
        emptyDiff,
        "--prompt",
        "--shape-files",
        "fixtures/pass/append_only_append/audit.shape"
      ]);
      expect(emptyDiffResult.exitCode).toBe(2);
      expect(emptyDiffResult.stderr).toContain("requires a non-empty unified diff");
      expect(emptyDiffResult.stderr).not.toContain("\n    at ");
      expect(emptyDiffResult.stdout).toBe("");

      const emptyChangedFilesResult = await runCli([
        "author",
        "--changed-files",
        emptyChangedFiles,
        "--component",
        "AuditStore",
        "--diff",
        "fixtures/diffs/audit_purge.diff",
        "--prompt",
        "--shape-files",
        "fixtures/pass/append_only_append/audit.shape"
      ]);
      expect(emptyChangedFilesResult.exitCode).toBe(2);
      expect(emptyChangedFilesResult.stderr).toContain("requires at least one changed file");
      expect(emptyChangedFilesResult.stderr).not.toContain("\n    at ");
      expect(emptyChangedFilesResult.stdout).toBe("");

      const emptyShapeFilesResult = await runCli([
        "author",
        "--changed-files",
        "fixtures/changed/audit_purge.txt",
        "--component",
        "AuditStore",
        "--diff",
        "fixtures/diffs/audit_purge.diff",
        "--prompt",
        "--shape-files",
        " , "
      ]);
      expect(emptyShapeFilesResult.exitCode).toBe(2);
      expect(emptyShapeFilesResult.stderr).toContain("--prompt requires --shape-files");
      expect(emptyShapeFilesResult.stderr).not.toContain("\n    at ");
      expect(emptyShapeFilesResult.stdout).toBe("");

      const unreadableContextResult = await runCli([
        "author",
        "--changed-files",
        "fixtures/changed/audit_purge.txt",
        "--component",
        "AuditStore",
        "--diff",
        "fixtures/diffs/audit_purge.diff",
        "--prompt",
        "--shape-files",
        "fixtures/missing-author-context.shape"
      ]);
      expect(unreadableContextResult.exitCode).toBe(2);
      expect(unreadableContextResult.stderr).toContain("error: failed to read");
      expect(unreadableContextResult.stderr).toContain("fixtures/missing-author-context.shape");
      expect(unreadableContextResult.stderr).not.toContain("\n    at ");
      expect(unreadableContextResult.stdout).toBe("");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("generates AST JSON shape drafts with raw trace sidecars", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-cli-test-"));
    const astFile = join(tempDir, "ast.json");
    const rawFile = join(tempDir, "raw.shape");
    try {
      await writeFile(astFile, JSON.stringify(cliAstJson()));

      const result = await runCli([
        "ast",
        "json",
        "--module",
        "generated.audit",
        "--raw-out",
        rawFile,
        astFile
      ]);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("module generated.audit");
      expect(result.stdout).toContain("component AuditStore : GeneratedCandidate");
      expect(result.stdout).toContain("effects unknown");
      expect(result.stdout).not.toContain("GeneratedAstNode");
      expect(result.stderr).toBe("");

      const rawShape = await readFile(rawFile, "utf8");
      expect(rawShape).toContain("module generated.audit.raw");
      expect(rawShape).toContain("GeneratedAstNode");
      expect(rawShape).toContain("kind ast_child");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("embeds raw AST trace in AST JSON output on request", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-cli-test-"));
    const astFile = join(tempDir, "ast.json");
    try {
      await writeFile(astFile, JSON.stringify(cliAstJson()));

      const result = await runCli([
        "ast",
        "json",
        "--module",
        "generated.audit",
        "--include-ast-layer",
        astFile
      ]);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("module generated.audit");
      expect(result.stdout).toContain("GeneratedAstNode");
      expect(result.stdout).toContain("kind ast_child");
      expect(result.stderr).toBe("");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("generates AST source drafts from source checkout", async () => {
    const result = await runCli([
      "ast",
      "source",
      "--language",
      "typescript",
      "--module",
      "generated.audit",
      "fixtures/source/audit_purge.ts"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("module generated.audit");
    expect(result.stdout).toContain("component AuditPurgeModule : GeneratedCandidate");
    expect(result.stdout).toContain("GeneratedAstAnchor");
    expect(result.stdout).toContain(
      'storage ast.anchor("fixtures/source/audit_purge.ts#purgeOldEvents")'
    );
    expect(result.stdout).not.toContain('storage ast.anchor("{\\"target\\"');
    expect(result.stdout).toContain("fingerprint ast.semantic_subtree_v1");
    expect(result.stdout).toContain("kind generated_from");
    expect(result.stdout).toContain("expects AuditPurgeModulePurgeOldEventsAstAnchor fingerprint");
    const anchorName = "AuditPurgeModulePurgeOldEventsAstAnchor";
    const resourceFingerprint = result.stdout.match(
      new RegExp(
        `resource ${anchorName} : GeneratedAstAnchor \\{[\\s\\S]*?fingerprint ast\\.semantic_subtree_v1\\("([^"]+)"\\)`
      )
    )?.[1];
    const expectedFingerprint = result.stdout.match(
      new RegExp(`expects ${anchorName} fingerprint ast\\.semantic_subtree_v1\\("([^"]+)"\\)`)
    )?.[1];
    expect(resourceFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(expectedFingerprint).toBe(resourceFingerprint);
    expect(result.stderr).toBe("");
  });

  test("generates Rust AST source drafts from real source files", async () => {
    const result = await runCli([
      "ast",
      "source",
      "--language",
      "rust",
      "--module",
      "generated.audit",
      "fixtures/source/rust/audit_store.rs"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("module generated.audit");
    expect(result.stdout).toContain("component AuditStore : GeneratedCandidate");
    expect(result.stdout).toContain("fn append_event");
    expect(result.stdout).toContain(
      'source rust("fixtures/source/rust/audit_store.rs#AuditStore.append_event")'
    );
    expect(result.stdout).toContain("AuditStoreAppendEventAstAnchor");
    expect(result.stdout).toContain("kind generated_from");
    expect(result.stdout).toContain("kind calls");
    expect(result.stdout).toContain("effect candidate AppendEventAppendAuditEventCandidateEffect");
    expect(result.stderr).toBe("");
  });

  test("infers Swift, accepts its language flag, and checks generated output freshness", async () => {
    const source = "fixtures/source/swift/architecture.swift";
    const inferred = await runCli(["ast", "source", source]);
    const explicit = await runCli(["ast", "source", "--language", "swift", source]);
    expect(inferred.exitCode).toBe(0);
    expect(explicit.exitCode).toBe(0);
    expect(inferred.stdout).toBe(explicit.stdout);
    expect(inferred.stderr).toBe("");
    expect(inferred.stdout).toContain(
      'source swift("fixtures/source/swift/architecture.swift#ContentView.body")'
    );
    expect(inferred.stdout).toContain("effects unknown");

    const tempDir = await mkdtemp(join(tmpdir(), "shp-swift-test-"));
    const outDir = join(tempDir, "shape/generated/ast");
    try {
      const args = ["ast", "source", "--out-dir", outDir, source];
      expect((await runCli(args)).exitCode).toBe(0);
      expect((await runCli([...args, "--check"])).exitCode).toBe(0);
      const generated = join(outDir, "fixtures/source/swift/architecture.shape");
      expect((await runCli(["check", generated], cliPath, tempDir)).exitCode).toBe(0);
      await writeFile(generated, "module stale\n");
      const stale = await runCli([...args, "--check"]);
      expect(stale.exitCode).toBe(1);
      expect(stale.stderr).toContain("stale");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("generates source candidate effects from AST anchors", async () => {
    const result = await runCli([
      "ast",
      "source",
      "--language",
      "typescript",
      "--module",
      "generated.audit",
      "fixtures/source/audit_store.ts"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("resource AuditEvent : GeneratedCandidate");
    expect(result.stdout).toContain("effect candidate AppendEventAppendAuditEventCandidateEffect");
    expect(result.stdout).toContain("  fn AuditStore.appendEvent");
    expect(result.stdout).toContain("  effect Append<AuditEvent>");
    expect(result.stdout).toContain("pin AuditStoreAppendEventAstAnchor fingerprint");
    expect(result.stdout).not.toContain("ConstructorAppendAuditEventCandidateEffect");
    expect(result.stderr).toBe("");
  });

  test("writes and freshness-checks generated AST source directory output", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-cli-test-"));
    const outDir = join(tempDir, "shape/generated/ast");
    try {
      const writeResult = await runCli([
        "ast",
        "source",
        "--language",
        "typescript",
        "--out-dir",
        outDir,
        "fixtures/source/audit_store.ts",
        "fixtures/source/audit_purge.ts"
      ]);

      expect(writeResult.exitCode).toBe(0);
      expect(writeResult.stdout).toContain("Wrote 2 generated AST Shape file");

      const generated = await readFile(join(outDir, "fixtures/source/audit_purge.shape"), "utf8");
      expect(generated).toContain(
        "module shape.generated.ast.fixtures.generated_source.audit_purge"
      );
      expect(generated).toContain("GeneratedAstAnchor");
      expect(generated).toContain("kind generated_from");

      const manifest = await readFile(join(outDir, "manifest.json"), "utf8");
      expect(manifest).toContain("shape.generated.ast.fixtures.generated_source.audit_purge");
      expect(manifest.indexOf("audit_purge.ts")).toBeLessThan(manifest.indexOf("audit_store.ts"));

      const staleCheckResult = await runCli([
        "ast",
        "source",
        "--language",
        "typescript",
        "--out-dir",
        outDir,
        "--check",
        "fixtures/source/audit_purge.ts"
      ]);
      expect(staleCheckResult.exitCode).toBe(1);
      expect(staleCheckResult.stderr).toContain("generated AST Shape files are stale");
      expect(staleCheckResult.stderr).toContain("audit_store.shape");

      const rewriteResult = await runCli([
        "ast",
        "source",
        "--language",
        "typescript",
        "--out-dir",
        outDir,
        "fixtures/source/audit_purge.ts"
      ]);
      expect(rewriteResult.exitCode).toBe(0);
      expect(await Bun.file(join(outDir, "fixtures/source/audit_store.shape")).exists()).toBe(
        false
      );

      const checkResult = await runCli([
        "ast",
        "source",
        "--language",
        "typescript",
        "--out-dir",
        outDir,
        "--check",
        "fixtures/source/audit_purge.ts"
      ]);
      expect(checkResult.exitCode).toBe(0);
      expect(checkResult.stdout).toContain("up to date");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("keeps generated AST identity stable for absolute paths and nested cwd", async () => {
    const tempDir = await mkdtemp(join(repoRoot, ".tmp-shp-cli-test-"));
    const absoluteOutDir = join(tempDir, "absolute/shape/generated/ast");
    const nestedOutDir = join(tempDir, "nested/shape/generated/ast");
    const absoluteSource = resolve(repoRoot, "fixtures/source/audit_purge.ts");
    try {
      const absoluteResult = await runCli([
        "ast",
        "source",
        "--language",
        "typescript",
        "--out-dir",
        absoluteOutDir,
        absoluteSource
      ]);
      expect(absoluteResult.exitCode).toBe(0);

      const nestedResult = await runCli(
        [
          "ast",
          "source",
          "--language",
          "typescript",
          "--out-dir",
          nestedOutDir,
          "../../fixtures/source/audit_purge.ts"
        ],
        cliPath,
        resolve(repoRoot, "packages/shp-cli")
      );
      expect(nestedResult.exitCode).toBe(0);

      const absoluteShape = await readFile(
        join(absoluteOutDir, "fixtures/source/audit_purge.shape"),
        "utf8"
      );
      const nestedShape = await readFile(
        join(nestedOutDir, "fixtures/source/audit_purge.shape"),
        "utf8"
      );
      expect(nestedShape).toBe(absoluteShape);

      const manifest = await readFile(join(nestedOutDir, "manifest.json"), "utf8");
      expect(manifest).toContain('"sources": [\n        "fixtures/source/audit_purge.ts"\n      ]');
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("preserves authored Shape files in broad generated AST output directories", async () => {
    const tempDir = await mkdtemp(join(repoRoot, ".tmp-shp-cli-test-"));
    const shapeDir = join(tempDir, "shape");
    const authoredShape = join(shapeDir, "model.shape");
    const sourcePath = join(tempDir, "audit.ts");
    try {
      await mkdir(shapeDir, { recursive: true });
      await writeFile(authoredShape, "module local.model\n\ncomponent AuthoredModel {\n}\n");
      await writeFile(sourcePath, "export function readAudit() { return 1; }\n");

      const writeResult = await runCli([
        "ast",
        "source",
        "--language",
        "typescript",
        "--out-dir",
        shapeDir,
        sourcePath
      ]);
      expect(writeResult.exitCode).toBe(0);
      expect(await readFile(authoredShape, "utf8")).toContain("component AuthoredModel");

      const checkResult = await runCli([
        "ast",
        "source",
        "--language",
        "typescript",
        "--out-dir",
        shapeDir,
        "--check",
        sourcePath
      ]);
      expect(checkResult.exitCode).toBe(0);
      expect(checkResult.stderr).not.toContain("model.shape");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("[locked-intended] a hand-added file in a generated AST module is stale until regeneration removes it — anchor: docs-site/src/content/docs/guides/ast-drafts.md (Commit generated context)", async () => {
    const tempDir = await mkdtemp(join(repoRoot, ".tmp-shp-cli-test-"));
    const outDir = join(tempDir, "shape/generated/ast");
    const authoredShape = join(outDir, "notes.shape");
    const addedShape = join(outDir, "src/feed/recommender.shape");
    const sourcePath = join(tempDir, "recommender.ts");
    const args = ["ast", "source", "--language", "typescript", "--out-dir", outDir, sourcePath];
    try {
      await writeFile(sourcePath, "export function recommend() { return []; }\n");
      expect((await runCli(args)).exitCode).toBe(0);
      await writeFile(authoredShape, "module feed.notes\n\ncomponent FeedNotes {\n}\n");
      expect((await runCli([...args, "--check"])).exitCode).toBe(0);

      // The manifest does not list this file, but its module is in the
      // generator's namespace, so the checker would load it as generated.
      await mkdir(dirname(addedShape), { recursive: true });
      await writeFile(
        addedShape,
        "module shape.generated.ast.src.feed.recommender\n\ncomponent RecommenderModule {\n}\n"
      );
      const stale = await runCli([...args, "--check"]);
      expect(stale.exitCode).toBe(1);
      expect(stale.stderr).toContain("src/feed/recommender.shape");
      expect(stale.stderr).not.toContain("notes.shape");

      expect((await runCli(args)).exitCode).toBe(0);
      expect(await Bun.file(addedShape).exists()).toBe(false);
      expect(await readFile(authoredShape, "utf8")).toContain("component FeedNotes");
      expect((await runCli([...args, "--check"])).exitCode).toBe(0);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("rejects generated AST output path and module collisions before writing", async () => {
    const tempDir = await mkdtemp(join(repoRoot, ".tmp-shp-cli-test-"));
    const outDir = join(tempDir, "shape/generated/ast");
    const tsFile = join(tempDir, "foo.ts");
    const tsxFile = join(tempDir, "foo.tsx");
    try {
      await writeFile(tsFile, "export function readAudit() { return 1; }\n");
      await writeFile(tsxFile, "export function readAudit() { return 2; }\n");

      const result = await runCli([
        "ast",
        "source",
        "--language",
        "typescript",
        "--out-dir",
        outDir,
        tsFile,
        tsxFile
      ]);

      // foo.ts and foo.tsx both target foo.shape. The CLI disambiguates
      // module-name collisions but rejects output-path collisions.
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("generated AST output path collision");
      expect(result.stderr).toContain("foo.ts");
      expect(result.stderr).toContain("foo.tsx");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("rejects AST source freshness check without generated output directory", async () => {
    const result = await runCli([
      "ast",
      "source",
      "--language",
      "typescript",
      "--check",
      "fixtures/source/audit_purge.ts"
    ]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--check requires --out-dir");
  });

  test("rejects generated AST directory output outside the generated AST module namespace", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-cli-test-"));
    try {
      const result = await runCli([
        "ast",
        "source",
        "--language",
        "typescript",
        "--out-dir",
        join(tempDir, "shape/generated/ast"),
        "--module",
        "shape.generated.astcustom",
        "fixtures/source/audit_purge.ts"
      ]);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("shape.generated.ast or a child module");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("rejects conflicting AST source raw output flags", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-cli-test-"));
    try {
      const result = await runCli([
        "ast",
        "source",
        "--include-ast-layer",
        "--raw-out",
        join(tempDir, "raw.shape"),
        "fixtures/source/audit_purge.ts"
      ]);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("--include-ast-layer and --raw-out cannot be used together");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("rejects conflicting AST JSON raw output flags", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-cli-test-"));
    const astFile = join(tempDir, "ast.json");
    try {
      await writeFile(astFile, JSON.stringify(cliAstJson()));

      const result = await runCli([
        "ast",
        "json",
        "--include-ast-layer",
        "--raw-out",
        join(tempDir, "raw.shape"),
        astFile
      ]);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("--include-ast-layer and --raw-out cannot be used together");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("reports malformed AST JSON diagnostics without a stack trace", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-cli-test-"));
    const astFile = join(tempDir, "ast.json");
    try {
      await writeFile(
        astFile,
        JSON.stringify({
          language: "rust",
          files: [
            {
              path: "src/broken.rs",
              root: "root",
              nodes: [
                {
                  id: "root",
                  kind: "source_file",
                  attributes: { nested: { unsupported: true } }
                }
              ]
            }
          ]
        })
      );

      const result = await runCli(["ast", "json", astFile]);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain("AST generation failed");
      expect(result.stderr).toContain("nested_attribute");
      expect(result.stderr).not.toContain("buildRouteScanner");
      expect(result.stdout).toBe("");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("warns and skips fingerprints when AST JSON lacks token data", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-cli-test-"));
    const astFile = join(tempDir, "ast.json");
    try {
      await writeFile(
        astFile,
        JSON.stringify({
          language: "rust",
          files: [
            {
              path: "src/main.rs",
              root: "root",
              nodes: [
                { id: "root", kind: "source_file", children: ["main"] },
                { id: "main", kind: "function_item", attributes: { name: "main" } }
              ]
            }
          ]
        })
      );

      const result = await runCli(["ast", "json", astFile]);

      expect(result.exitCode).toBe(0);
      expect(result.stderr).toContain("missing_fingerprint_tokens");
      expect(result.stdout).toContain("resource MainModuleMainAstAnchor");
      expect(result.stdout).not.toContain("fingerprint ast.semantic_subtree_v1");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("reports missing AST source files without loading a parser", async () => {
    const result = await runCli([
      "ast",
      "source",
      "--language",
      "rust",
      "fixtures/source/missing.rs"
    ]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("error: failed to read fixtures/source/missing.rs");
    expect(result.stdout).toBe("");
  });

  test("lists memory guards", async () => {
    const result = await runCli([
      "memory",
      "fixtures/pass/memory_guard_modify_with_reevaluation/audit.shape"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Memory Guards");
    expect(result.stdout).toContain("memory DecisionRefactorConstraint");
    expect(result.stdout).toContain("status: Unexplained");
    expect(result.stderr).toBe("");
  });

  test("lists open obligations", async () => {
    const result = await runCli([
      "obligations",
      "fixtures/fail/memory_guard_missing_rationale/audit.shape"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Open Shape Obligations");
    expect(result.stdout).toContain("missing context");
    expect(result.stdout).toContain(
      ["InlineRationale", "<", "fn Gateway.derivePolicyDecision", ">"].join("")
    );
    expect(result.stderr).toBe("");
  });

  test("lists stale design memory under strict freshness", async () => {
    const result = await runCli([
      "obligations",
      "--strict-freshness",
      "fixtures/pass/memory_guard_review_freshness/bridge.shape"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("stale design memory:");
    expect(result.stdout).toContain("memory BridgePollingDelayConstraint review_by 2020-01-01");
    expect(result.stderr).toBe("");
  });

  test("keeps stale design memory silent without strict freshness", async () => {
    const result = await runCli([
      "obligations",
      "fixtures/pass/memory_guard_review_freshness/bridge.shape"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain("stale design memory");
  });

  test("fails check when strict freshness finds stale design memory", async () => {
    const result = await runCli([
      "check",
      "--strict-freshness",
      "fixtures/pass/memory_guard_review_freshness/bridge.shape"
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("stale design memory");
    expect(result.stderr).toContain("review_by date 2020-01-01");
  });

  test("enforces freshness against an explicit --as-of date deterministically", async () => {
    const stale = await runCli([
      "obligations",
      "--as-of",
      "2026-05-30",
      "fixtures/pass/memory_guard_review_freshness/bridge.shape"
    ]);
    expect(stale.exitCode).toBe(0);
    expect(stale.stdout).toContain(
      "memory BridgePollingDelayConstraint review_by 2020-01-01 is before 2026-05-30"
    );

    const fresh = await runCli([
      "obligations",
      "--as-of",
      "2019-01-01",
      "fixtures/pass/memory_guard_review_freshness/bridge.shape"
    ]);
    expect(fresh.exitCode).toBe(0);
    expect(fresh.stdout).not.toContain("stale design memory");
  });

  test("rejects an --as-of value that is not a real ISO date", async () => {
    const result = await runCli([
      "obligations",
      "--as-of",
      "2026-02-30",
      "fixtures/pass/memory_guard_review_freshness/bridge.shape"
    ]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("--as-of expects an ISO YYYY-MM-DD date");
  });

  test("runs source analyzer with shape comparison", async () => {
    const result = await runCli([
      "analyze",
      "--shape-files",
      "fixtures/pass/append_only_append/audit.shape",
      "fixtures/source/audit_purge.ts"
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("missing from shape effects");
    expect(result.stderr).toContain("HardDelete");
    expect(result.stdout).toBe("");
  });

  test("keeps analyzer hint and warning output stable for library fixtures", async () => {
    const sourcePath = "fixtures/source/analyzer/prisma/destructive.ts";
    const hints = await runCli(["analyze", sourcePath]);
    expect(hints.exitCode).toBe(0);
    expect(hints.stderr).toBe("");
    expect(hints.stdout).toMatchSnapshot();

    const warnings = await runCli([
      "analyze",
      "--shape-files",
      "fixtures/pass/append_only_append/audit.shape",
      sourcePath
    ]);
    expect(warnings.exitCode).toBe(1);
    expect(warnings.stdout).toBe("");
    expect(warnings.stderr).toMatchSnapshot();
  });

  test("distinguishes matching storage aliases from analyzer target mismatches", async () => {
    const sourcePath = "fixtures/source/analyzer/sql/destructive.sql";
    const matching = await runCli([
      "analyze",
      "--shape-files",
      "fixtures/source/analyzer/declared-targets.shape",
      sourcePath
    ]);
    expect(matching.exitCode).toBe(0);
    expect(matching.stdout).toBe("Shape analyzer found no mismatches.\n");
    expect(matching.stderr).toBe("");

    const mismatch = await runCli([
      "analyze",
      "--shape-files",
      "fixtures/source/analyzer/mismatched-targets.shape",
      sourcePath
    ]);
    expect(mismatch.exitCode).toBe(1);
    expect(mismatch.stdout).toBe("");
    expect(mismatch.stderr).toMatchSnapshot();
  });

  test("scans multiline SQL while keeping comments and quoted examples silent", async () => {
    const destructive = await runCli(["analyze", "fixtures/source/analyzer/sql/destructive.sql"]);
    expect(destructive.exitCode).toBe(0);
    expect(destructive.stderr).toBe("");
    expect(destructive.stdout).toContain("HardDelete");
    expect(destructive.stdout).toContain("Truncate");
    expect(destructive.stdout).toContain("DropStorage");

    const safe = await runCli(["analyze", "fixtures/source/analyzer/sql/safe.sql"]);
    expect(safe.exitCode).toBe(0);
    expect(safe.stdout).toBe("");
    expect(safe.stderr).toBe("");
  });

  test("reports missing analyzer source files without a stack trace", async () => {
    const result = await runCli(["analyze", "fixtures/source/missing.ts"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("error: failed to read fixtures/source/missing.ts");
    expect(result.stderr).not.toContain("analyzeFiles");
    expect(result.stdout).toBe("");
  });

  test("runs the declared package bin", async () => {
    const manifest = await readCliManifest();
    const result = await runCli(
      ["--help"],
      resolve(repoRoot, "packages/shp-cli", manifest.bin.shp)
    );

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("USAGE");
    expect(result.stdout).toContain("COMMANDS");
    expect(result.stdout).toContain("--version");
    expect(result.stderr).toBe("");
  });

  test("prints command help", async () => {
    const result = await runCli(["check", "--help"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("USAGE");
    expect(result.stdout).toContain("--changed-files");
    expect(result.stdout).toContain("Run semantic checks");
    expect(result.stderr).toBe("");
  });

  test("prints update command help", async () => {
    const result = await runCli(["update", "--help"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Update the released shp binary in place");
    expect(result.stdout).toContain("--version");
    expect(result.stdout).toContain("--dry-run");
    expect(result.stdout).toContain("--path");
    expect(result.stderr).toBe("");
  });

  test("prints the CLI version", async () => {
    const manifest = await readCliManifest();
    const result = await runCli(["--version"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe(manifest.version);
    expect(result.stderr).toBe("");
  });

  test("reports same-version update without network or mutation", async () => {
    const manifest = await readCliManifest();
    const tempDir = await mkdtemp(join(tmpdir(), "shp-cli-test-"));
    const fakeShp = join(tempDir, "shp");
    try {
      await writeFile(
        fakeShp,
        [
          "#!/usr/bin/env sh",
          'if [ "$1" = "--help" ]; then',
          "  echo 'USAGE'",
          "  echo '  shp check [--changed-files changed.txt] <files>...'",
          "  echo '  shp coverage (--changed-files changed.txt) <files>...'",
          "  echo '  shp fmt [--check] <files>...'",
          "  echo '  shp update [--version VERSION] [--dry-run] [--path PATH]'",
          "  echo 'When no files are provided, Shape file commands scan shape/**/*.shape by default.'",
          "else",
          `  echo "${manifest.version}"`,
          "fi",
          ""
        ].join("\n")
      );
      await chmod(fakeShp, 0o755);

      const result = await runCli([
        "update",
        "--dry-run",
        "--version",
        manifest.version,
        "--path",
        fakeShp
      ]);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe(`shp ${manifest.version} is already installed\n`);
      expect(result.stderr).toBe("");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("refuses to update the Bun runtime when run from source", async () => {
    const result = await runCli(["update"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("refusing to update");
    expect(result.stderr).toContain("pass --path PATH");
    expect(result.stdout).toBe("");
  });

  test("reports unknown commands without a stack trace", async () => {
    const result = await runCli(["chek"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("No command registered");
    expect(result.stderr).toContain("check");
    expect(result.stderr).not.toContain("buildRouteScanner");
    expect(result.stdout).toBe("");
  });

  test("reports missing required positionals as usage errors", async () => {
    const result = await runCli(["explain"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("Expected at least 1 argument");
    expect(result.stderr).toContain("args");
    expect(result.stdout).toBe("");
  });

  test("documents reserved legacy graph symbols", async () => {
    const result = await runCli(["graph", "--help"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("symbols named all, show, or stats");
    expect(result.stdout).toContain("graph show SYMBOL");
    expect(result.stderr).toBe("");
  });

  test("preserves legacy graph invocation for a symbol named legacy", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "shp-cli-test-"));
    const shapeFile = join(tempDir, "legacy-symbol.shape");
    try {
      await writeFile(
        shapeFile,
        ["module legacy_symbol", "", "component legacy {", "}", ""].join("\n")
      );

      const result = await runCli(["graph", "legacy", shapeFile]);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("legacy (component)");
      expect(result.stdout).toContain("(no incident relations)");
      expect(result.stdout).not.toContain("Hypergraph");
      expect(result.stderr).toBe("");
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("prints the whole hypergraph", async () => {
    const result = await runCli(["graph", "fixtures/pass/hypercycle_acyclic/deps.shape"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Hypergraph");
    expect(result.stdout).toContain("coordinated_call AuditWritePath");
    expect(result.stdout).toContain("calls GatewayCallsAudit");
    expect(result.stderr).toBe("");
  });

  test("prints the whole hypergraph with the explicit all subcommand", async () => {
    const legacy = await runCli(["graph", "fixtures/pass/hypercycle_acyclic/deps.shape"]);
    const explicit = await runCli(["graph", "all", "fixtures/pass/hypercycle_acyclic/deps.shape"]);

    expect(explicit.exitCode).toBe(0);
    expect(explicit.stdout).toBe(legacy.stdout);
    expect(explicit.stderr).toBe("");
  });

  test("reports missing graph files without a stack trace", async () => {
    const result = await runCli(["graph", "fixtures/missing.shape"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("error: parse error");
    expect(result.stderr).toContain("fixtures/missing.shape");
    expect(result.stderr).not.toContain("parseModules");
    expect(result.stdout).toBe("");
  });

  test("prints hypergraph stats", async () => {
    const result = await runCli([
      "graph",
      "--stats",
      "fixtures/pass/hypercycle_acyclic/deps.shape"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Hypergraph stats");
    expect(result.stdout).toContain("hyperedges: 2");
    expect(result.stderr).toBe("");
  });

  test("prints hypergraph stats with the explicit stats subcommand", async () => {
    const legacy = await runCli([
      "graph",
      "--stats",
      "fixtures/pass/hypercycle_acyclic/deps.shape"
    ]);
    const explicit = await runCli([
      "graph",
      "stats",
      "fixtures/pass/hypercycle_acyclic/deps.shape"
    ]);

    expect(explicit.exitCode).toBe(0);
    expect(explicit.stdout).toBe(legacy.stdout);
    expect(explicit.stderr).toBe("");
  });

  test("rejects a symbol with hypergraph stats", async () => {
    const result = await runCli([
      "graph",
      "Gateway",
      "--stats",
      "fixtures/pass/hypercycle_acyclic/deps.shape"
    ]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("`shp graph --stats` does not accept a SYMBOL");
    expect(result.stdout).toBe("");
  });

  test("prints focused hypergraph incidence for a symbol", async () => {
    const result = await runCli([
      "graph",
      "Gateway",
      "fixtures/pass/hypercycle_acyclic/deps.shape"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Gateway (component)");
    expect(result.stdout).toContain("coordinated_call AuditWritePath");
    expect(result.stdout).toContain("calls GatewayCallsAudit");
    expect(result.stderr).toBe("");
  });

  test("prints focused hypergraph incidence with the explicit show subcommand", async () => {
    const legacy = await runCli([
      "graph",
      "Gateway",
      "fixtures/pass/hypercycle_acyclic/deps.shape"
    ]);
    const explicit = await runCli([
      "graph",
      "show",
      "Gateway",
      "fixtures/pass/hypercycle_acyclic/deps.shape"
    ]);

    expect(explicit.exitCode).toBe(0);
    expect(explicit.stdout).toBe(legacy.stdout);
    expect(explicit.stderr).toBe("");
  });

  test("filters focused hypergraph incidence by relation kind", async () => {
    const result = await runCli([
      "graph",
      "Gateway",
      "--kind",
      "calls",
      "fixtures/pass/hypercycle_acyclic/deps.shape"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Gateway (component)");
    expect(result.stdout).toContain("calls GatewayCallsAudit");
    expect(result.stdout).not.toContain("coordinated_call AuditWritePath");
    expect(result.stderr).toBe("");
  });

  test("filters whole hypergraph output by relation kind with the explicit all subcommand", async () => {
    const result = await runCli([
      "graph",
      "all",
      "--kind",
      "calls",
      "fixtures/pass/hypercycle_acyclic/deps.shape"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("calls GatewayCallsAudit");
    expect(result.stdout).not.toContain("coordinated_call AuditWritePath");
    expect(result.stderr).toBe("");
  });

  test("filters hypergraph stats by relation kind with the explicit stats subcommand", async () => {
    const result = await runCli([
      "graph",
      "stats",
      "--kind",
      "calls",
      "fixtures/pass/hypercycle_acyclic/deps.shape"
    ]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("filter: kind=calls");
    expect(result.stdout).toContain("calls: 1");
    expect(result.stderr).toBe("");
  });
});

type CliManifest = {
  version: string;
  bin: {
    shp: string;
  };
};

async function readCliManifest(): Promise<CliManifest> {
  const manifest: unknown = await Bun.file(
    resolve(repoRoot, "packages/shp-cli/package.json")
  ).json();
  if (!isCliManifest(manifest)) {
    throw new Error("packages/shp-cli/package.json is missing bin.shp");
  }
  return manifest;
}

function isCliManifest(value: unknown): value is CliManifest {
  if (typeof value !== "object" || value === null || !("version" in value) || !("bin" in value)) {
    return false;
  }

  const { bin } = value;
  return (
    typeof value.version === "string" &&
    typeof bin === "object" &&
    bin !== null &&
    "shp" in bin &&
    typeof bin.shp === "string"
  );
}

function guardedCriticShape(): string {
  return `module audit

component AuditStore {
  fn purgeOldEvents
    source ts("src/audit/purge.ts#purgeOldEvents")
    effects complete {
    }
}

memory PurgeShapeGuard : RefactorConstraint<fn AuditStore.purgeOldEvents> {
  applies_to fn AuditStore.purgeOldEvents
  status Explained
  confidence High
  summary "Purging must retain the reviewed failure behavior."
  guards { on_change require ReEvaluation<Self> }
  who { owner AuditTeam }
}
`;
}

function cleanCriticProposal(): string {
  return `module audit.update

component ProposedAuditStore {
  fn purgeOldEvents
    source ts("src/audit/purge.ts")
    effects complete {
      HardDelete<AuditEvent>
    }
}

reevaluation PurgeShapeRechecked {
  satisfies memory audit::PurgeShapeGuard
  outcome Confirmed
  summary "The reviewed purge behavior remains unchanged."
  evidence test("tests/audit/purge.test.ts")
  reviewer AuditTeam
  decided_on "2026-07-26"
}
`;
}

function cliAstJson(): unknown {
  return {
    language: "rust",
    files: [
      {
        path: "src/audit/store.rs",
        root: "root",
        nodes: [
          {
            id: "root",
            kind: "source_file",
            children: ["event", "store", "append"]
          },
          {
            id: "event",
            kind: "struct_item",
            attributes: { name: "AuditEvent" },
            text: "struct AuditEvent { id: String }"
          },
          {
            id: "store",
            kind: "struct_item",
            attributes: { name: "AuditStore" },
            text: "struct AuditStore { repo: AuditRepo }"
          },
          {
            id: "append",
            kind: "function_item",
            attributes: { name: "append_event" },
            text: "fn append_event(event: AuditEvent) {}"
          }
        ]
      }
    ]
  };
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

function git(cwd: string, args: string[]): void {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString()}`);
  }
}
