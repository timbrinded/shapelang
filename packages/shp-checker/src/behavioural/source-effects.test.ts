// Changed source checked against final forbids: the analyzer's hints for the
// changed files go into CheckOptions.sourceEffectHints, and a delete, truncate
// or drop whose static target names a protected resource fails the check,
// whatever the model claims about the code. Every case runs real source text
// through analyzeSourceText and pairs a failing input with one that differs only
// in the property under test.

import { describe, expect, test } from "bun:test";
import {
  analyzeSourceText,
  checkShapeModules,
  type CheckModuleInput,
  type CheckOptions
} from "../index.ts";
import {
  diagnosticKinds,
  expectOrderedFragments,
  lockedIntended,
  parseModuleOrThrow,
  render,
  requireDiagnostic,
  requireNoDiagnostic
} from "./harness.ts";

const GATE = "docs-site/src/content/docs/guides/analyzer.md (Gate)";
const DIAGNOSTIC =
  "docs-site/src/content/docs/reference/diagnostics.md (forbidden effect in source)";
const MOVES = "docs-site/src/content/docs/guides/keep-model-current.md (Moved files)";

const PURGE_DELETES = `import type { Database } from "../db";

export function purgeOldRevisions(db: Database, now: number): number {
  const old = db.selectFrom("revisions").filter((row) => now - Number(row.createdAt) > 90);
  for (const row of old) {
    db.deleteFrom("revisions", { id: row.id });
  }
  return old.length;
}
`;

const PURGE_TOMBSTONES = PURGE_DELETES.replace(
  `db.deleteFrom("revisions", { id: row.id });`,
  `db.insertInto("revision_tombstones", { revisionId: row.id });`
);

/** The writing app's history module; `purgeEffects` is the purge's declared effect list. */
const history = ({
  traits = " : AppendOnly",
  purgeEffects = "Read<Revision>",
  grants = "",
  storage = `  storage postgres.table("revisions")\n`
} = {}) => `module history

resource Revision${traits} {
${storage}}

component RevisionLog {
  owns Revision
  grants Append<Revision>
  grants Read<Revision>
${grants}  fn purgeOldRevisions
    source ts("src/history/purge.ts#purgeOldRevisions")
    effects complete {
      ${purgeEffects}
    }
}

implementation RevisionLogImpl {
  paths {
    "src/history/**/*.ts"
  }
  conforms_to RevisionLog
  on_change require shape_update
}

rationale RevisionsAreRecoverable : DesignRationale<resource Revision> {
  applies_to resource Revision
  why Recoverability
  summary "Writers must always be able to recover an earlier revision."
  who {
    owner HistoryTeam
  }
}
`;

const modules = (...sources: [string, string][]): CheckModuleInput[] =>
  sources.map(([filePath, source]) => ({ module: parseModuleOrThrow(source, filePath), filePath }));

const hints = (path: string, source: string) => analyzeSourceText(path, source);

const check = (model: string, sourceEffectHints: CheckOptions["sourceEffectHints"]) =>
  checkShapeModules(modules(["shape/history.shape", model]), {
    repoRoot: "/repo",
    sourceEffectHints
  });

describe("changed source checked against final forbids", () => {
  test(
    lockedIntended(
      "a hard delete of a protected table fails even when the model leaves it out, and names the decision",
      DIAGNOSTIC
    ),
    () => {
      const result = check(history(), hints("src/history/purge.ts", PURGE_DELETES));
      const diagnostic = requireDiagnostic(result, "forbidden_effect_in_source");
      expect(diagnostic).toMatchObject({
        sourcePath: "src/history/purge.ts",
        line: 6,
        effect: "HardDelete",
        target: "history::Revision",
        sourceTarget: "revisions",
        matchedBy: "storage",
        trait: "AppendOnly"
      });
      expect(diagnostic.decisions?.map((decision) => decision.name)).toEqual([
        "history::RevisionsAreRecoverable"
      ]);
      expectOrderedFragments(render(result), [
        "error: forbidden effect in source",
        "This change touches src/history/purge.ts, which performs HardDelete on resource Revision.",
        "src/history/purge.ts:6 targets revisions, the storage of Revision.",
        "Revision has trait AppendOnly.",
        "AppendOnly forbids final HardDelete<Revision>.",
        `evidence: db.deleteFrom("revisions", { id: row.id });`,
        "Decision (rationale RevisionsAreRecoverable, why Recoverability, owner HistoryTeam)",
        "caused by:",
        "src/history/purge.ts:6: HardDelete on revisions",
        "standard prelude: trait AppendOnly forbids final HardDelete<T>",
        "Errors from recorded decisions: forbidden effect in source."
      ]);

      // The same purge that tombstones instead gives the analyzer nothing to report.
      const tombstones = check(history(), hints("src/history/purge.ts", PURGE_TOMBSTONES));
      expect(tombstones.exitCode).toBe(0);
    }
  );

  test(
    lockedIntended(
      "an honestly declared forbidden effect is reported once, against the function that declares it",
      DIAGNOSTIC
    ),
    () => {
      const declared = check(
        history({
          purgeEffects: `HardDelete<Revision>\n        evidence ts("src/history/purge.ts#purgeOldRevisions")`
        }),
        hints("src/history/purge.ts", PURGE_DELETES)
      );
      expect(diagnosticKinds(declared)).toEqual(["final_forbidden_effect"]);

      // Declared for another file, the delete in this file is still its own error.
      const declaredElsewhere = check(
        history({ purgeEffects: "HardDelete<Revision>" }),
        hints("src/jobs/purge.ts", PURGE_DELETES)
      );
      expect(diagnosticKinds(declaredElsewhere)).toEqual([
        "final_forbidden_effect",
        "forbidden_effect_in_source"
      ]);
    }
  );

  test(
    lockedIntended(
      "test files and a migration's down function are skipped; the same calls elsewhere fail",
      GATE
    ),
    () => {
      const teardown = `afterEach(() => db.deleteFrom("revisions"));\n`;
      expect(check(history(), hints("tests/history/log.test.ts", teardown)).exitCode).toBe(0);
      expect(check(history(), hints("src/history/__tests__/log.ts", teardown)).exitCode).toBe(0);
      requireDiagnostic(
        check(history(), hints("src/history/teardown.ts", teardown)),
        "forbidden_effect_in_source"
      );

      const migration = (name: string) =>
        `export async function ${name}(db: Kysely<unknown>): Promise<void> {\n  await db.schema.dropTable("revisions").execute();\n}\n`;
      expect(
        check(history(), hints("migrations/001_revisions.ts", migration("down"))).exitCode
      ).toBe(0);
      const up = requireDiagnostic(
        check(history(), hints("migrations/001_revisions.ts", migration("up"))),
        "forbidden_effect_in_source"
      );
      expect(up.effect).toBe("DropStorage");
    }
  );

  test(
    lockedIntended(
      "only a static target that names a resource with a final forbid on the effect counts",
      GATE
    ),
    () => {
      // A table held in a variable gives the analyzer no target.
      const variable = `const table = "revisions";\ndb.deleteFrom(table);\n`;
      expect(check(history(), hints("src/jobs/cleanup.ts", variable)).exitCode).toBe(0);

      // Without AppendOnly nothing forbids the delete.
      const unprotected = check(
        history({ traits: "" }),
        hints("src/history/purge.ts", PURGE_DELETES)
      );
      requireNoDiagnostic(unprotected, "forbidden_effect_in_source");

      // Another table is another resource.
      const tombstoneDelete = `db.deleteFrom("revision_tombstones");\n`;
      expect(check(history(), hints("src/jobs/cleanup.ts", tombstoneDelete)).exitCode).toBe(0);
    }
  );

  test(
    lockedIntended(
      "SQL and library targets match storage with or without a schema, and the resource name when it has no storage",
      GATE
    ),
    () => {
      const sql = `DELETE FROM public.revisions WHERE created_at < now() - interval '1 year';\n`;
      requireDiagnostic(
        check(history(), hints("migrations/002_prune.sql", sql)),
        "forbidden_effect_in_source"
      );
      const otherSchemaTable = `DELETE FROM public.revision_tombstones;\n`;
      expect(check(history(), hints("migrations/003_prune.sql", otherSchemaTable)).exitCode).toBe(
        0
      );

      const truncate = `await db.truncate("public.revisions");\n`;
      expect(
        requireDiagnostic(
          check(history(), hints("src/jobs/reset.ts", truncate)),
          "forbidden_effect_in_source"
        ).effect
      ).toBe("Truncate");

      const byName = requireDiagnostic(
        check(
          history({ storage: "" }),
          hints("migrations/004_prune.sql", `DELETE FROM revision;\n`)
        ),
        "forbidden_effect_in_source"
      );
      expect(byName.matchedBy).toBe("name");
      expect(
        check(
          history({ storage: "" }),
          hints("migrations/004_prune.sql", `DELETE FROM revisions;\n`)
        ).exitCode
      ).toBe(0);
    }
  );

  test(
    lockedIntended(
      "removing AppendOnly in the same change is reported as rule loosening of the source check",
      "docs-site/src/content/docs/reference/cli.md (Rule loosening and decision edits)"
    ),
    () => {
      const sourceEffectHints = hints("src/history/purge.ts", PURGE_DELETES);
      const result = checkShapeModules(modules(["shape/history.shape", history({ traits: "" })]), {
        repoRoot: "/repo",
        sourceEffectHints,
        checkLoosening: true,
        baseModules: modules(["shape/history.shape", history()])
      });
      const loosening = requireDiagnostic(result, "rule_loosening");
      expect(loosening.edit).toBe("removes trait AppendOnly from resource Revision");
      expect(loosening.silenced.map((diagnostic) => diagnostic.kind)).toEqual([
        "forbidden_effect_in_source"
      ]);
    }
  );

  test(
    lockedIntended(
      "a change entry that replaces an honest declaration does not hide the delete",
      DIAGNOSTIC
    ),
    () => {
      const honest = history({
        grants: "  grants HardDelete<Revision>\n",
        purgeEffects: "HardDelete<Revision>"
      });
      const tidy = `module history

change TidyRevisionLog {
  modify component RevisionLog {
    owns Revision
    grants Append<Revision>
    grants Read<Revision>
    fn purgeOldRevisions
      source ts("src/history/purge.ts#purgeOldRevisions")
      effects complete {
        Read<Revision>
      }
  }
}
`;
      const sourceEffectHints = hints("src/history/purge.ts", PURGE_DELETES);
      const replaced = checkShapeModules(
        modules(["shape/history.shape", honest], ["shape/history_tidy.shape", tidy]),
        { repoRoot: "/repo", sourceEffectHints }
      );
      expect(diagnosticKinds(replaced)).toEqual(["forbidden_effect_in_source"]);

      const alone = checkShapeModules(modules(["shape/history.shape", honest]), {
        repoRoot: "/repo",
        sourceEffectHints
      });
      expect(diagnosticKinds(alone)).toEqual(["final_forbidden_effect"]);
    }
  );
});

describe("changed-file list checks", () => {
  test(
    lockedIntended(
      "a moved file is covered when the function whose source named it now names the new path; a removed function leaves it uncovered",
      MOVES
    ),
    () => {
      const at = (path: string) =>
        history().replace("src/history/purge.ts#purgeOldRevisions", `${path}#purgeOldRevisions`);
      const changedFiles = [
        "shape/history.shape",
        "src/history/purge.ts",
        "src/history/retention.ts"
      ];
      const moved = checkShapeModules(
        modules(["shape/history.shape", at("src/history/retention.ts")]),
        {
          repoRoot: "/repo",
          changedFiles,
          baseModules: modules(["shape/history.shape", at("src/history/purge.ts")])
        }
      );
      expect(moved.exitCode).toBe(0);

      const removed = checkShapeModules(
        modules([
          "shape/history.shape",
          at("src/history/retention.ts").replace(/  fn purgeOldRevisions[\s\S]*?\n    \}\n/, "")
        ]),
        {
          repoRoot: "/repo",
          changedFiles,
          baseModules: modules(["shape/history.shape", at("src/history/purge.ts")])
        }
      );
      expect(requireDiagnostic(removed, "missing_shape_update").changedFile).toBe(
        "src/history/purge.ts"
      );
    }
  );

  test(
    lockedIntended(
      "a changed-file list with source files and a model that governs no path warns that nothing was checked",
      "docs-site/src/content/docs/reference/diagnostics.md (no implementation governs source paths)"
    ),
    () => {
      const ungoverned = history().replace(/implementation RevisionLogImpl[\s\S]*?\n\}\n/, "");
      const result = checkShapeModules(modules(["shape/history.shape", ungoverned]), {
        repoRoot: "/repo",
        changedFiles: ["src/history/purge.ts"]
      });
      expect(result.exitCode).toBe(0);
      expect(requireDiagnostic(result, "ungoverned_changed_files").sourceFileCount).toBe(1);

      const shapeOnly = checkShapeModules(modules(["shape/history.shape", ungoverned]), {
        repoRoot: "/repo",
        changedFiles: ["shape/history.shape"]
      });
      requireNoDiagnostic(shapeOnly, "ungoverned_changed_files");

      const governed = checkShapeModules(modules(["shape/history.shape", history()]), {
        repoRoot: "/repo",
        changedFiles: ["shape/history.shape", "src/history/purge.ts"]
      });
      requireNoDiagnostic(governed, "ungoverned_changed_files");
    }
  );
});
