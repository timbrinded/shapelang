// Declaration integrity: a declaration must not silently change what the
// reviewer reads. A trait named after a prelude trait, a second fn with the
// same name, a change entry that bypasses a guard, two change entries for one
// target, and a decision written into a generated AST file each turned a
// failing model into a passing one without a visible edit to the decision.
// Every case is a committed fixture under fixtures/fail, written in the docs'
// writing-app example, paired with a control that the same mechanism accepts.

import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Glob } from "bun";
import {
  checkShapeFiles,
  checkShapeModules,
  formatShapeSource,
  type CheckModuleInput,
  type CheckResult,
  type Fact
} from "../index.ts";
import {
  diagnosticKinds,
  lockedIntended,
  parseModuleOrThrow,
  render,
  requireDiagnostic,
  requireNoDiagnostic
} from "./harness.ts";

const repoRoot = resolve(import.meta.dir, "../../../..");
const fixture = (rel: string): string => resolve(repoRoot, "fixtures/fail", rel);

const PRELUDE_ANCHOR = "docs-site/src/content/docs/concepts/effect-model.md (Prelude traits)";
const DUPLICATE_ANCHOR = "docs-site/src/content/docs/reference/diagnostics.md (duplicate <kind>)";
const CHANGE_ANCHOR = "docs-site/src/content/docs/reference/language-syntax.md (change)";
const GENERATED_ANCHOR = "docs-site/src/content/docs/guides/ast-drafts.md (generated modules)";

async function check(paths: string[], options: { repoRoot?: string } = {}): Promise<CheckResult> {
  return checkShapeFiles(paths.map(fixture), { includeFacts: true, ...options });
}

function effectsOf(result: CheckResult, component: string, functionName: string): string[] {
  return (result.facts ?? [])
    .filter(
      (fact): fact is Extract<Fact, { kind: "effect" }> =>
        fact.kind === "effect" && fact.component === component && fact.functionName === functionName
    )
    .map((fact) => `${fact.effect}<${fact.target}>`)
    .sort();
}

async function inputs(paths: string[]): Promise<CheckModuleInput[]> {
  return Promise.all(
    paths.map(async (path) => ({
      module: parseModuleOrThrow(await readFile(fixture(path), "utf8"), path),
      filePath: path,
      origin: "authored" as const
    }))
  );
}

describe("declaration integrity", () => {
  test(
    lockedIntended(
      "a trait with a prelude name that leaves out a prelude final forbid is rejected, in a module and in a file with no module, and the forbid still applies",
      PRELUDE_ANCHOR
    ),
    async () => {
      const result = await check([
        "prelude_trait_shadowed/common.shape",
        "prelude_trait_shadowed/history.shape",
        "prelude_trait_shadowed/publishing.shape"
      ]);
      const weakened = result.diagnostics.filter(
        (diagnostic) => diagnostic.kind === "weakened_prelude_trait"
      );
      expect(
        weakened.map((diagnostic) =>
          diagnostic.kind === "weakened_prelude_trait"
            ? [diagnostic.trait, diagnostic.preludeTrait, diagnostic.missing.join(", ")]
            : []
        )
      ).toEqual([
        ["AppendOnly", "AppendOnly", "Truncate<T>, DropStorage<T>"],
        ["history::AppendOnly", "AppendOnly", "HardDelete<T>, Truncate<T>, DropStorage<T>"]
      ]);
      // The left-out forbids stay in force: HardDelete through the module's
      // own empty trait, Truncate through the module-less redeclaration.
      expect(
        result.diagnostics.flatMap((diagnostic) =>
          diagnostic.kind === "final_forbidden_effect"
            ? [`${diagnostic.effect}<${diagnostic.target}>`]
            : []
        )
      ).toEqual(["Truncate<publishing::Story>", "HardDelete<history::Revision>"]);

      // Control: a trait that restates every prelude final forbid is accepted.
      const restated = await checkShapeFiles([
        resolve(repoRoot, "fixtures/fail/append_only_hard_delete/audit.shape")
      ]);
      requireNoDiagnostic(restated, "weakened_prelude_trait");
      requireDiagnostic(restated, "final_forbidden_effect");
    }
  );

  test(
    lockedIntended(
      "a change entry cannot remove a prelude trait, and a local trait it removes is removed",
      PRELUDE_ANCHOR
    ),
    async () => {
      const result = await check([
        "prelude_trait_removed_by_change/feed.shape",
        "prelude_trait_removed_by_change/history.shape"
      ]);
      const invalid = requireDiagnostic(result, "invalid_change");
      expect([invalid.change, invalid.reason]).toEqual([
        "tidy_traits",
        "it cannot remove the prelude trait AppendOnly, because prelude traits apply to every module"
      ]);
      requireDiagnostic(result, "final_forbidden_effect");

      // Control: removing a trait the model declares itself still applies.
      const local = checkShapeModules([
        parseModuleOrThrow(
          [
            "module history",
            "",
            "trait Archived<T: Resource> {",
            "  forbid final HardDelete<T>",
            "}",
            "",
            "resource Revision : Archived",
            "",
            "component RevisionLog {",
            "  grants HardDelete<Revision>",
            "  fn purgeOldRevisions",
            "    effects complete {",
            "      HardDelete<Revision>",
            "    }",
            "}",
            "",
            "change tidy_traits {",
            "  remove trait Archived",
            "}",
            ""
          ].join("\n")
        )
      ]);
      requireNoDiagnostic(local, "invalid_change");
      requireNoDiagnostic(local, "final_forbidden_effect");
    }
  );

  test(
    lockedIntended(
      "a second fn with the same name is a duplicate and the first declaration is the one checked",
      DUPLICATE_ANCHOR
    ),
    async () => {
      const result = await check(["duplicate_fn/history.shape"]);
      const duplicate = requireDiagnostic(result, "duplicate_declaration");
      expect([duplicate.declarationKind, duplicate.name]).toEqual([
        "fn",
        "history::RevisionLog.purgeOldRevisions"
      ]);
      expect(effectsOf(result, "history::RevisionLog", "purgeOldRevisions")).toEqual([
        "HardDelete<history::Revision>",
        "Read<history::Revision>"
      ]);
      requireDiagnostic(result, "final_forbidden_effect");

      // Control: with the copies swapped, the first one claims only Read, so
      // the check reads Read; the duplicate is still reported.
      const source = await readFile(fixture("duplicate_fn/history.shape"), "utf8");
      const [head, first, second] = source.split("  fn purgeOldRevisions\n");
      const swapped = checkShapeModules(
        [
          parseModuleOrThrow(
            `${head}  fn purgeOldRevisions\n${second!.replace(/\n}\n$/, "\n")}  fn purgeOldRevisions\n${first}}\n`
          )
        ],
        { includeFacts: true }
      );
      requireDiagnostic(swapped, "duplicate_declaration");
      requireNoDiagnostic(swapped, "final_forbidden_effect");
      expect(effectsOf(swapped, "history::RevisionLog", "purgeOldRevisions")).toEqual([
        "Read<history::Revision>"
      ]);
    }
  );

  test(
    lockedIntended(
      "add fn on an existing function is not applied, so it cannot rewrite a guarded function without its guard",
      CHANGE_ANCHOR
    ),
    async () => {
      const result = await check(["add_fn_overwrites_guarded/editor.shape"]);
      const invalid = requireDiagnostic(result, "invalid_change");
      expect(invalid.reason).toBe(
        "add fn Editor.mergeAutosaves names an existing function; use modify fn so its guards apply"
      );
      expect(effectsOf(result, "editor::Editor", "mergeAutosaves")).toEqual([
        "Read<editor::Autosave>"
      ]);

      // Control: the same entry under modify fn is applied and fires the guard.
      const source = await readFile(fixture("add_fn_overwrites_guarded/editor.shape"), "utf8");
      const modified = checkShapeModules(
        [parseModuleOrThrow(source.replace("  add fn Editor", "  modify fn Editor"))],
        { includeFacts: true }
      );
      requireNoDiagnostic(modified, "invalid_change");
      expect(requireDiagnostic(modified, "guarded_shape_changed").target).toBe(
        "editor::Editor.mergeAutosaves"
      );
      expect(effectsOf(modified, "editor::Editor", "mergeAutosaves")).toEqual([
        "Update<editor::Autosave>"
      ]);
    }
  );

  test(
    lockedIntended(
      "modify component fires the guard of each function it rewrites, and only those",
      CHANGE_ANCHOR
    ),
    async () => {
      const result = await check(["modify_component_rewrites_guarded_fn/editor.shape"]);
      const guarded = requireDiagnostic(result, "guarded_shape_changed");
      expect([guarded.targetKind, guarded.target, guarded.guard]).toEqual([
        "fn",
        "editor::Editor.mergeAutosaves",
        "editor::MergeRefactorConstraint"
      ]);
      expect(
        result.diagnostics.filter((diagnostic) => diagnostic.kind === "guarded_shape_changed")
      ).toHaveLength(1);

      // Control: restating the guarded function unchanged does not fire it.
      const source = await readFile(
        fixture("modify_component_rewrites_guarded_fn/editor.shape"),
        "utf8"
      );
      const [declarations, change] = source.split("change MergeInPlace");
      const unchanged = checkShapeModules([
        parseModuleOrThrow(
          `${declarations}change MergeInPlace${change!.replace(
            "        Update<Autosave>",
            "        Read<Autosave>"
          )}`
        )
      ]);
      expect(diagnosticKinds(unchanged)).toEqual([]);

      // Removing the component drops the function, which fires its guard too.
      const removed = checkShapeModules([
        parseModuleOrThrow(`${declarations}change DropEditor {\n  remove component Editor\n}\n`)
      ]);
      expect(requireDiagnostic(removed, "guarded_shape_changed").target).toBe(
        "editor::Editor.mergeAutosaves"
      );
    }
  );

  test(
    lockedIntended(
      "two change entries for one target are a conflict, neither is applied, and the output is the same in every file and entry order",
      CHANGE_ANCHOR
    ),
    async () => {
      const files = [
        "conflicting_change/history.shape",
        "conflicting_change/a.shape",
        "conflicting_change/b.shape"
      ];
      const forward = await inputs(files);
      const outputs = [forward, [...forward].reverse()].map((order) =>
        render(checkShapeModules(order))
      );
      // shp fmt may reorder a file's declarations; formatted files read the same.
      const formatted = await Promise.all(
        files.map(async (path) => {
          const result = formatShapeSource(await readFile(fixture(path), "utf8"), path);
          if (!result.ok) {
            throw new Error(`${path} does not format`);
          }
          return { module: parseModuleOrThrow(result.formatted, path), filePath: path };
        })
      );
      outputs.push(render(checkShapeModules(formatted)));
      expect(new Set(outputs).size).toBe(1);

      const result = checkShapeModules(forward);
      const conflict = requireDiagnostic(result, "conflicting_change");
      expect([conflict.targetKind, conflict.target, conflict.causedBy]).toEqual([
        "fn",
        "history::RevisionLog.purgeOldRevisions",
        [
          "conflicting_change/a.shape: change PurgeExpired modify fn RevisionLog.purgeOldRevisions",
          "conflicting_change/b.shape: change PurgeReadsOnly modify fn RevisionLog.purgeOldRevisions"
        ]
      ]);
      expect(diagnosticKinds(result)).toEqual(["conflicting_change"]);

      // Within one change block, both entry orders, before and after shp fmt
      // sorts them, give the same output.
      const block = (first: string, second: string): string =>
        [
          "module history",
          "",
          "change Purge {",
          `  modify fn RevisionLog.purgeOldRevisions\n    effects complete {\n      ${first}<Revision>\n    }`,
          `  modify fn RevisionLog.purgeOldRevisions\n    effects complete {\n      ${second}<Revision>\n    }`,
          "}",
          ""
        ].join("\n");
      const [history] = forward;
      const oneBlock = [block("Read", "HardDelete"), block("HardDelete", "Read")].map((source) =>
        render(
          checkShapeModules([
            history!,
            { module: parseModuleOrThrow(source, "purge.shape"), filePath: "purge.shape" }
          ])
        )
      );
      expect(oneBlock[0]).toBe(oneBlock[1]);
      expect(oneBlock[0]).toContain("error: conflicting change");

      // Control: one entry alone is applied, and its HardDelete is caught.
      const single = checkShapeModules(forward.slice(0, 2));
      requireNoDiagnostic(single, "conflicting_change");
      requireDiagnostic(single, "final_forbidden_effect");
    }
  );

  test(
    lockedIntended(
      "a generated AST module may not hold a change or a rule, and the authored rule it rewrites still holds",
      GENERATED_ANCHOR
    ),
    async () => {
      const root = fixture("generated_change_block");
      const paths = ["shape/feed.shape", "shape/generated/ast/src/feed/recommender.shape"];
      const result = await checkShapeFiles(
        paths.map((path) => resolve(root, path)),
        { repoRoot: root }
      );
      expect(
        result.diagnostics.flatMap((diagnostic) =>
          diagnostic.kind === "invalid_generated_declaration" ? [diagnostic.declaration] : []
        )
      ).toEqual(["change GeneratedCleanup", "rule no_recommender_to_feed"]);
      expect(requireDiagnostic(result, "forbidden_path").rule).toBe("feed::no_feed_to_drafts");

      // Control: the same file outside shape/generated/ast is authored, so its
      // change applies and narrows the rule; this is what the loosening check
      // and review read.
      const authored = await checkShapeFiles(
        paths.map((path) => resolve(root, path)),
        { repoRoot: resolve(root, "shape") }
      );
      requireNoDiagnostic(authored, "invalid_generated_declaration");
      requireNoDiagnostic(authored, "forbidden_path");
    }
  );

  test(
    lockedIntended(
      "every generated AST module committed in this repository holds only declarations a generated module may hold",
      GENERATED_ANCHOR
    ),
    async () => {
      const directory = resolve(repoRoot, "shape/generated/ast");
      const paths: string[] = [];
      for await (const path of new Glob("**/*.shape").scan({ cwd: directory })) {
        paths.push(resolve(directory, path));
      }
      expect(paths.length).toBeGreaterThan(0);
      const result = await checkShapeFiles(paths, { repoRoot });
      requireNoDiagnostic(result, "invalid_generated_declaration");
    }
  );
});
