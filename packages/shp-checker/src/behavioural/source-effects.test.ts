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
      "test code and a migration's rollback are skipped; the same calls elsewhere fail",
      GATE
    ),
    () => {
      const teardown = `afterEach(() => db.deleteFrom("revisions"));\n`;
      for (const path of [
        "src/history/log.test.ts",
        "src/history/__tests__/log.ts",
        "tests/support/reset-database.ts",
        "test/setup.ts"
      ]) {
        expect(check(history(), hints(path, teardown)).exitCode).toBe(0);
      }
      requireDiagnostic(
        check(history(), hints("src/history/teardown.ts", teardown)),
        "forbidden_effect_in_source"
      );

      const migration = (name: string) =>
        `export async function ${name}(db: Kysely<unknown>): Promise<void> {\n  await db.schema.dropTable("revisions").execute();\n}\n`;
      const up = requireDiagnostic(
        check(history(), hints("migrations/001_revisions.ts", migration("up"))),
        "forbidden_effect_in_source"
      );
      expect(up.effect).toBe("DropStorage");

      const rollbacks: [string, string][] = [
        ["migrations/001_revisions.ts", migration("down")],
        [
          "migrations/002_revisions.js",
          `exports.up = function (knex) {\n  return knex.schema.createTable("revisions", () => {});\n};\n\nexports.down = function (knex) {\n  return knex.schema.dropTable("revisions");\n};\n`
        ],
        [
          "src/migration/003_revisions.cjs",
          `module.exports = {\n  down: async (queryInterface) => queryInterface.dropTable("revisions"),\n};\n`
        ],
        [
          "migrations/004_revisions.ts",
          `export async function down(db: Kysely<unknown>): Promise<void> {\n  const dropAll = async () => {\n    await db.schema.dropTable("revisions").execute();\n  };\n  await dropAll();\n}\n`
        ],
        ["migrations/005_revisions.down.sql", `DROP TABLE revisions;\n`],
        [
          "db/migrations/006_revisions.sql",
          `-- migrate:up\nCREATE TABLE revisions (id text);\n\n-- migrate:down\nDROP TABLE revisions;\n`
        ]
      ];
      for (const [path, source] of rollbacks) {
        expect(check(history(), hints(path, source)).exitCode).toBe(0);
      }

      // Rollback code counts only in a migration file; a purge named `down`
      // elsewhere, or a drop in a migration's up section, still fails.
      requireDiagnostic(
        check(history(), hints("src/jobs/retention.ts", migration("down"))),
        "forbidden_effect_in_source"
      );
      requireDiagnostic(
        check(
          history(),
          hints(
            "db/migrations/007_revisions.sql",
            `-- migrate:up\nDROP TABLE revisions;\n\n-- migrate:down\nCREATE TABLE revisions (id text);\n`
          )
        ),
        "forbidden_effect_in_source"
      );
    }
  );

  test(
    lockedIntended(
      "only a static target that names a resource with a final forbid on the effect counts",
      GATE
    ),
    () => {
      const path = "src/jobs/cleanup.ts";
      const constant = `const table = "revisions";\ndb.deleteFrom(table);\n`;
      const resolved = requireDiagnostic(
        check(history(), hints(path, constant)),
        "forbidden_effect_in_source"
      );
      expect(resolved).toMatchObject({
        sourceTarget: "revisions",
        line: 2,
        evidence: "db.deleteFrom(table);"
      });
      for (const variable of [
        `let table = "revisions"; db.deleteFrom(table);`,
        `const table = getName(); db.deleteFrom(table);`,
        `const table = "revisions"; function clear(table: string) { db.deleteFrom(table); }`,
        `const table = "revisions"; {const table = "other"; db.deleteFrom(table);}`,
        `const table = "revisions"; db.deleteFrom(table + "_temporary");`,
        `const table = "revisions"; db.deleteFrom(options.table);`
      ])
        expect(check(history(), hints(path, variable)).exitCode).toBe(0);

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
      "changing or removing a resource's storage so a delete no longer matches it is reported as rule loosening",
      "docs-site/src/content/docs/reference/cli.md (Rule loosening and decision edits)"
    ),
    () => {
      const withStorage = (storage: string, sourceEffectHints: CheckOptions["sourceEffectHints"]) =>
        checkShapeModules(modules(["shape/history.shape", history({ storage })]), {
          repoRoot: "/repo",
          sourceEffectHints,
          checkLoosening: true,
          baseModules: modules(["shape/history.shape", history()])
        });
      const deletes = hints("src/jobs/compact.ts", `db.deleteFrom("revisions");\n`);
      for (const storage of [`  storage postgres.table("revision_rows")\n`, ""]) {
        const loosening = requireDiagnostic(withStorage(storage, deletes), "rule_loosening");
        expect(loosening.edit).toBe(
          `removes storage postgres.table("revisions") from resource Revision`
        );
        expect(loosening.silenced.map((diagnostic) => diagnostic.kind)).toEqual([
          "forbidden_effect_in_source"
        ]);
      }

      // A table rename whose code deletes nothing silences nothing.
      const renamed = withStorage(`  storage postgres.table("revision_rows")\n`, []);
      requireNoDiagnostic(renamed, "rule_loosening");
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
      "a deleted file is covered when the function whose source named it now names the new path; a file that still exists, or a removed function, leaves it uncovered",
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
      const repointed = (deletedFiles: string[]) =>
        checkShapeModules(modules(["shape/history.shape", at("src/history/retention.ts")]), {
          repoRoot: "/repo",
          changedFiles,
          deletedFiles,
          baseModules: modules(["shape/history.shape", at("src/history/purge.ts")])
        });
      expect(repointed(["src/history/purge.ts"]).exitCode).toBe(0);

      // Edited in place and left behind, the old file is no longer cited by anything.
      expect(requireDiagnostic(repointed([]), "missing_shape_update").changedFile).toBe(
        "src/history/purge.ts"
      );

      const removed = checkShapeModules(
        modules([
          "shape/history.shape",
          at("src/history/retention.ts").replace(/  fn purgeOldRevisions[\s\S]*?\n    \}\n/, "")
        ]),
        {
          repoRoot: "/repo",
          changedFiles,
          deletedFiles: ["src/history/purge.ts"],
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
      expect(requireDiagnostic(result, "ungoverned_changed_files").changedFileCount).toBe(1);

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

test(
  lockedIntended(
    "SQL stored in a local constant is checked at its use, including the sink and rollback rules",
    GATE
  ),
  () => {
    const path = "src/migrations/revisions.ts";
    const prefix = 'const query = "DELETE FROM revisions";\nconst sqlText = query as const;\n';
    const call = "db.execute(sqlText);";
    const observed = hints(path, prefix + "function up() {\n  " + call + "\n}");
    expect(observed).toMatchObject([
      { line: 4, sourceAnchor: "up", target: "revisions", evidence: call }
    ]);
    requireDiagnostic(check(history(), observed), "forbidden_effect_in_source");
    const mixed = 'const update = "SELECT 1; DROP TABLE revisions";\n';
    requireDiagnostic(
      check(history(), hints(path, mixed + "db.execute(update)")),
      "forbidden_effect_in_source"
    );
    expect(hints(path, mixed + "client.query(update)")).toEqual([]);
    const truncate = hints(
      path,
      'const tables = "TRUNCATE revisions, transient";\nclient.raw(tables);'
    );
    expect(truncate.map((hint) => hint.target)).toEqual(["revisions", "transient"]);
    for (const other of [
      prefix,
      prefix + "function down() { " + call + " }",
      prefix + "function up(sqlText: string) { " + call + " }",
      prefix + "db.execute(sqlText + extra)",
      prefix + "log.debug(sqlText)",
      prefix.replace("DELETE FROM revisions", "DELETE FROM temporary") + call,
      prefix.replace("const sqlText", "let sqlText") + call,
      prefix + "{ const sqlText = 'SELECT 1'; " + call + " }"
    ])
      expect(check(history(), hints(path, other)).ok).toBe(true);
  }
);

test(
  lockedIntended(
    "static arguments remain visible through type annotations and parentheses at the call",
    GATE
  ),
  () => {
    const path = "src/jobs/cleanup.ts";
    const prefix = 'const table = "revisions"; ';
    for (const argument of [
      "(table)",
      "(table as string)",
      "table!",
      "table satisfies string",
      "((table))"
    ]) {
      requireDiagnostic(
        check(history(), hints(path, prefix + "db.deleteFrom(" + argument + ")")),
        "forbidden_effect_in_source"
      );
    }
    for (const literal of ['("revisions")', '"revisions" as const']) {
      requireDiagnostic(
        check(history(), hints(path, "db.deleteFrom(" + literal + ")")),
        "forbidden_effect_in_source"
      );
    }
    for (const argument of [
      "(options.table)",
      "(table + suffix)",
      "(flag ? table : other)",
      "(lookup(table))"
    ]) {
      expect(check(history(), hints(path, prefix + "db.deleteFrom(" + argument + ")")).ok).toBe(
        true
      );
    }
  }
);
