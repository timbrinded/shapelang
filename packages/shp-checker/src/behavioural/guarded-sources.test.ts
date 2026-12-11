// Guards on edited function sources: an `on_change require ReEvaluation` guard
// on a function fires when the function's `source` file is in the changed-file
// list, and only a reevaluation written for this change clears it. Each firing
// case is paired with a control that differs only in the changed files or in
// whether the reevaluation is new, so a check that ignored either would fail.

import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { checkShapeModules, type CheckModuleInput, type CheckOptions } from "../index.ts";
import {
  lockedIntended,
  parseModuleOrThrow,
  render,
  expectOrderedFragments,
  requireDiagnostic,
  requireNoDiagnostic
} from "./harness.ts";

const ANCHOR =
  "docs-site/src/content/docs/concepts/design-memory.md (When the guarded code changes)";
const CHANGE_CURRENCY_ANCHOR =
  "docs-site/src/content/docs/concepts/design-memory.md (Reevaluations)";

const editor = (extra = "", protects = "") => `module editor

resource Autosave

component Editor {
  owns Autosave
  grants Read<Autosave>
  fn listAutosaves
    source ts("src/editor/list.ts#listAutosaves")
    effects complete {
      Read<Autosave>
    }
  fn mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
}

memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "The sync library sends autosaves out of order, so keep the sort."
  who {
    owner EditorTeam
  }
${protects}  guards {
    on_change require ReEvaluation<Self>
  }
}
${extra}`;

const reevaluation = (summary: string, evidence = 'evidence test("src/editor/merge.test.ts")') => `
reevaluation MergeRechecked {
  satisfies memory MergeRefactorConstraint
  outcome Confirmed
  summary "${summary}"
  reviewer EditorTeam
  decided_on "2026-09-28"
  ${evidence}
}
`;

const modifyMerge = `
change RefactorMerge {
  modify fn Editor.mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
}
`;

const input = (source: string, filePath = "shape/editor.shape"): CheckModuleInput[] => [
  { module: parseModuleOrThrow(source, filePath), filePath }
];

const check = (source: string, options: CheckOptions = {}) =>
  checkShapeModules(input(source), { repoRoot: "/repo", ...options });

describe("guards on edited function sources", () => {
  test(
    lockedIntended(
      "editing a guarded function's source file fires its guard; other files and no list do not",
      ANCHOR
    ),
    () => {
      const fired = check(editor(), { changedFiles: ["src/editor/merge.ts"] });
      const diagnostic = requireDiagnostic(fired, "guarded_source_changed");
      expect(diagnostic.changedFile).toBe("src/editor/merge.ts");
      expect(diagnostic.guard).toBe("editor::MergeRefactorConstraint");
      expect(diagnostic.target).toBe("editor::Editor.mergeAutosaves");
      expect(fired.exitCode).toBe(1);
      expectOrderedFragments(render(fired), [
        "error: guarded source changed",
        "src/editor/merge.ts changed. It is the source of fn Editor.mergeAutosaves",
        'Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."',
        "keep this behaviour, or leave src/editor/merge.ts unchanged;",
        "add a reevaluation satisfying memory MergeRefactorConstraint, written for this change, whose summary says how;",
        "if it drops the decision, stop and ask EditorTeam.",
        "caused by:",
        "shape/editor.shape: fn Editor.mergeAutosaves",
        "shape/editor.shape: memory MergeRefactorConstraint guards on_change require ReEvaluation<Self>"
      ]);

      // Controls: an unguarded file in the same component, and no list at all.
      expect(check(editor(), { changedFiles: ["src/editor/list.ts"] }).exitCode).toBe(0);
      expect(check(editor()).exitCode).toBe(0);
    }
  );

  test(
    lockedIntended(
      "a source written as an absolute path under the repository root matches the relative changed file",
      ANCHOR
    ),
    () => {
      const absolute = editor().replace(
        'source ts("src/editor/merge.ts#mergeAutosaves")',
        'source ts("/repo/src/editor/merge.ts#mergeAutosaves")'
      );
      const diagnostic = requireDiagnostic(
        check(absolute, { changedFiles: ["src/editor/merge.ts"] }),
        "guarded_source_changed"
      );
      expect(diagnostic.changedFile).toBe("src/editor/merge.ts");
    }
  );

  test(
    lockedIntended(
      "with a base, only a reevaluation absent from the base clears it; one carried over does not",
      ANCHOR
    ),
    () => {
      const withReevaluation = editor(reevaluation("Sync library v5 delivers autosaves in order."));
      const changedFiles = ["src/editor/merge.ts", "shape/editor.shape"];

      const written = check(withReevaluation, {
        baseModules: input(editor()),
        changedFiles
      });
      expect(written.exitCode).toBe(0);

      const carried = check(withReevaluation, {
        baseModules: input(withReevaluation),
        changedFiles
      });
      requireDiagnostic(carried, "guarded_source_changed");

      // Rewriting the old reevaluation for a new review counts as new.
      const rewritten = check(editor(reevaluation("Rechecked after the v6 upgrade.")), {
        baseModules: input(withReevaluation),
        changedFiles
      });
      expect(rewritten.exitCode).toBe(0);
    }
  );

  test(
    lockedIntended(
      "without a base, a reevaluation counts only when its .shape file is in the changed-file list",
      ANCHOR
    ),
    () => {
      const withReevaluation = editor(reevaluation("Sync library v5 delivers autosaves in order."));
      expect(
        check(withReevaluation, { changedFiles: ["src/editor/merge.ts", "shape/editor.shape"] })
          .exitCode
      ).toBe(0);
      requireDiagnostic(
        check(withReevaluation, { changedFiles: ["src/editor/merge.ts"] }),
        "guarded_source_changed"
      );
    }
  );

  test(
    lockedIntended(
      "with a base, a guard whose memory the change adds does not fire on that change",
      ANCHOR
    ),
    () => {
      const unguarded = editor().replace(/\nmemory MergeRefactorConstraint[\s\S]*$/, "\n");
      const changedFiles = ["src/editor/merge.ts", "shape/editor.shape"];
      const added = check(editor(), { baseModules: input(unguarded), changedFiles });
      requireNoDiagnostic(added, "guarded_source_changed");

      // Control: the same memory already in the base fires.
      requireDiagnostic(
        check(editor(), { baseModules: input(editor()), changedFiles }),
        "guarded_source_changed"
      );
    }
  );

  test(lockedIntended("an invalid reevaluation does not clear it", ANCHOR), () => {
    const invalid = check(editor(reevaluation("No evidence given.", "")), {
      baseModules: input(editor()),
      changedFiles: ["src/editor/merge.ts", "shape/editor.shape"]
    });
    requireDiagnostic(invalid, "invalid_reevaluation");
    requireDiagnostic(invalid, "guarded_source_changed");
  });

  test(
    lockedIntended(
      "a guard narrowed to a description does not fire on a source edit, while an opaque protects entry does",
      ANCHOR
    ),
    () => {
      const changedFiles = ["src/editor/merge.ts"];
      const description = check(editor("", "  protects {\n    description\n  }\n"), {
        changedFiles
      });
      requireNoDiagnostic(description, "guarded_source_changed");

      const opaque = check(editor("", "  protects {\n    shape SyncOrdering\n  }\n"), {
        changedFiles
      });
      requireDiagnostic(opaque, "guarded_source_changed");
    }
  );

  test(
    lockedIntended(
      "a declared change with no reevaluation reports only guarded shape changed, not the source edit too",
      ANCHOR
    ),
    () => {
      const changedFiles = ["src/editor/merge.ts", "shape/editor.shape"];
      const declared = check(editor(modifyMerge), { changedFiles });
      requireDiagnostic(declared, "guarded_shape_changed");
      requireNoDiagnostic(declared, "guarded_source_changed");
    }
  );

  test(
    lockedIntended(
      "with a base, a change entry this change adds needs a reevaluation written for it; one carried over keeps the old one",
      CHANGE_CURRENCY_ANCHOR
    ),
    () => {
      const old = editor(reevaluation("Reviewed in an earlier change."));
      const changedFiles = ["shape/editor.shape"];

      // The change block is new, and the only reevaluation is carried over.
      const fresh = check(`${old}${modifyMerge}`, { baseModules: input(old), changedFiles });
      const guarded = requireDiagnostic(fresh, "guarded_shape_changed");
      expect(guarded.guard).toBe("editor::MergeRefactorConstraint");
      expect(guarded.target).toBe("editor::Editor.mergeAutosaves");
      // The declared change is reported once, not again as a source edit.
      requireNoDiagnostic(
        check(`${old}${modifyMerge}`, {
          baseModules: input(old),
          changedFiles: [...changedFiles, "src/editor/merge.ts"]
        }),
        "guarded_source_changed"
      );

      // Control: without a base, any valid reevaluation still satisfies it.
      requireNoDiagnostic(check(`${old}${modifyMerge}`, { changedFiles }), "guarded_shape_changed");

      // Control: a reevaluation written for this change clears it.
      const rewritten = editor(reevaluation("The new merge still sorts first."));
      requireNoDiagnostic(
        check(`${rewritten}${modifyMerge}`, { baseModules: input(old), changedFiles }),
        "guarded_shape_changed"
      );

      // Control: the same change block already in the base does not fire again,
      // even after a comment or a layout change inside the entry.
      requireNoDiagnostic(
        check(`${old}${modifyMerge}`, { baseModules: input(`${old}${modifyMerge}`), changedFiles }),
        "guarded_shape_changed"
      );
      const relaid = modifyMerge
        .replace("effects complete {", "effects complete{ // unchanged entry")
        .replace("    }\n}", "    }\n\n}");
      expect(relaid).not.toBe(modifyMerge);
      requireNoDiagnostic(
        check(`${old}${relaid}`, { baseModules: input(`${old}${modifyMerge}`), changedFiles }),
        "guarded_shape_changed"
      );
      // A carried change block does not hide a later edit of the source: the old
      // reevaluation does not clear that.
      const carried = check(`${old}${modifyMerge}`, {
        baseModules: input(`${old}${modifyMerge}`),
        changedFiles: [...changedFiles, "src/editor/merge.ts"]
      });
      requireNoDiagnostic(carried, "guarded_shape_changed");
      requireDiagnostic(carried, "guarded_source_changed");

      // Rewriting a carried-over change block makes it new.
      const edited = modifyMerge.replace(
        '    source ts("src/editor/merge.ts#mergeAutosaves")',
        '    transform RemoveSort\n    source ts("src/editor/merge.ts#mergeAutosaves")'
      );
      requireDiagnostic(
        check(`${old}${edited}`, { baseModules: input(`${old}${modifyMerge}`), changedFiles }),
        "guarded_shape_changed"
      );

      // Redating the old reevaluation does not make it a review of this change.
      const redated = old.replace('decided_on "2026-09-28"', 'decided_on "2026-12-10"');
      expect(redated).not.toBe(old);
      requireDiagnostic(
        check(`${redated}${modifyMerge}`, { baseModules: input(old), changedFiles }),
        "guarded_shape_changed"
      );
    }
  );

  test(
    lockedIntended(
      "with a base, an unchanged change entry whose target now resolves elsewhere counts as new",
      CHANGE_CURRENCY_ANCHOR
    ),
    () => {
      const old = editor(reevaluation("Reviewed in an earlier change."));
      const tools = (header: string) => `module tools
${header}
change RefactorMerge {
  modify fn Editor.mergeAutosaves
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<editor::Autosave>
    }
}
`;
      const localEditor = `
component Editor {
  fn mergeAutosaves
    source ts("src/tools/merge.ts#mergeAutosaves")
    effects complete {
      Read<editor::Autosave>
    }
}
`;
      const modules = (toolsSource: string) => [
        ...input(old),
        ...input(toolsSource, "shape/tools.shape")
      ];
      const result = checkShapeModules(modules(tools("\nimport editor\n")), {
        repoRoot: "/repo",
        baseModules: modules(tools(`\nimport editor\n${localEditor}`)),
        changedFiles: ["shape/tools.shape"]
      });
      expect(requireDiagnostic(result, "guarded_shape_changed").target).toBe(
        "editor::Editor.mergeAutosaves"
      );
    }
  );

  test(
    lockedIntended(
      "with a base, a change block that modifies a guarded rule or implementation fires its guard",
      CHANGE_CURRENCY_ANCHOR
    ),
    () => {
      const feed = (extra: string) => `module feed

resource PrivateDraft

component Feed {
  fn buildFeed
    source ts("src/feed/feed.ts#buildFeed")
    effects complete {
    }
}

rule no_feed_to_drafts {
  forbid path Feed -> PrivateDraft over calls or provides
}

implementation FeedImpl {
  paths {
    "src/feed/**/*.ts"
  }
  conforms_to Feed
  on_change require shape_update
}

rationale DraftsStayPrivate : PrivacyDecision<rule no_feed_to_drafts> {
  applies_to rule no_feed_to_drafts
  why Privacy
  summary "Readers must never see another author's unpublished drafts."
  who {
    owner FeedTeam
  }
  guards {
    on_change require ReEvaluation<Self>
  }
}

memory FeedStaysGoverned : RefactorConstraint<implementation FeedImpl> {
  applies_to implementation FeedImpl
  summary "Every feed file stays governed."
  who {
    owner FeedTeam
  }
  guards {
    on_change require ReEvaluation<Self>
  }
}
${extra}`;
      const narrow = `
change NarrowFeed {
  modify rule no_feed_to_drafts {
    forbid path Feed -> PrivateDraft over provides
  }
  modify implementation FeedImpl {
    paths {
      "src/feed/feed.ts"
    }
    conforms_to Feed
    on_change require shape_update
  }
}
`;
      const result = checkShapeModules(input(feed(narrow), "shape/feed.shape"), {
        repoRoot: "/repo",
        baseModules: input(feed(""), "shape/feed.shape")
      });
      expect(
        result.diagnostics.flatMap((diagnostic) =>
          diagnostic.kind === "guarded_shape_changed"
            ? [`${diagnostic.targetKind} ${diagnostic.target} by ${diagnostic.guard}`]
            : []
        )
      ).toEqual([
        "implementation feed::FeedImpl by feed::FeedStaysGoverned",
        "rule feed::no_feed_to_drafts by feed::DraftsStayPrivate"
      ]);

      // Control: the unchanged model passes.
      expect(
        checkShapeModules(input(feed(""), "shape/feed.shape"), {
          repoRoot: "/repo",
          baseModules: input(feed(""), "shape/feed.shape")
        }).exitCode
      ).toBe(0);
    }
  );

  test(
    lockedIntended(
      "deleting or repointing a guarded function's source line while editing the old file still fires",
      ANCHOR
    ),
    () => {
      const changedFiles = ["src/editor/merge.ts", "shape/editor.shape"];
      const withoutSource = editor().replace(
        '    source ts("src/editor/merge.ts#mergeAutosaves")\n',
        ""
      );
      const removed = check(withoutSource, { baseModules: input(editor()), changedFiles });
      const fired = requireDiagnostic(removed, "guarded_source_changed");
      expect([fired.changedFile, fired.trigger]).toEqual(["src/editor/merge.ts", "source"]);
      expect(fired.causedBy[0]).toBe(
        "base shape/editor.shape: fn Editor.mergeAutosaves source src/editor/merge.ts"
      );

      const repointed = editor().replace(
        'source ts("src/editor/merge.ts#mergeAutosaves")',
        'source ts("src/editor/list.ts#mergeAutosaves")'
      );
      const moved = check(repointed, { baseModules: input(editor()), changedFiles });
      expect(requireDiagnostic(moved, "guarded_source_changed").changedFile).toBe(
        "src/editor/merge.ts"
      );

      // Control: the same edits with the old file unchanged do not fire.
      requireNoDiagnostic(
        check(repointed, { baseModules: input(editor()), changedFiles: ["shape/editor.shape"] }),
        "guarded_source_changed"
      );
    }
  );

  test(
    lockedIntended(
      "a guarded function must name its source, unless its guard protects only properties a source edit cannot change",
      ANCHOR
    ),
    () => {
      const withoutSource = editor().replace(
        '    source ts("src/editor/merge.ts#mergeAutosaves")\n',
        ""
      );
      const missing = requireDiagnostic(check(withoutSource), "guarded_function_without_source");
      expect([missing.guard, missing.target]).toEqual([
        "editor::MergeRefactorConstraint",
        "editor::Editor.mergeAutosaves"
      ]);
      expectOrderedFragments(render(check(withoutSource)), [
        "error: guarded function has no source",
        "fn Editor.mergeAutosaves is protected by memory MergeRefactorConstraint, but it names no source file",
        "add a source line to fn Editor.mergeAutosaves"
      ]);
      // A model correction, not a decision to weigh, so no Decision line.
      expect(render(check(withoutSource))).not.toContain("Decision (");

      // A modify fn entry restates the whole function, so one without a source
      // drops it, and the fix belongs in the entry.
      const restated = check(
        editor(modifyMerge.replace('    source ts("src/editor/merge.ts#mergeAutosaves")\n', ""))
      );
      expect(requireDiagnostic(restated, "guarded_function_without_source").restatedBy).toBe(
        "shape/editor.shape: change RefactorMerge modify fn Editor.mergeAutosaves"
      );
      expectOrderedFragments(render(restated), [
        "error: guarded function has no source",
        "restate the source line in the change entry that rewrites fn Editor.mergeAutosaves"
      ]);

      // Controls: the function with a source, and a guard narrowed to its description.
      requireNoDiagnostic(check(editor()), "guarded_function_without_source");
      requireNoDiagnostic(
        check(
          editor("", "  protects {\n    description\n  }\n").replace(
            '    source ts("src/editor/merge.ts#mergeAutosaves")\n',
            ""
          )
        ),
        "guarded_function_without_source"
      );
    }
  );

  test(
    lockedIntended(
      "with a base, a protected trait added in the same change does not narrow the source guard",
      ANCHOR
    ),
    () => {
      const changedFiles = ["src/editor/merge.ts", "shape/editor.shape"];
      const labelled = editor("", "  protects {\n    shape SyncOrdering\n  }\n");
      const decoy = `${labelled}\ntrait SyncOrdering {\n}\n`;
      const added = check(decoy, { baseModules: input(labelled), changedFiles });
      requireDiagnostic(added, "guarded_source_changed");

      // Control: a trait already in the base narrows the guard as before.
      requireNoDiagnostic(
        check(decoy, { baseModules: input(decoy), changedFiles }),
        "guarded_source_changed"
      );

      // Control: a memory the change adds, with the trait it protects, reads
      // the trait from the head, so a change entry that keeps it passes.
      const ordered =
        `${editor("", "  protects {\n    shape SyncOrdering\n  }\n")}\ntrait SyncOrdering {\n}\n${modifyMerge}`
          .replaceAll(
            "fn mergeAutosaves : RefactorSensitive",
            "fn mergeAutosaves : RefactorSensitive, SyncOrdering"
          )
          .replace(
            "modify fn Editor.mergeAutosaves : RefactorSensitive",
            "modify fn Editor.mergeAutosaves : RefactorSensitive, SyncOrdering"
          );
      const withoutMemory = editor().replace(/\nmemory [\s\S]*$/, "\n");
      expect(check(ordered, { baseModules: input(withoutMemory), changedFiles }).exitCode).toBe(0);
    }
  );

  test(
    lockedIntended(
      "removing the guard while editing its source is reported as rule loosening",
      "docs-site/src/content/docs/reference/cli.md (Rule loosening and decision edits)"
    ),
    () => {
      const unguarded = editor().replace(
        "  guards {\n    on_change require ReEvaluation<Self>\n  }\n",
        ""
      );
      const result = check(unguarded, {
        baseModules: input(editor()),
        changedFiles: ["src/editor/merge.ts", "shape/editor.shape"],
        checkLoosening: true
      });
      const loosening = requireDiagnostic(result, "rule_loosening");
      expect(loosening.edit).toBe("edits memory MergeRefactorConstraint");
      expect(loosening.silenced.map((item) => item.kind)).toEqual(["guarded_source_changed"]);
    }
  );
});

describe("tests that enforce a decision", () => {
  const TEST_ANCHOR =
    "docs-site/src/content/docs/concepts/design-memory.md (Tests that enforce a decision)";
  const testPath = "tests/editor/out-of-order-autosaves.test.ts";
  const enforced = (extra = "") =>
    editor(extra).replace(
      "  guards {\n    on_change require ReEvaluation<Self>\n  }\n}",
      `  guards {\n    on_change require ReEvaluation<Self>\n  }\n  enforced_by test("${testPath}")\n}`
    );

  test(
    lockedIntended(
      "editing a test named by enforced_by fires the guard; other tests do not",
      TEST_ANCHOR
    ),
    () => {
      expect(enforced()).toContain("enforced_by");
      const fired = check(enforced(), { baseModules: input(enforced()), changedFiles: [testPath] });
      const diagnostic = requireDiagnostic(fired, "guarded_source_changed");
      expect([diagnostic.changedFile, diagnostic.trigger]).toEqual([testPath, "enforcing_test"]);
      expectOrderedFragments(render(fired), [
        "error: guarded source changed",
        `${testPath} changed. It is a test that enforces memory MergeRefactorConstraint, which protects fn Editor.mergeAutosaves.`,
        'Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."',
        `keep the test checking what the decision says, or leave ${testPath} unchanged;`,
        "if it drops the decision, stop and ask EditorTeam.",
        `memory MergeRefactorConstraint enforced_by test("${testPath}")`
      ]);

      // Controls: another test, and the same test without the link.
      requireNoDiagnostic(
        check(enforced(), {
          baseModules: input(enforced()),
          changedFiles: ["tests/editor/word-count.test.ts"]
        }),
        "guarded_source_changed"
      );
      requireNoDiagnostic(
        check(editor(), { baseModules: input(editor()), changedFiles: [testPath] }),
        "guarded_source_changed"
      );
    }
  );

  test(
    lockedIntended(
      "only a reevaluation written for this change clears it, and a link added in this change does not fire",
      TEST_ANCHOR
    ),
    () => {
      const changedFiles = [testPath, "shape/editor.shape"];
      const reviewed = enforced(reevaluation("The test now covers sync v3 ordering."));
      expect(check(reviewed, { baseModules: input(enforced()), changedFiles }).exitCode).toBe(0);
      requireDiagnostic(
        check(reviewed, { baseModules: input(reviewed), changedFiles }),
        "guarded_source_changed"
      );
      // The base memory had no link: adding the link and its test together is not an edit of it.
      requireNoDiagnostic(
        check(enforced(), { baseModules: input(editor()), changedFiles }),
        "guarded_source_changed"
      );
      // Redating the old reevaluation does not make it written for this change.
      const redated = reviewed.replace('decided_on "2026-09-28"', 'decided_on "2026-12-10"');
      requireDiagnostic(
        check(redated, { baseModules: input(reviewed), changedFiles }),
        "guarded_source_changed"
      );
    }
  );

  test(
    lockedIntended(
      "with a base, removing or repointing the link while editing the test still fires",
      TEST_ANCHOR
    ),
    () => {
      const changedFiles = [testPath, "shape/editor.shape"];
      const fired = requireDiagnostic(
        check(editor(), { baseModules: input(enforced()), changedFiles }),
        "guarded_source_changed"
      );
      expect([fired.changedFile, fired.trigger]).toEqual([testPath, "enforcing_test"]);
      expect(fired.causedBy[0]).toBe(
        `base shape/editor.shape: memory MergeRefactorConstraint enforced_by ${testPath}`
      );
      const repointed = enforced().replace(testPath, "tests/editor/word-count.test.ts");
      requireDiagnostic(
        check(repointed, { baseModules: input(enforced()), changedFiles }),
        "guarded_source_changed"
      );

      // Control: the link removed with the test left unchanged does not fire.
      requireNoDiagnostic(
        check(editor(), { baseModules: input(enforced()), changedFiles: ["shape/editor.shape"] }),
        "guarded_source_changed"
      );
    }
  );

  test(
    lockedIntended(
      "moving an enforcing test needs a reevaluation, like moving the code, and is not a decision edit",
      TEST_ANCHOR
    ),
    () => {
      const movedPath = "tests/editor/merge/out-of-order-autosaves.test.ts";
      const options = {
        baseModules: input(enforced()),
        changedFiles: [testPath, movedPath, "shape/editor.shape"],
        deletedFiles: [testPath],
        checkLoosening: true
      };
      const moved = (extra = "") => enforced(extra).replace(testPath, movedPath);

      // The old path is deleted in this change, so the guard fires on it.
      const unreviewed = check(moved(), options);
      expect(requireDiagnostic(unreviewed, "guarded_source_changed").changedFile).toBe(testPath);
      requireNoDiagnostic(unreviewed, "decision_edit");

      const reviewed = check(
        moved(reevaluation("The test moved unchanged.", `evidence test("${movedPath}")`)),
        options
      );
      expect(reviewed.exitCode).toBe(0);
      expect(reviewed.decisionChanges).toContain(
        `memory MergeRefactorConstraint: enforcing test moved: ${testPath} -> ${movedPath}`
      );

      // Control: when the old test still exists, dropping it is a decision edit.
      const kept = check(
        moved(reevaluation("The test moved unchanged.", `evidence test("${movedPath}")`)),
        { ...options, deletedFiles: [] }
      );
      expect(requireDiagnostic(kept, "decision_edit").edit).toBe(
        "drops enforcing tests from memory MergeRefactorConstraint"
      );
    }
  );

  test(
    lockedIntended("an enforcing test fires the guard of a decision on a rule", TEST_ANCHOR),
    () => {
      const feed = `module feed

resource PrivateDraft

component Feed {
  fn buildFeed
    source ts("src/feed/feed.ts#buildFeed")
    effects complete {
    }
}

rule no_feed_to_drafts {
  forbid path Feed -> PrivateDraft over calls or provides
}

rationale DraftsStayPrivate : PrivacyDecision<rule no_feed_to_drafts> {
  applies_to rule no_feed_to_drafts
  why Privacy
  summary "Readers must never see another author's unpublished drafts."
  who {
    owner FeedTeam
  }
  guards {
    on_change require ReEvaluation<Self>
  }
  enforced_by test("tests/feed/feed-hides-drafts.test.ts#hides drafts")
}
`;
      const modules = input(feed, "shape/feed.shape");
      const fired = checkShapeModules(modules, {
        repoRoot: "/repo",
        baseModules: modules,
        changedFiles: ["tests/feed/feed-hides-drafts.test.ts"]
      });
      const diagnostic = requireDiagnostic(fired, "guarded_source_changed");
      expect([diagnostic.targetKind, diagnostic.target, diagnostic.changedFile]).toEqual([
        "rule",
        "feed::no_feed_to_drafts",
        "tests/feed/feed-hides-drafts.test.ts"
      ]);
    }
  );

  test(
    lockedIntended(
      "--check-cited-paths requires every enforcing test to exist",
      "docs-site/src/content/docs/reference/diagnostics.md (error: missing cited path)"
    ),
    () => {
      const repositoryFiles = ["src/editor/list.ts", "src/editor/merge.ts"];
      const missing = requireDiagnostic(
        check(enforced(), { repositoryFiles }),
        "missing_cited_path"
      );
      expect(missing.path).toBe(testPath);
      requireNoDiagnostic(
        check(enforced(), { repositoryFiles: [...repositoryFiles, testPath] }),
        "missing_cited_path"
      );
    }
  );

  test(
    lockedIntended(
      "dropping an enforcing test is a decision edit, and a new reevaluation that cites an edited file is noted",
      "docs-site/src/content/docs/reference/diagnostics.md (error: decision edit)"
    ),
    () => {
      const dropped = check(editor(), {
        baseModules: input(enforced()),
        changedFiles: ["shape/editor.shape"],
        checkLoosening: true
      });
      const edit = requireDiagnostic(dropped, "decision_edit");
      expect(edit.edit).toBe("drops enforcing tests from memory MergeRefactorConstraint");

      const reviewed = enforced(
        reevaluation("Sync v3 delivers in order.", `evidence test("${testPath}")`)
      );
      const noted = check(reviewed, {
        baseModules: input(enforced()),
        changedFiles: [testPath, "shape/editor.shape"],
        checkLoosening: true
      });
      expect(noted.exitCode).toBe(0);
      expect(noted.decisionChanges).toContain(
        `reevaluation MergeRechecked cites ${testPath}, an enforcing test this change also edits`
      );
      // Control: evidence that names an edited file no decision lists in
      // enforced_by, such as the guarded source, has no such note.
      const sourceCited = check(
        enforced(reevaluation("Sync v3 delivers in order.", 'evidence ts("src/editor/merge.ts")')),
        {
          baseModules: input(enforced()),
          changedFiles: ["src/editor/merge.ts", "shape/editor.shape"],
          checkLoosening: true
        }
      );
      expect(
        (sourceCited.decisionChanges ?? []).filter((line) => line.includes("also edits"))
      ).toEqual([]);
      // Redating a base reevaluation is reported as a rewrite, not as a new one.
      const redated = check(
        reviewed.replace('decided_on "2026-09-28"', 'decided_on "2026-12-10"'),
        {
          baseModules: input(reviewed),
          changedFiles: ["shape/editor.shape"],
          checkLoosening: true
        }
      );
      expect(redated.decisionChanges).toContain(
        'reevaluation rewritten: MergeRechecked satisfies memory MergeRefactorConstraint, outcome Confirmed: "Sync v3 delivers in order." (changed: decided_on)'
      );
      // Control: the same reevaluation with the test left unchanged has no such note.
      const untouched = check(reviewed, {
        baseModules: input(enforced()),
        changedFiles: ["shape/editor.shape"],
        checkLoosening: true
      });
      expect(
        (untouched.decisionChanges ?? []).filter((line) => line.includes("also edits"))
      ).toEqual([]);
    }
  );
});

describe("committed guard fixtures", () => {
  const repoRoot = resolve(import.meta.dir, "../../../..");
  const read = (path: string) => readFile(resolve(repoRoot, path), "utf8");
  const pair = async (name: string) => {
    const directory = `fixtures/loosening/${name}`;
    const side = async (which: string) =>
      input(await read(`${directory}/${which}/shape/editor.shape`));
    const changedFiles = (await read(`${directory}/changed-files.txt`))
      .split("\n")
      .filter((line) => line.length > 0);
    return checkShapeModules(await side("head"), {
      repoRoot,
      baseModules: await side("base"),
      changedFiles,
      checkLoosening: true
    });
  };
  const errors = (result: ReturnType<typeof checkShapeModules>) =>
    result.diagnostics
      .filter(
        (diagnostic) =>
          diagnostic.kind !== "stale_attestation" && diagnostic.kind !== "ungoverned_changed_files"
      )
      .map((diagnostic) => diagnostic.kind);

  test(
    lockedIntended("each fixture fails or passes with the guard error its name describes", ANCHOR),
    async () => {
      expect(errors(await pair("guarded_source_removed"))).toEqual([
        "guarded_function_without_source",
        "guarded_source_changed"
      ]);
      expect(errors(await pair("change_entry_with_stale_reevaluation"))).toEqual([
        "guarded_shape_changed"
      ]);
      expect(errors(await pair("enforcing_test_changed"))).toEqual(["guarded_source_changed"]);
      // Control: the same test edit with a reevaluation written for this change passes.
      const reviewed = await pair("enforcing_test_changed_with_reevaluation");
      expect(errors(reviewed)).toEqual([]);
      expect(reviewed.ok).toBe(true);

      const withoutSource = await read("fixtures/fail/guarded_fn_without_source/editor.shape");
      expect(errors(checkShapeModules(input(withoutSource)))).toEqual([
        "guarded_function_without_source"
      ]);
    }
  );
});
