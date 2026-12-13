// `shp decisions`: which recorded decisions apply to a file, and whether
// editing it will require a reevaluation. Each case asserts the structured
// report and has a control that differs only in the anchor or the decision,
// so a report that listed everything, or nothing, would fail. The reevaluation
// answer is compared with what `shp check --changed-files` reports for the same
// path, the contract the command documents.

import { describe, expect, test } from "bun:test";
import { checkShapeModules, type CheckModuleInput } from "../index.ts";
import { lowerShapeModules } from "../checker/lowerer.ts";
import {
  decisionsForPaths,
  decisionsReport,
  formatDecisionsForPaths,
  formatDecisionsReport,
  listDecisionsForPathsShapeModules,
  type PathDecisions
} from "../checker/path-decisions.ts";
import { lockedIntended, parseModuleOrThrow } from "./harness.ts";

const DECISIONS = "docs-site/src/content/docs/reference/cli.md (shp decisions)";
const REPO = "/repo";

const editor = (memoryMembers: string) => `module editor

import history

resource Autosave

component Editor {
  owns Autosave
  grants Read<Autosave>
  fn mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
        evidence ts("src/editor/ordering.ts#sortAutosaves")
    }
  fn saveDocument
    source ts("src/editor/editor.ts#saveDocument")
    effects complete {
    }
}

relation EditorCallsLog {
  kind calls
  connects Editor -> RevisionLog
}

implementation EditorImpl {
  paths {
    "src/editor/**/*.ts"
  }
  conforms_to Editor
  on_change require shape_update
}

role EditorTeam

memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  summary "The sync library sends autosaves out of order, so keep the sort."
  who {
    owner EditorTeam
  }
${memoryMembers}}
`;

const GUARDED = `  guards {
    on_change require ReEvaluation<Self>
  }
  enforced_by test("tests/editor/out-of-order-autosaves.test.ts")
`;

const feed = `module feed

resource PrivateDraft

component DraftStore {
  owns PrivateDraft
  grants Read<PrivateDraft>
  fn loadDrafts
    source ts("src/drafts/store.ts#loadDrafts")
    effects complete {
      Read<PrivateDraft>
        evidence ts("src/drafts/store.ts#loadDrafts")
    }
}

component Feed {
  fn buildFeed
    source ts("src/feed/feed.ts#buildFeed")
    effects complete {
    }
}

component Recommender {
}

relation DraftStoreProvidesDrafts {
  kind provides
  connects DraftStore -> PrivateDraft
}

implementation FeedImpl {
  paths {
    "src/feed/**/*.ts"
  }
  conforms_to Feed
  on_change require shape_update
}

implementation DraftStoreImpl {
  paths {
    "src/drafts/**/*.ts"
  }
  conforms_to DraftStore
  on_change require shape_update
}

rule no_feed_to_drafts {
  forbid path Feed -> PrivateDraft over calls or provides
  forbid path Recommender -> PrivateDraft over calls or provides
}

rationale DraftsStayPrivate : PrivacyDecision<rule no_feed_to_drafts> {
  applies_to rule no_feed_to_drafts
  why Privacy
  summary "Readers must never see another author's unpublished drafts, so nothing the feed reaches may read private drafts."
  who {
    owner FeedTeam
  }
}
`;

const history = `module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
  grants Append<Revision>
  grants Read<Revision>
  fn purgeOldRevisions
    source ts("src/history/purge.ts#purgeOldRevisions")
    effects complete {
      Read<Revision>
        evidence ts("src/history/purge.ts#purgeOldRevisions")
    }
}

implementation RevisionLogImpl {
  paths {
    "src/history/**/*.ts"
  }
  conforms_to RevisionLog
  on_change require shape_update
}

binding HistoryDocs {
  when_changed paths {
    "src/history/**/*.ts"
  }
  require_changed paths {
    "docs/history.md"
  }
  allow attest docs_not_needed
}

rationale RevisionsAreRecoverable : DesignRationale<resource Revision> {
  applies_to resource Revision
  why Recoverability
  summary "Writers must always be able to recover an earlier revision, so revisions are hidden with a tombstone and never deleted."
  who {
    owner HistoryTeam
  }
}
`;

const modules = (memoryMembers = GUARDED): CheckModuleInput[] =>
  [
    ["shape/editor.shape", editor(memoryMembers)],
    ["shape/feed.shape", feed],
    ["shape/history.shape", history]
  ].map(([filePath = "", source = ""]) => ({
    module: parseModuleOrThrow(source, filePath),
    filePath,
    origin: "authored"
  }));

/** The shared model and one more writing-app module, added by a single test. */
const withModule = (filePath: string, source: string): CheckModuleInput[] => [
  ...modules(),
  { module: parseModuleOrThrow(source, filePath), filePath, origin: "authored" }
];

function reportFor(path: string, inputs = modules()): PathDecisions {
  const [report] = decisionsForPaths(lowerShapeModules(inputs), [path], REPO);
  if (report === undefined) {
    throw new Error(`no report for ${path}`);
  }
  return report;
}

function contextNamed(report: PathDecisions, name: string) {
  const context = report.contexts.find((entry) => entry.decision.name.endsWith(`::${name}`));
  if (context === undefined) {
    throw new Error(
      `expected ${name} in the report for ${report.path}, saw [${report.contexts
        .map((entry) => entry.decision.name)
        .join(", ")}]`
    );
  }
  return context;
}

describe("decisions that apply to a path", () => {
  test(
    lockedIntended(
      "a guarded function's source path lists its memory with summary and owner, and says a reevaluation is required",
      DECISIONS
    ),
    () => {
      const report = reportFor("src/editor/merge.ts");
      expect(report.functions).toEqual([
        { name: "editor::Editor.mergeAutosaves", source: true, evidence: false }
      ]);
      const memory = contextNamed(report, "MergeRefactorConstraint");
      expect(memory.decision).toMatchObject({
        kind: "memory",
        owner: "EditorTeam",
        summary: "The sync library sends autosaves out of order, so keep the sort."
      });
      expect(memory.reevaluation).toEqual({ required: true, trigger: "source" });

      // Control: the same memory without its guard is listed, but nothing
      // will require a reevaluation.
      const unguarded = contextNamed(
        reportFor("src/editor/merge.ts", modules("")),
        "MergeRefactorConstraint"
      );
      expect(unguarded.reevaluation).toEqual({
        required: false,
        reason: "the memory has no on_change require ReEvaluation guard"
      });
    }
  );

  test(
    lockedIntended(
      "an effect evidence path lists the guarded function's memory but says no reevaluation is required, naming the source the guard reads",
      DECISIONS
    ),
    () => {
      const report = reportFor("src/editor/ordering.ts");
      expect(report.functions).toEqual([
        { name: "editor::Editor.mergeAutosaves", source: false, evidence: true }
      ]);
      expect(contextNamed(report, "MergeRefactorConstraint").reevaluation).toEqual({
        required: false,
        reason: "its guard fires when src/editor/merge.ts changes, not this path"
      });
    }
  );

  test(
    lockedIntended(
      "a reevaluation is required for a path exactly when shp check --changed-files with that path alone reports guarded source changed",
      DECISIONS
    ),
    () => {
      const inputs = modules();
      const paths = [
        "src/editor/merge.ts",
        "src/editor/ordering.ts",
        "src/editor/editor.ts",
        "tests/editor/out-of-order-autosaves.test.ts",
        "src/history/purge.ts"
      ];
      const reports = decisionsForPaths(lowerShapeModules(inputs), paths, REPO);
      for (const report of reports) {
        const fired = checkShapeModules(inputs, { repoRoot: REPO, changedFiles: [report.path] })
          .diagnostics.flatMap((diagnostic) =>
            diagnostic.kind === "guarded_source_changed"
              ? [`${diagnostic.guardKind}:${diagnostic.guard}`]
              : []
          )
          .sort();
        const required = report.contexts
          .filter((context) => context.reevaluation.required)
          .map((context) => `${context.decision.kind}:${context.decision.name}`)
          .sort();
        expect({ path: report.path, required }).toEqual({ path: report.path, required: fired });
      }
      // The comparison has both outcomes in it, so it cannot pass vacuously.
      expect(
        reports
          .filter((report) => report.contexts.some((context) => context.reevaluation.required))
          .map((report) => report.path)
      ).toEqual(["src/editor/merge.ts", "tests/editor/out-of-order-autosaves.test.ts"]);
    }
  );

  test(
    lockedIntended(
      "a test a memory lists in enforced_by lists that memory and says a reevaluation is required",
      DECISIONS
    ),
    () => {
      const report = reportFor("tests/editor/out-of-order-autosaves.test.ts");
      expect(report.functions).toEqual([]);
      expect(report.implementations).toEqual([]);
      expect(contextNamed(report, "MergeRefactorConstraint").reevaluation).toEqual({
        required: true,
        trigger: "enforcing_test"
      });
      // Control: another test file is anchored to nothing.
      expect(reportFor("tests/editor/autosave.test.ts").contexts).toEqual([]);
    }
  );

  test(
    lockedIntended(
      "a path only an implementation governs lists the rule clauses that name its component, and the rationale behind the rule",
      DECISIONS
    ),
    () => {
      const report = reportFor("src/feed/new-ranking.ts");
      expect(report.functions).toEqual([]);
      expect(report.implementations).toEqual([
        { name: "feed::FeedImpl", conformsTo: "feed::Feed", onChange: "shape_update" }
      ]);
      expect(report.rules).toEqual([
        {
          name: "feed::no_feed_to_drafts",
          members: ["forbid path Feed -> PrivateDraft over calls or provides"],
          reachedOnly: false
        }
      ]);
      expect(contextNamed(report, "DraftsStayPrivate").decision).toMatchObject({
        kind: "rationale",
        why: "Privacy",
        owner: "FeedTeam"
      });

      // Control: the drafts store's code is named by the rule through the
      // resource its component owns, and an editor path by no clause at all.
      expect(reportFor("src/drafts/store.ts").rules).toEqual([
        {
          name: "feed::no_feed_to_drafts",
          members: [
            "forbid path Feed -> PrivateDraft over calls or provides",
            "forbid path Recommender -> PrivateDraft over calls or provides"
          ],
          reachedOnly: false
        }
      ]);
      expect(reportFor("src/editor/editor.ts").rules).toEqual([]);
    }
  );

  test(
    lockedIntended(
      "a path of a component that owns a protected resource lists the resource's final forbids, its rationale, and the bindings the path triggers",
      DECISIONS
    ),
    () => {
      const report = reportFor("src/history/purge.ts");
      expect(report.finalForbids).toEqual([
        {
          resource: "history::Revision",
          term: "DropStorage<Revision>",
          declaredBy: "trait AppendOnly"
        },
        {
          resource: "history::Revision",
          term: "HardDelete<Revision>",
          declaredBy: "trait AppendOnly"
        },
        {
          resource: "history::Revision",
          term: "Truncate<Revision>",
          declaredBy: "trait AppendOnly"
        }
      ]);
      expect(contextNamed(report, "RevisionsAreRecoverable").target).toEqual({
        kind: "resource",
        name: "history::Revision"
      });
      expect(report.bindings).toEqual([
        {
          name: "history::HistoryDocs",
          requireChanged: ["docs/history.md"],
          allowAttestations: ["docs_not_needed"]
        }
      ]);
      // Control: the editor calls the revision log but owns no revision, so
      // its code is not bound by the revision's forbids or docs.
      const editorReport = reportFor("src/editor/editor.ts");
      expect(editorReport.finalForbids).toEqual([]);
      expect(editorReport.bindings).toEqual([]);
    }
  );

  test(
    lockedIntended("declarations in a generated AST module do not anchor a path", DECISIONS),
    () => {
      const generatedSource = `module shape.generated.ast.src.notes

component NotesModule {
  fn writeNote
    source ts("src/notes/write.ts#writeNote")
    effects complete {
    }
}

implementation NotesModuleImpl {
  paths {
    "src/notes/write.ts"
  }
  conforms_to NotesModule
}
`;
      const generated: CheckModuleInput = {
        module: parseModuleOrThrow(generatedSource, "shape/generated/ast/src/notes/write.shape"),
        filePath: "shape/generated/ast/src/notes/write.shape",
        origin: "generated_ast"
      };
      const report = reportFor("src/notes/write.ts", [...modules(), generated]);
      expect(report.functions).toEqual([]);
      expect(report.implementations).toEqual([]);

      // Control: the same declarations in an authored file anchor the path.
      const authored = reportFor("src/notes/write.ts", [
        ...modules(),
        { ...generated, filePath: "shape/notes.shape", origin: "authored" }
      ]);
      expect(authored.functions.map((fn) => fn.name)).toEqual([
        "shape.generated.ast.src.notes::NotesModule.writeNote"
      ]);
    }
  );

  test(
    lockedIntended(
      "a path no function, implementation, binding or enforced_by test names is reported as model silence, not as a path without decisions",
      DECISIONS
    ),
    () => {
      const text = listDecisionsForPathsShapeModules(modules(), ["docs/editor.md"], {
        repoRoot: REPO
      });
      expect(text).toBe(
        "docs/editor.md: no function, implementation, binding or enforced_by test in the model names this path (model silence is not evidence either way)\n\nDecisions in play: none.\n"
      );
      // Control: an anchored path prints its block and the closing guidance.
      const anchored = formatDecisionsForPaths(
        decisionsForPaths(lowerShapeModules(modules()), ["src/editor/merge.ts"], REPO)
      );
      expect(anchored.split("\n")[0]).toBe("src/editor/merge.ts");
      expect(anchored).toContain(
        'Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."'
      );
      expect(anchored).toContain(
        "Reevaluation required if these paths change: memory MergeRefactorConstraint."
      );
    }
  );

  test(
    lockedIntended(
      "the report has one entry per distinct path in sorted order, whatever the order, repetition, anchor suffix or dot segments of the input",
      DECISIONS
    ),
    () => {
      const model = lowerShapeModules(modules());
      const forward = decisionsForPaths(
        model,
        ["src/history/purge.ts", "src/editor/merge.ts", "src/feed/feed.ts"],
        REPO
      );
      const reordered = decisionsForPaths(
        model,
        [
          "./src/feed/feed.ts",
          "src/editor/merge.ts#mergeAutosaves",
          "src/history/purge.ts:12",
          "src/feed/../feed/feed.ts"
        ],
        REPO
      );
      expect(forward.map((report) => report.path)).toEqual([
        "src/editor/merge.ts",
        "src/feed/feed.ts",
        "src/history/purge.ts"
      ]);
      expect(formatDecisionsForPaths(reordered)).toBe(formatDecisionsForPaths(forward));
    }
  );
});

describe("decisions a path reaches without a declaration naming it", () => {
  test(
    lockedIntended(
      "memories and rationales on a matched implementation, or on a relation with an endpoint in play, are listed",
      DECISIONS
    ),
    () => {
      const inputs = withModule(
        "shape/editor-notes.shape",
        `module editor_notes

import editor
import history

memory EditorLogCoupling : RefactorConstraint<relation EditorCallsLog> {
  applies_to relation EditorCallsLog
  summary "Rerouting the editor's log calls has dropped revisions before."
  who {
    owner EditorTeam
  }
  guards {
    on_change require ReEvaluation<Self>
  }
}

rationale EditorFilesStayPlain : DesignRationale<implementation EditorImpl> {
  applies_to implementation EditorImpl
  why Portability
  summary "Editor files stay free of framework imports so the editor runs offline."
  who {
    owner EditorTeam
  }
}
`
      );
      const editorReport = reportFor("src/editor/editor.ts", inputs);
      expect(contextNamed(editorReport, "EditorFilesStayPlain").target).toEqual({
        kind: "implementation",
        name: "editor::EditorImpl"
      });
      expect(contextNamed(editorReport, "EditorLogCoupling").reevaluation).toEqual({
        required: false,
        reason: "its guard fires on change entries for relation EditorCallsLog"
      });
      // The relation's other endpoint is the revision log, so its code is in play too.
      expect(
        contextNamed(reportFor("src/history/purge.ts", inputs), "EditorLogCoupling").target
      ).toEqual({ kind: "relation", name: "editor::EditorCallsLog" });

      // Control: the feed is neither governed by EditorImpl nor an endpoint of
      // the relation.
      expect(
        reportFor("src/feed/feed.ts", inputs).contexts.map((context) => context.decision.name)
      ).toEqual(["feed::DraftsStayPrivate"]);
    }
  );

  test(
    lockedIntended(
      "a path only an implementation governs lists the memories on its component's functions, without requiring a reevaluation",
      DECISIONS
    ),
    () => {
      const helper = contextNamed(
        reportFor("src/editor/autosave-queue.ts"),
        "MergeRefactorConstraint"
      );
      expect(helper.onImplementedFunction).toBe(true);
      expect(helper.reevaluation).toEqual({
        required: false,
        reason: "its guard fires when src/editor/merge.ts changes, not this path"
      });

      // Control: a path a function names lists only that function's decisions,
      // not its siblings'.
      expect(reportFor("src/editor/editor.ts").contexts).toEqual([]);
    }
  );

  test(
    lockedIntended(
      "a forbid path clause is listed for a component reachable from its source, since one more relation from it completes the path",
      DECISIONS
    ),
    () => {
      const ranking = (relation: string) => `module ranking

import feed

component Ranker {
}
${relation}
implementation RankerImpl {
  paths {
    "src/ranking/**/*.ts"
  }
  conforms_to Ranker
  on_change require shape_update
}
`;
      const reached = reportFor(
        "src/ranking/score.ts",
        withModule(
          "shape/ranking.shape",
          ranking(`
relation FeedCallsRanker {
  kind calls
  connects Feed -> Ranker
}
`)
        )
      );
      expect(reached.rules).toEqual([
        {
          name: "feed::no_feed_to_drafts",
          members: ["forbid path Feed -> PrivateDraft over calls or provides"],
          reachedOnly: true
        }
      ]);
      expect(contextNamed(reached, "DraftsStayPrivate").target).toEqual({
        kind: "rule",
        name: "feed::no_feed_to_drafts"
      });

      // Control: the same component with no relation from the feed is not bound.
      expect(
        reportFor("src/ranking/score.ts", withModule("shape/ranking.shape", ranking(""))).rules
      ).toEqual([]);
    }
  );

  test(
    lockedIntended(
      "a rule bound only because its source reaches a component in play prints as one line naming its rationale, and in full when expanded",
      DECISIONS
    ),
    () => {
      const inputs = withModule(
        "shape/ranking.shape",
        `module ranking

import feed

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
`
      );
      const reports = decisionsForPaths(lowerShapeModules(inputs), ["src/ranking/score.ts"], REPO);
      const collapsed = formatDecisionsForPaths(reports);
      expect(collapsed).toContain(
        "  rules whose forbidden path could pass through a component here (--expand-reachable-rules lists their clauses):\n    rule no_feed_to_drafts: rationale DraftsStayPrivate\n"
      );
      expect(collapsed).not.toContain("forbid path Feed -> PrivateDraft");
      expect(collapsed).not.toContain("Decision (rationale DraftsStayPrivate");
      // The counts still cover the collapsed rule and its rationale.
      expect(collapsed).toContain(
        "Decisions in play: 1 memory or rationale, 1 rule, 0 final forbids."
      );

      const expanded = formatDecisionsForPaths(reports, { expandReachableRules: true });
      expect(expanded).toContain(
        "  rules:\n    rule no_feed_to_drafts\n      forbid path Feed -> PrivateDraft over calls or provides\n"
      );
      expect(expanded).toContain("Decision (rationale DraftsStayPrivate");
      expect(expanded).not.toContain("rules whose forbidden path could pass");

      // Control: a path that names the rule's own component keeps it in full.
      const named = formatDecisionsForPaths(
        decisionsForPaths(lowerShapeModules(inputs), ["src/feed/new-ranking.ts"], REPO)
      );
      expect(named).toContain(
        "  rules:\n    rule no_feed_to_drafts\n      forbid path Feed -> PrivateDraft over calls or provides\n"
      );
      expect(named).not.toContain("rules whose forbidden path could pass");
    }
  );

  test(
    lockedIntended(
      "forbid provides and forbid hypercycle rules, and the rationales on them, are listed once for every component the paths reach",
      DECISIONS
    ),
    () => {
      const inputs = withModule(
        "shape/publishing.shape",
        `module publishing

resource StoryEndpoint

component Publisher {
}

rule publisher_only_story_endpoint {
  forbid provides StoryEndpoint except Publisher
}

rule no_call_cycles {
  forbid hypercycle over calls
}

rationale OneStoryEndpoint : DesignRationale<rule publisher_only_story_endpoint> {
  applies_to rule publisher_only_story_endpoint
  why SingleAuthority
  summary "Only the publisher serves stories, so takedowns apply in one place."
  who {
    owner PublishingTeam
  }
}
`
      );
      const model = lowerShapeModules(inputs);
      const report = decisionsReport(model, ["src/editor/editor.ts"], REPO);
      expect(report.everyComponent?.rules).toEqual([
        {
          name: "publishing::no_call_cycles",
          members: ["forbid hypercycle over calls"],
          reachedOnly: false
        },
        {
          name: "publishing::publisher_only_story_endpoint",
          members: ["forbid provides StoryEndpoint except Publisher"],
          reachedOnly: false
        }
      ]);
      expect(report.everyComponent?.contexts.map((context) => context.decision.name)).toEqual([
        "publishing::OneStoryEndpoint"
      ]);
      expect(report.paths[0]?.rules).toEqual([]);
      const text = formatDecisionsReport(report);
      expect(text).toContain("Decisions in play: 1 memory or rationale, 2 rules, 0 final forbids.");
      expect(text).not.toContain("Decisions in play: none.");

      // Control: a path that reaches no component prints no such block.
      expect(decisionsReport(model, ["docs/editor.md"], REPO).everyComponent).toBeUndefined();
    }
  );

  test(
    lockedIntended(
      "a function's path lists the final forbids of a resource its effects name, even when its component does not own it",
      DECISIONS
    ),
    () => {
      const archive = (effects: string) => `module archive

import history

component Archive {
  fn exportRevisions
    source ts("src/archive/export.ts#exportRevisions")
    effects complete {
${effects}    }
}
`;
      const reading = reportFor(
        "src/archive/export.ts",
        withModule("shape/archive.shape", archive("      Read<Revision>\n"))
      );
      expect(reading.finalForbids.map((forbid) => forbid.term)).toEqual([
        "DropStorage<Revision>",
        "HardDelete<Revision>",
        "Truncate<Revision>"
      ]);
      expect(contextNamed(reading, "RevisionsAreRecoverable").target).toEqual({
        kind: "resource",
        name: "history::Revision"
      });

      // Control: the same function without the effect is bound by neither.
      const unrelated = reportFor(
        "src/archive/export.ts",
        withModule("shape/archive.shape", archive(""))
      );
      expect(unrelated.finalForbids).toEqual([]);
      expect(unrelated.contexts).toEqual([]);
    }
  );
});

describe("the reevaluation answer and the paths it is asked for", () => {
  test(
    lockedIntended(
      "a guard a change entry in the model already fires is reported as required, as shp check requires it",
      DECISIONS
    ),
    () => {
      const inputs = withModule(
        "shape/editor-change.shape",
        `module editor_change

import editor

change ReorderMerge {
  modify fn Editor.mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
        evidence ts("src/editor/ordering.ts#sortAutosaves")
    }
}
`
      );
      expect(
        checkShapeModules(inputs, { repoRoot: REPO }).diagnostics.filter(
          (diagnostic) => diagnostic.kind === "guarded_shape_changed"
        )
      ).toMatchObject([{ guard: "editor::MergeRefactorConstraint" }]);
      expect(
        contextNamed(reportFor("src/editor/merge.ts", inputs), "MergeRefactorConstraint")
          .reevaluation
      ).toEqual({ required: true, trigger: "change_entry" });

      // Control: without the change entry the source edit is what fires it.
      expect(
        contextNamed(reportFor("src/editor/merge.ts"), "MergeRefactorConstraint").reevaluation
      ).toEqual({ required: true, trigger: "source" });
    }
  );

  test(
    lockedIntended(
      "a changed-file line is a whole path, so a # in it is kept, while a positional path loses its anchor",
      DECISIONS
    ),
    () => {
      const model = lowerShapeModules(modules());
      const [fromList] = decisionsForPaths(model, [], REPO, ["src/editor/c#/merge.ts"]);
      expect(fromList?.path).toBe("src/editor/c#/merge.ts");
      expect(fromList?.implementations.map((implementation) => implementation.name)).toEqual([
        "editor::EditorImpl"
      ]);

      // Control: the same text given as a positional path is read as an anchor.
      const [positional] = decisionsForPaths(model, ["src/editor/c#/merge.ts"], REPO);
      expect(positional?.path).toBe("src/editor/c");
    }
  );

  test(
    lockedIntended(
      "the closing lines count and name same-named declarations from different modules separately",
      DECISIONS
    ),
    () => {
      const inputs = withModule(
        "shape/archive.shape",
        `module archive

resource Revision : AppendOnly

component ArchiveLog {
  owns Revision
  fn mergeSnapshots
    source ts("src/archive/merge.ts#mergeSnapshots")
    effects complete {
      Read<Revision>
    }
}

memory MergeRefactorConstraint : RefactorConstraint<fn ArchiveLog.mergeSnapshots> {
  applies_to fn ArchiveLog.mergeSnapshots
  summary "Archived snapshots merge in write order."
  who {
    owner HistoryTeam
  }
  guards {
    on_change require ReEvaluation<Self>
  }
}
`
      );
      const model = lowerShapeModules(inputs);
      const text = formatDecisionsForPaths(
        decisionsForPaths(
          model,
          ["src/archive/merge.ts", "src/editor/merge.ts", "src/history/purge.ts"],
          REPO
        )
      );
      expect(text).toContain(", 6 final forbids.");
      expect(text).toContain(
        "Reevaluation required if these paths change: memory archive::MergeRefactorConstraint, memory editor::MergeRefactorConstraint."
      );

      // Control: one of them alone is named by its short name.
      expect(
        formatDecisionsForPaths(decisionsForPaths(model, ["src/archive/merge.ts"], REPO))
      ).toContain("Reevaluation required if these paths change: memory MergeRefactorConstraint.");
    }
  );
});
