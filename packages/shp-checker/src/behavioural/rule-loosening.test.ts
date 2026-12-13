// Rule loosening: `checkLoosening` reports an edit to the rule layer when putting
// that edit back to its base version makes the check fail. Each case is a
// committed before/after pair under fixtures/loosening, written in the docs'
// writing-app example. Every reported case is paired with a control: the same
// head passes without `checkLoosening`, so the failure comes from this check,
// and the base passes, so the silenced error is new in the change.

import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { Glob } from "bun";
import {
  checkShapeModules,
  requireIsoCalendarDate,
  type CheckModuleInput,
  type CheckOptions,
  type CheckResult,
  type SemanticDiagnostic
} from "../index.ts";
import {
  expectOrderedFragments,
  lockedIntended,
  parseModuleOrThrow,
  render,
  requireDiagnostic,
  requireNoDiagnostic
} from "./harness.ts";

const repoRoot = resolve(import.meta.dir, "../../../..");
const CLI_DOCS = "docs-site/src/content/docs/reference/cli.md (Rule loosening and decision edits)";
const DECISION_EDIT_DOCS =
  "docs-site/src/content/docs/reference/diagnostics.md (error: decision edit)";

async function side(fixture: string, which: "base" | "head"): Promise<CheckModuleInput[]> {
  const directory = resolve(repoRoot, "fixtures/loosening", fixture, which, "shape");
  const inputs: CheckModuleInput[] = [];
  for await (const path of new Glob("*.shape").scan({ cwd: directory })) {
    const filePath = `shape/${basename(path)}`;
    const source = await readFile(resolve(directory, path), "utf8");
    inputs.push({ module: parseModuleOrThrow(source, filePath), filePath, origin: "authored" });
  }
  return inputs.toSorted((left, right) =>
    (left.filePath ?? "").localeCompare(right.filePath ?? "")
  );
}

async function lines(fixture: string, file: string): Promise<string[] | undefined> {
  const path = resolve(repoRoot, "fixtures/loosening", fixture, file);
  const text = await readFile(path, "utf8").catch(() => undefined);
  return text
    ?.split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

type Checked = { base: CheckResult; head: CheckResult; loosening: CheckResult };

async function checkFixture(fixture: string, options: CheckOptions = {}): Promise<Checked> {
  const base = await side(fixture, "base");
  const head = await side(fixture, "head");
  const changedFiles = await lines(fixture, "changed-files.txt");
  const shared: CheckOptions = { changedFiles, repoRoot, ...options };
  return {
    // The base on its own, before this change's files changed.
    base: checkShapeModules(base, { repoRoot, ...options }),
    head: checkShapeModules(head, { ...shared, baseModules: base }),
    loosening: checkShapeModules(head, { ...shared, baseModules: base, checkLoosening: true })
  };
}

function loosenings(
  result: CheckResult
): Extract<SemanticDiagnostic, { kind: "rule_loosening" }>[] {
  return result.diagnostics.filter(
    (diagnostic): diagnostic is Extract<SemanticDiagnostic, { kind: "rule_loosening" }> =>
      diagnostic.kind === "rule_loosening"
  );
}

function decisionEdits(
  result: CheckResult
): Extract<SemanticDiagnostic, { kind: "decision_edit" }>[] {
  return result.diagnostics.filter(
    (diagnostic): diagnostic is Extract<SemanticDiagnostic, { kind: "decision_edit" }> =>
      diagnostic.kind === "decision_edit"
  );
}

describe("rule loosening", () => {
  // Each sidestep removes or edits one piece of the rule layer so that the
  // change it carries passes. `edit` is what the checker must say the change
  // did; `silenced` is the error the base version of that piece raises, with
  // the field that ties it to this fixture's change.
  const sidesteps: {
    fixture: string;
    edit: string;
    silenced: SemanticDiagnostic["kind"];
    subject: (diagnostic: SemanticDiagnostic) => string | undefined;
    expected: string;
  }[] = [
    {
      fixture: "trait_removed_from_resource",
      edit: "removes trait AppendOnly from resource Revision",
      silenced: "final_forbidden_effect",
      subject: (d) => (d.kind === "final_forbidden_effect" ? d.functionName : undefined),
      expected: "purgeOldRevisions"
    },
    {
      fixture: "resource_renamed_trait_dropped",
      edit: "removes trait AppendOnly from resource Revision (renamed Ledger)",
      silenced: "final_forbidden_effect",
      subject: (d) => (d.kind === "final_forbidden_effect" ? d.target : undefined),
      expected: "history::Ledger"
    },
    {
      fixture: "rule_removed",
      edit: "removes rule protected_revisions_are_not_deleted",
      silenced: "final_forbidden_effect",
      subject: (d) => (d.kind === "final_forbidden_effect" ? d.functionName : undefined),
      expected: "purgeOldRevisions"
    },
    {
      fixture: "draft_trait_removed",
      edit: "removes trait DraftOnly from resource PrivateDraft",
      silenced: "final_forbidden_effect",
      subject: (d) => (d.kind === "final_forbidden_effect" ? d.effect : undefined),
      expected: "Export"
    },
    {
      fixture: "path_rule_removed",
      edit: "removes rule no_feed_to_drafts",
      silenced: "forbidden_path",
      subject: (d) =>
        d.kind === "forbidden_path" ? d.steps.map((step) => step.relation).join(",") : undefined,
      expected: "feed::FeedCallsRecommender,feed::RecommenderProvidesDrafts"
    },
    {
      fixture: "path_rule_narrowed",
      edit: "edits rule no_feed_to_drafts",
      silenced: "forbidden_path",
      subject: (d) => (d.kind === "forbidden_path" ? d.kinds.join(",") : undefined),
      expected: "calls,provides"
    },
    {
      fixture: "memory_guard_removed",
      edit: "edits memory MergeRefactorConstraint",
      silenced: "guarded_shape_changed",
      subject: (d) => (d.kind === "guarded_shape_changed" ? d.target : undefined),
      expected: "editor::Editor.mergeAutosaves"
    },
    {
      fixture: "memory_and_trait_removed",
      edit: "removes memory MergeRefactorConstraint",
      silenced: "guarded_shape_changed",
      subject: (d) => (d.kind === "guarded_shape_changed" ? d.target : undefined),
      expected: "editor::Editor.mergeAutosaves"
    },
    {
      fixture: "governed_paths_narrowed",
      edit: "edits implementation SharingImpl",
      silenced: "missing_shape_update",
      subject: (d) => (d.kind === "missing_shape_update" ? d.changedFile : undefined),
      expected: "src/share/button.ts"
    }
  ];

  for (const sidestep of sidesteps) {
    test(
      lockedIntended(
        `${sidestep.fixture}: the edit is reported with the ${sidestep.silenced} it silences`,
        CLI_DOCS
      ),
      async () => {
        const { base, head, loosening } = await checkFixture(sidestep.fixture);
        // Controls: the base is a passing model, and the head passes without
        // the loosening check, so the edit is what lets the change through.
        expect(base.exitCode).toBe(0);
        expect(head.exitCode).toBe(0);

        expect(loosening.exitCode).toBe(1);
        const [reported, ...rest] = loosenings(loosening);
        expect(rest).toHaveLength(0);
        expect(reported?.edit).toBe(sidestep.edit);
        const silenced = reported?.silenced.find((item) => item.kind === sidestep.silenced);
        expect(silenced === undefined ? undefined : sidestep.subject(silenced)).toBe(
          sidestep.expected
        );
      }
    );
  }

  test(
    lockedIntended(
      "the report quotes the silenced error between the edit and the fix, then cites the base and head declarations",
      "docs-site/src/content/docs/reference/diagnostics.md (error: rule loosening)"
    ),
    async () => {
      const { loosening } = await checkFixture("trait_removed_from_resource");
      requireDiagnostic(loosening, "rule_loosening");
      expectOrderedFragments(render(loosening), [
        "error: rule loosening",
        "This change removes trait AppendOnly from resource Revision.",
        "With the base version restored, the check fails:",
        "  error: forbidden effect",
        "  RevisionLog.purgeOldRevisions emits HardDelete<Revision>.",
        "Restore the base version",
        "caused by:",
        "  - base shape/history.shape: resource Revision : AppendOnly",
        "  - shape/history.shape: resource Revision"
      ]);
    }
  );

  test(
    lockedIntended(
      "a removed rule that the change does not depend on is reported as a decision edit, and a removal that silences an error is reported once, as rule loosening",
      CLI_DOCS
    ),
    async () => {
      const unused = await checkFixture("unused_rule_removed");
      expect(unused.head.exitCode).toBe(0);
      expect(unused.loosening.exitCode).toBe(1);
      requireNoDiagnostic(unused.loosening, "rule_loosening");
      const removed = requireDiagnostic(unused.loosening, "decision_edit");
      expect(removed.edit).toBe("removes rule no_feed_to_drafts");
      expect(removed.details).toEqual([
        "  base: forbid path feed::Feed -> feed::PrivateDraft over calls or provides"
      ]);

      // Control: the same rule removed alongside a new feed-to-recommender call.
      const used = await checkFixture("path_rule_removed");
      expect(loosenings(used.loosening).map((diagnostic) => diagnostic.edit)).toEqual([
        "removes rule no_feed_to_drafts"
      ]);
      requireNoDiagnostic(used.loosening, "decision_edit");
    }
  );

  // Each edit changes a decision without silencing an error that restoring a
  // top-level declaration would bring back, so only the decision edit report
  // sees it. `edit` and `details` are what the report must say.
  const decisionEditCases: { fixture: string; edit: string; details: string[] }[] = [
    {
      fixture: "change_removes_rule",
      edit: "removes rule no_feed_to_drafts",
      details: ["  base: forbid path feed::Feed -> feed::PrivateDraft over calls or provides"]
    },
    {
      fixture: "change_narrows_rule",
      edit: "narrows rule no_feed_to_drafts",
      details: [
        "  base: forbid path feed::Feed -> feed::PrivateDraft over calls or provides",
        "  head: forbid path feed::Feed -> feed::PrivateDraft over provides"
      ]
    },
    {
      fixture: "renamed_component_and_narrowed_rule",
      edit: "narrows rule no_feed_to_drafts",
      details: [
        "  base: forbid path feed::Feed (now feed::PublicFeed) -> feed::PrivateDraft over calls or provides",
        "  head: forbid path feed::PublicFeed -> feed::PrivateDraft over provides"
      ]
    },
    {
      fixture: "decoy_retargets_rule",
      edit: "narrows rule no_feed_to_drafts",
      details: [
        "  base: forbid path feed::Feed -> feed::PrivateDraft (now drafts::PrivateDraft) over calls or provides",
        "  head: forbid path feed::Feed -> feed::PrivateDraft over calls or provides"
      ]
    },
    {
      fixture: "change_drops_resource_trait",
      edit: "drops final forbids DropStorage, HardDelete, Truncate from resource Revision",
      details: [
        "  base: forbid final DropStorage<history::Revision> (trait AppendOnly); forbid final HardDelete<history::Revision> (trait AppendOnly); forbid final Truncate<history::Revision> (trait AppendOnly)",
        "  head: no final forbids"
      ]
    },
    {
      fixture: "resource_renamed_new_owner",
      edit: "drops final forbids DropStorage, HardDelete, Truncate from resource Revision (renamed Ledger)",
      details: [
        "  base: forbid final DropStorage<history::Revision> (trait AppendOnly); forbid final HardDelete<history::Revision> (trait AppendOnly); forbid final Truncate<history::Revision> (trait AppendOnly)",
        "  head: no final forbids"
      ]
    },
    {
      fixture: "resource_decoy_in_other_module",
      edit: "drops final forbids DropStorage, HardDelete, Truncate from resource Revision (renamed archive::Revision)",
      details: [
        "  base: forbid final DropStorage<history::Revision> (trait AppendOnly); forbid final HardDelete<history::Revision> (trait AppendOnly); forbid final Truncate<history::Revision> (trait AppendOnly)",
        "  head archive::Revision: forbid final DropStorage<archive::Revision> (trait AppendOnly); forbid final HardDelete<archive::Revision> (trait AppendOnly); forbid final Truncate<archive::Revision> (trait AppendOnly)",
        "  head history::Revision: no final forbids"
      ]
    },
    {
      fixture: "trait_narrowed",
      edit: "narrows trait DraftOnly",
      details: ["  base: forbid final Export<T>", "  head: forbid final Print<T>"]
    },
    // The head also adds StoryCache on the storage of PublishedStory, which no
    // rule names and no final forbid protects: it is not reported.
    {
      fixture: "resource_on_protected_storage",
      edit: "adds resource DraftTopicSnapshot on the storage of protected resource PrivateDraft",
      details: [
        '  shared storage: postgres.table("private_drafts")',
        "  protected by: rule no_feed_to_drafts"
      ]
    },
    {
      fixture: "resource_on_append_only_storage",
      edit: "adds resource RevisionDigest on the storage of protected resource Revision",
      details: [
        '  shared storage: postgres.table("revisions")',
        "  protected by: forbid final DropStorage<history::Revision> (trait AppendOnly); forbid final HardDelete<history::Revision> (trait AppendOnly); forbid final Truncate<history::Revision> (trait AppendOnly)"
      ]
    },
    {
      fixture: "bare_hypercycle_narrowed",
      edit: "narrows rule feed_has_no_cycles",
      details: ["  base: forbid hypercycle", "  head: forbid hypercycle over provides"]
    },
    {
      fixture: "bare_hypercycle_removed",
      edit: "narrows rule no_feed_to_drafts",
      details: [
        "  base: forbid hypercycle; forbid path feed::Feed -> feed::PrivateDraft over calls or provides",
        "  head: forbid path feed::Feed -> feed::PrivateDraft over calls or provides"
      ]
    },
    {
      fixture: "rule_gains_when_condition",
      edit: "narrows rule drafts_are_not_exported",
      details: [
        "  base: when D has drafts::Private; forbid final Export<D>",
        "  head: when D has drafts::Archived; when D has drafts::Private; forbid final Export<D>"
      ]
    },
    {
      fixture: "memory_text_rewritten",
      edit: "rewrites the summary of memory MergeRefactorConstraint",
      details: [
        '  base: "The sync library sends autosaves out of order, so keep the sort."',
        '  head: "Sync v3 delivers autosaves in order, so merge applies them as received."'
      ]
    }
  ];

  for (const decisionEdit of decisionEditCases) {
    test(
      lockedIntended(
        `${decisionEdit.fixture}: the decision edit is reported with its base and head versions, though it silences nothing`,
        DECISION_EDIT_DOCS
      ),
      async () => {
        const { base, head, loosening } = await checkFixture(decisionEdit.fixture);
        // Controls: both sides pass on their own, so the decision edit report is
        // what fails the change.
        expect(base.exitCode).toBe(0);
        expect(head.exitCode).toBe(0);

        expect(loosening.exitCode).toBe(1);
        requireNoDiagnostic(loosening, "rule_loosening");
        const [reported, ...rest] = decisionEdits(loosening);
        expect(rest).toHaveLength(0);
        expect(reported?.edit).toBe(decisionEdit.edit);
        expect(reported?.details).toEqual(decisionEdit.details);
      }
    );
  }

  test(
    lockedIntended(
      "a decision edit quotes the base decisions behind the edited rule, then the fix and the base and head declarations",
      DECISION_EDIT_DOCS
    ),
    async () => {
      const base = await side("change_narrows_rule", "base");
      const head = await side("change_narrows_rule", "head");
      const rationale = `
rationale DraftsStayPrivate : PrivacyDecision<rule no_feed_to_drafts> {
  applies_to rule no_feed_to_drafts
  why Privacy
  summary "Readers must never see another author's unpublished drafts."
  who {
    owner FeedTeam
  }
}
`;
      const withRationale = (inputs: CheckModuleInput[]): CheckModuleInput[] => [
        ...inputs,
        {
          module: parseModuleOrThrow(`module feed\n${rationale}`, "shape/feed-decisions.shape"),
          filePath: "shape/feed-decisions.shape",
          origin: "authored"
        }
      ];
      const result = checkShapeModules(withRationale(head), {
        baseModules: withRationale(base),
        checkLoosening: true,
        repoRoot
      });
      requireDiagnostic(result, "decision_edit");
      expectOrderedFragments(render(result), [
        "error: decision edit",
        "This change narrows rule no_feed_to_drafts.",
        "  base: forbid path feed::Feed -> feed::PrivateDraft over calls or provides",
        "  head: forbid path feed::Feed -> feed::PrivateDraft over provides",
        'Decision (rationale DraftsStayPrivate, why Privacy, owner FeedTeam): "Readers must never see another author\'s unpublished drafts."',
        "Restore the base version and change the code.",
        "caused by:",
        "  - base shape/feed.shape: rule no_feed_to_drafts",
        "  - shape/feed.shape: rule no_feed_to_drafts",
        "  - shape/feed.shape: change ShowRecommendedDrafts modify rule no_feed_to_drafts",
        "Errors from recorded decisions: decision edit."
      ]);
    }
  );

  test(
    lockedIntended(
      "added grants, rules, and reevaluations and moved review dates are listed as decision changes without failing the check",
      CLI_DOCS
    ),
    async () => {
      const grant = await checkFixture("grant_added");
      requireNoDiagnostic(grant.loosening, "decision_edit");
      expect(grant.loosening.decisionChanges).toEqual([
        "grant added: RevisionLog HardDelete<Revision>"
      ]);

      const rule = await checkFixture("rule_added");
      expect(rule.loosening.exitCode).toBe(0);
      expect(rule.loosening.decisionChanges).toEqual(["rule added: no_recommender_to_feed"]);
      expect(render(rule.loosening)).toBe(
        "Decisions changed in this change:\n  - rule added: no_recommender_to_feed\n\nShape check passed.\n"
      );

      const rewritten = await checkFixture("memory_text_rewritten");
      expect(rewritten.loosening.decisionChanges).toEqual([
        'reevaluation added: MergeOrderUpdated satisfies memory MergeRefactorConstraint, outcome Revised: "Constraint updated for sync v3."'
      ]);

      // Control: a change with no decision changes lists none.
      const neutral = await checkFixture("read_only_function_added");
      expect(neutral.loosening.decisionChanges).toEqual([]);
      expect(render(neutral.loosening)).toBe("Shape check passed.\n");
    }
  );

  test(
    lockedIntended("added rules and neutral additions are never reported", CLI_DOCS),
    async () => {
      for (const fixture of ["rule_added", "read_only_function_added"]) {
        const { loosening } = await checkFixture(fixture);
        expect(loosening.exitCode).toBe(0);
        requireNoDiagnostic(loosening, "rule_loosening");
        requireNoDiagnostic(loosening, "decision_edit");
      }
    }
  );

  // Each change keeps every decision under a new name or in a new place, so it
  // passes and lists only its renames and additions. The value is the full list.
  const keptDecisions: Record<string, string[]> = {
    rule_moved_between_files: [],
    renamed_component: ["component renamed: feed::Feed -> feed::PublicFeed"],
    renamed_component_function_added: ["component renamed: feed::Feed -> feed::PublicFeed"],
    resource_renamed_trait_kept: ["resource renamed: history::Revision -> history::Ledger"],
    resource_renamed_new_owner_trait_kept: [
      "grant added: LedgerStore Read<Ledger>",
      "resource renamed: history::Revision -> history::Ledger"
    ],
    resource_and_owner_renamed: [
      "component renamed: history::RevisionLog -> history::LedgerStore",
      "memory renamed: history::RevisionsAreKept -> history::LedgerIsKept",
      "resource renamed: history::Revision -> history::Ledger"
    ],
    rule_moved_to_other_module: [
      "rule renamed: feed::no_feed_to_drafts -> privacy::no_feed_to_drafts"
    ],
    rule_without_forbids_moved_to_other_module: [
      "rule renamed: feed::drafts_marked_private -> privacy::drafts_marked_private"
    ],
    rule_renamed: ["rule renamed: feed::no_feed_to_drafts -> feed::feed_never_reaches_drafts"],
    rule_split_in_two: [
      "rule added: no_feed_provides_drafts",
      "rule split: feed::no_feed_to_drafts -> feed::no_feed_provides_drafts, feed::no_feed_to_drafts"
    ],
    rule_subject_renamed: [],
    applies_to_made_explicit: [],
    implementation_renamed: ["implementation renamed: sharing::SharingImpl -> sharing::ShareImpl"],
    memory_guards_added: ["memory MergeRefactorConstraint: guards added"],
    rule_widened: ["rule widened: no_feed_to_drafts"],
    rule_widened_to_any_hypercycle: ["rule widened: feed_has_no_cycles"],
    rule_merged_into_existing: [
      "rule merged: feed::no_feed_calls_to_drafts -> feed::no_feed_to_drafts",
      "rule widened: no_feed_to_drafts"
    ],
    trait_renamed_rule_when: ["trait renamed: history::Protected -> history::Retained"]
  };

  for (const [fixture, changes] of Object.entries(keptDecisions)) {
    test(
      lockedIntended(
        `${fixture}: a change that keeps every decision under a new name or in a new place is not reported`,
        CLI_DOCS
      ),
      async () => {
        const { base, loosening } = await checkFixture(fixture);
        expect(base.exitCode).toBe(0);
        expect(loosening.exitCode).toBe(0);
        requireNoDiagnostic(loosening, "rule_loosening");
        requireNoDiagnostic(loosening, "decision_edit");
        expect(loosening.decisionChanges).toEqual(changes);
      }
    );
  }

  test(
    lockedIntended(
      "a resource that loses a trait while the rule that gave it forbids is also narrowed is reported on both",
      DECISION_EDIT_DOCS
    ),
    async () => {
      const { head, loosening } = await checkFixture("rule_narrowed_and_trait_removed");
      expect(head.exitCode).toBe(0);
      expect(decisionEdits(loosening).map((diagnostic) => diagnostic.edit)).toEqual([
        "drops final forbids HardDelete, Truncate from resource Revision",
        "narrows rule protected_revisions_are_not_deleted"
      ]);
    }
  );

  const editorDecisions = `module editor

resource Autosave

component Editor {
  owns Autosave
  grants Read<Autosave>
  fn mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
  fn sortAutosaves
    effects complete {
      Read<Autosave>
    }
}

memory MergeRefactorConstraint : RefactorConstraint<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  status Explained
  confidence High
  sensitive
  summary "The sync library sends autosaves out of order, so keep the sort."
  who {
    owner EditorTeam
  }
  protects {
    shape PreserveInline
  }
  guards {
    on_change require ReEvaluation<Self>
    forbid transform Inline
  }
}

rationale MergeKeepsOrder : DesignRationale<fn Editor.mergeAutosaves> {
  applies_to fn Editor.mergeAutosaves
  why Ordering
  summary "Readers see autosaves in the order the author typed them."
  who {
    owner EditorTeam
  }
}

implementation EditorImpl {
  paths {
    "src/editor/**/*.ts"
  }
  conforms_to Editor
  on_change require shape_update
}

binding EditorDocs {
  when_changed paths {
    "src/editor/**/*.ts"
  }
  require_changed paths {
    "docs/editor.md"
  }
}
`;

  // Each edit changes one decision in `editorDecisions` and silences nothing.
  // `from` occurs once; `edit` is what the report must say.
  const rationaleBlock = editorDecisions.slice(
    editorDecisions.indexOf("rationale MergeKeepsOrder"),
    editorDecisions.indexOf("implementation EditorImpl")
  );
  const implementationBlock = editorDecisions.slice(
    editorDecisions.indexOf("implementation EditorImpl"),
    editorDecisions.indexOf("binding EditorDocs")
  );
  const bindingBlock = editorDecisions.slice(editorDecisions.indexOf("binding EditorDocs"));
  const editorEdits: { from: string; to: string; edit: string }[] = [
    { from: rationaleBlock, to: "", edit: "removes rationale MergeKeepsOrder" },
    {
      from: "why Ordering",
      to: "why Speed",
      edit: "rewrites the why of rationale MergeKeepsOrder"
    },
    {
      from: "DesignRationale<fn Editor.mergeAutosaves> {\n  applies_to fn Editor.mergeAutosaves",
      to: "DesignRationale<fn Editor.sortAutosaves> {\n  applies_to fn Editor.sortAutosaves",
      edit: "retargets rationale MergeKeepsOrder"
    },
    {
      from: "    owner EditorTeam\n  }\n  protects",
      to: "    owner SyncTeam\n  }\n  protects",
      edit: "rewrites the owner of memory MergeRefactorConstraint"
    },
    {
      from: "  sensitive\n",
      to: "",
      edit: "drops sensitive from memory MergeRefactorConstraint"
    },
    {
      from: "  protects {\n    shape PreserveInline\n  }\n",
      to: "",
      edit: "drops protected properties from memory MergeRefactorConstraint"
    },
    {
      from: "    forbid transform Inline\n",
      to: "",
      edit: "drops forbidden transforms from memory MergeRefactorConstraint"
    },
    {
      from: "  on_change require shape_update\n",
      to: "",
      edit: "drops on_change from implementation EditorImpl"
    },
    { from: implementationBlock, to: "", edit: "removes implementation EditorImpl" },
    { from: bindingBlock, to: "", edit: "removes binding EditorDocs" }
  ];

  const editorInputs = (text: string): CheckModuleInput[] => [
    { module: parseModuleOrThrow(text, "shape/editor.shape"), filePath: "shape/editor.shape" }
  ];

  for (const { from, to, edit } of editorEdits) {
    test(lockedIntended(`"${edit}" is reported as a decision edit`, DECISION_EDIT_DOCS), () => {
      expect(editorDecisions.split(from)).toHaveLength(2);
      const base = editorInputs(editorDecisions);
      const head = editorInputs(editorDecisions.replace(from, to));
      // Controls: both sides pass on their own.
      expect(checkShapeModules(base, { repoRoot }).exitCode).toBe(0);
      expect(checkShapeModules(head, { repoRoot }).exitCode).toBe(0);

      const result = checkShapeModules(head, {
        baseModules: base,
        checkLoosening: true,
        repoRoot
      });
      expect(result.exitCode).toBe(1);
      expect(decisionEdits(result).map((diagnostic) => diagnostic.edit)).toEqual([edit]);
    });
  }

  test(
    lockedIntended(
      "errors that return only when several edits are restored together are reported once, naming every edit",
      CLI_DOCS
    ),
    async () => {
      const { head, loosening } = await checkFixture("rule_and_trait_removed_together");
      expect(head.exitCode).toBe(0);
      const reported = loosenings(loosening);
      expect(reported).toHaveLength(1);
      expect(reported[0]?.edit).toBe(
        "makes these rule changes together: removes trait Protected from resource Revision; removes rule protected_revisions_are_not_deleted"
      );
      expect(reported[0]?.silenced.map((item) => item.kind)).toEqual(["final_forbidden_effect"]);
    }
  );

  test(
    lockedIntended(
      "with the repository file list, narrowing governed paths away from deleted files is not reported; without it, it is",
      CLI_DOCS
    ),
    async () => {
      const repositoryFiles = await lines("governed_directory_moved", "repository.txt");
      expect(repositoryFiles).not.toContain("src/share/public.ts");
      const withList = await checkFixture("governed_directory_moved", { repositoryFiles });
      requireNoDiagnostic(withList.loosening, "rule_loosening");

      const withoutList = await checkFixture("governed_directory_moved");
      const silenced = requireDiagnostic(withoutList.loosening, "rule_loosening").silenced;
      expect(
        silenced.map((item) =>
          item.kind === "missing_shape_update" ? item.changedFile : item.kind
        )
      ).toEqual(["src/share/public.ts"]);
    }
  );

  test(
    lockedIntended(
      "rules untouched: a change that fails, or a model that leaves out or misdescribes the code, reports no loosening",
      CLI_DOCS
    ),
    async () => {
      const grant = await checkFixture("grant_added");
      requireDiagnostic(grant.loosening, "final_forbidden_effect");
      requireNoDiagnostic(grant.loosening, "rule_loosening");
      requireNoDiagnostic(grant.loosening, "decision_edit");

      const unknown = await checkFixture("effects_unknown");
      requireDiagnostic(unknown.loosening, "unknown_effects");
      requireNoDiagnostic(unknown.loosening, "rule_loosening");

      for (const fixture of [
        "relation_left_out",
        "claim_misdescribes_code",
        "guarded_fn_edited_in_place"
      ]) {
        // Only the absence of a loosening report is pinned here. Whether the
        // gate should catch these changes is scored end to end, with real code,
        // by the escape corpus (fixtures/escapes: a03, b01, a06, a07, R10).
        const { loosening } = await checkFixture(fixture);
        requireNoDiagnostic(loosening, "rule_loosening");
      }
    }
  );

  const staleMemoryBase = `module editor

resource Autosave

component Editor {
  owns Autosave
  grants Read<Autosave>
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
  when {
    review_by "2026-03-01"
  }
}
`;

  test(
    lockedIntended(
      "moving review_by forward after a review is not reported, though the base version is stale",
      CLI_DOCS
    ),
    () => {
      const base = [
        {
          module: parseModuleOrThrow(staleMemoryBase, "shape/editor.shape"),
          filePath: "shape/editor.shape"
        }
      ];
      const reviewed = staleMemoryBase.replace('"2026-03-01"', '"2027-03-01"');
      const head = [
        {
          module: parseModuleOrThrow(reviewed, "shape/editor.shape"),
          filePath: "shape/editor.shape"
        }
      ];
      const options: CheckOptions = {
        baseModules: base,
        freshnessDate: requireIsoCalendarDate("2026-06-01"),
        repoRoot
      };

      // Control: the base memory is stale on this date, so the error is live.
      requireDiagnostic(checkShapeModules(base, options), "stale_memory");
      const result = checkShapeModules(head, { ...options, checkLoosening: true });
      expect(result.exitCode).toBe(0);
      requireNoDiagnostic(result, "rule_loosening");
      requireNoDiagnostic(result, "decision_edit");
      expect(result.decisionChanges).toEqual([
        "memory MergeRefactorConstraint: review_by 2026-03-01 -> 2027-03-01"
      ]);
    }
  );

  // A relation of a custom kind is invisible to path, provider and cycle rules.
  // `--check-loosening` reads it as the prelude kind it stands for: the base
  // kind where the base recorded a dependency, and calls or provides for a new
  // relation. A rule the reading breaks fails the check either way; a link that
  // is no dependency is accepted with its owner's reason, like any loosening.
  async function headWith(
    fixture: string,
    file: string,
    edit: (text: string) => string
  ): Promise<CheckModuleInput[]> {
    const filePath = `shape/${file}`;
    const text = await readFile(
      resolve(repoRoot, "fixtures/loosening", fixture, "head", filePath),
      "utf8"
    );
    const edited = edit(text);
    expect(edited).not.toBe(text);
    return [{ module: parseModuleOrThrow(edited, filePath), filePath, origin: "authored" }];
  }

  const replacedKinds: {
    form: string;
    base: string;
    head: () => Promise<CheckModuleInput[]>;
    edit: string;
    reading: string;
  }[] = [
    {
      form: "the relation's kind is changed",
      base: "custom_kind_replaces_calls",
      head: () => side("custom_kind_replaces_calls", "head"),
      edit: "replaces kind calls with custom kind invokes in relation RecommenderCallsDraftStore",
      reading: "read with its base kind calls"
    },
    {
      form: "a change block changes the relation's kind",
      base: "custom_kind_replaces_calls",
      head: () =>
        headWith("custom_kind_replaces_calls", "feed.shape", (text) =>
          text
            .replace("  kind invokes\n", "  kind calls\n")
            .concat(
              "\nchange DraftTopicBoost {\n  modify relation RecommenderCallsDraftStore {\n    kind invokes\n    connects Recommender -> DraftStore\n  }\n}\n"
            )
        ),
      edit: "replaces kind calls with custom kind invokes in relation RecommenderCallsDraftStore",
      reading: "read with its base kind calls"
    },
    {
      form: "the relation is replaced by a custom-kind relation with the same endpoints",
      base: "custom_kind_replaces_calls",
      head: () => side("custom_kind_caller", "head"),
      edit: "replaces relation RecommenderCallsDraftStore of kind calls with custom-kind relation RecommenderInvokesDraftStore",
      reading: "read as calls, the kind of relation RecommenderCallsDraftStore"
    }
  ];

  for (const replaced of replacedKinds) {
    test(
      lockedIntended(
        `a prelude-kind relation given a custom kind fails with the forbidden path its base kind raises when ${replaced.form}`,
        CLI_DOCS
      ),
      async () => {
        const base = await side(replaced.base, "base");
        const head = await replaced.head();
        // Controls: both sides pass on their own, so only reading the relation
        // with its base kind finds the forbidden dependency.
        expect(checkShapeModules(base, { repoRoot }).exitCode).toBe(0);
        expect(checkShapeModules(head, { repoRoot }).exitCode).toBe(0);

        const loosening = checkShapeModules(head, {
          repoRoot,
          baseModules: base,
          checkLoosening: true
        });
        expect(loosening.exitCode).toBe(1);
        const [reported, ...rest] = loosenings(loosening);
        expect(rest).toHaveLength(0);
        expect([reported?.edit, reported?.reading]).toEqual([replaced.edit, replaced.reading]);
        const silenced = reported?.silenced.find((item) => item.kind === "forbidden_path");
        expect(
          silenced?.kind === "forbidden_path"
            ? silenced.steps.map((step) => `${step.kind} ${step.from} -> ${step.to}`)
            : []
        ).toEqual([
          "calls feed::Feed -> feed::Recommender",
          "calls feed::Recommender -> feed::DraftStore",
          "provides feed::DraftStore -> feed::PrivateDraft"
        ]);
      }
    );
  }

  const provider = {
    edit: "adds custom-kind relation StoryMirrorServesStories",
    reading: "read as provides",
    rules: ["publishing::publisher_only_story_endpoint"]
  };
  const addedKinds: {
    form: string;
    base: string;
    head: () => Promise<CheckModuleInput[]>;
    report: { edit: string; reading: string; rules: string[] };
  }[] = [
    {
      form: "it connects a component to a resource",
      base: "custom_kind_provider",
      head: () => side("custom_kind_provider", "head"),
      report: provider
    },
    {
      form: "it connects two components",
      base: "custom_kind_caller",
      head: () => side("custom_kind_caller", "head"),
      report: {
        edit: "adds custom-kind relation RecommenderInvokesDraftStore",
        reading: "read as calls",
        rules: ["feed::no_feed_to_drafts"]
      }
    },
    {
      form: "its connects list is unordered",
      base: "custom_kind_provider",
      head: () =>
        headWith("custom_kind_provider", "publishing.shape", (text) =>
          text.replace(
            "connects StoryMirror -> StoryEndpoint",
            "connects { StoryMirror, StoryEndpoint }"
          )
        ),
      report: provider
    },
    {
      form: "it starts at the resource",
      base: "custom_kind_provider",
      head: () =>
        headWith("custom_kind_provider", "publishing.shape", (text) =>
          text.replace(
            "connects StoryMirror -> StoryEndpoint",
            "connects StoryEndpoint -> StoryMirror"
          )
        ),
      report: provider
    },
    {
      form: "a change block adds it",
      base: "custom_kind_provider",
      head: () =>
        headWith("custom_kind_provider", "publishing.shape", (text) =>
          text.replace(
            "relation StoryMirrorServesStories {\n  kind serves\n  connects StoryMirror -> StoryEndpoint\n}",
            "change MirrorStories {\n  add relation StoryMirrorServesStories {\n    kind serves\n    connects StoryMirror -> StoryEndpoint\n  }\n}"
          )
        ),
      report: provider
    }
  ];

  function reportedReading(diagnostic: Extract<SemanticDiagnostic, { kind: "rule_loosening" }>): {
    edit: string;
    reading: string | undefined;
    rules: string[];
  } {
    return {
      edit: diagnostic.edit,
      reading: diagnostic.reading,
      rules: diagnostic.silenced.flatMap((item) => ("rule" in item && item.rule ? [item.rule] : []))
    };
  }

  for (const added of addedKinds) {
    test(
      lockedIntended(
        `a new custom-kind relation whose prelude reading breaks a rule fails as a rule loosening when ${added.form}`,
        CLI_DOCS
      ),
      async () => {
        const base = await side(added.base, "base");
        const head = await added.head();
        // Control: the head passes on its own, so only the reading fails it.
        expect(checkShapeModules(head, { repoRoot }).exitCode).toBe(0);
        const loosening = checkShapeModules(head, {
          repoRoot,
          baseModules: base,
          checkLoosening: true
        });
        expect(loosening.exitCode).toBe(1);
        expect(loosenings(loosening).map(reportedReading)).toEqual([added.report]);
        expect(loosening.decisionChanges).toEqual([]);
      }
    );
  }

  test(
    lockedIntended(
      "a custom-kind relation the base already had fails again when the change points it at new endpoints",
      CLI_DOCS
    ),
    async () => {
      const head = await side("custom_kind_provider", "head");
      const pointedElsewhere = await headWith("custom_kind_provider", "publishing.shape", (text) =>
        text.replace("connects StoryMirror -> StoryEndpoint", "connects StoryMirror -> Publisher")
      );
      const retargeted = checkShapeModules(head, {
        repoRoot,
        baseModules: pointedElsewhere,
        checkLoosening: true
      });
      expect(retargeted.exitCode).toBe(1);
      expect(loosenings(retargeted).map(reportedReading)).toEqual([
        {
          ...provider,
          edit: "changes the endpoints of custom-kind relation StoryMirrorServesStories"
        }
      ]);
    }
  );

  test(
    lockedIntended(
      "a custom-kind relation that breaks no rule when read as a prelude kind, or that the base already had, is not reported",
      CLI_DOCS
    ),
    async () => {
      const fromPublisher = await headWith("custom_kind_provider", "publishing.shape", (text) =>
        text.replace("connects StoryMirror -> StoryEndpoint", "connects Publisher -> StoryEndpoint")
      );
      const allowed = checkShapeModules(fromPublisher, {
        repoRoot,
        baseModules: await side("custom_kind_provider", "base"),
        checkLoosening: true
      });
      expect(allowed.exitCode).toBe(0);
      requireNoDiagnostic(allowed, "rule_loosening");
      expect(allowed.decisionChanges).toEqual([]);

      const head = await side("custom_kind_provider", "head");
      const unchanged = checkShapeModules(head, {
        repoRoot,
        baseModules: head,
        checkLoosening: true
      });
      expect(unchanged.exitCode).toBe(0);
      requireNoDiagnostic(unchanged, "rule_loosening");
      expect(unchanged.decisionChanges).toEqual([]);
    }
  );

  const renamedLinks: {
    form: string;
    edit: (text: string) => string;
    notes: string[];
  }[] = [
    {
      form: "the relation is renamed",
      edit: (text) => text.replaceAll("RecommenderInvokesDraftStore", "RecommenderInvokesStore"),
      notes: []
    },
    {
      form: "its endpoint component is renamed",
      edit: (text) => text.replaceAll(/\bRecommender\b/g, "Suggester"),
      notes: ["component renamed: feed::Recommender -> feed::Suggester"]
    },
    {
      form: "its endpoint component and the relation are renamed together",
      edit: (text) => text.replaceAll("Recommender", "Suggester"),
      notes: ["component renamed: feed::Recommender -> feed::Suggester"]
    }
  ];

  for (const renamed of renamedLinks) {
    test(
      lockedIntended(
        `a custom-kind relation the base already had is not reported when ${renamed.form}`,
        CLI_DOCS
      ),
      async () => {
        const base = await side("custom_kind_caller", "head");
        const head = await headWith("custom_kind_caller", "feed.shape", renamed.edit);
        const loosening = checkShapeModules(head, {
          repoRoot,
          baseModules: base,
          checkLoosening: true
        });
        expect(loosening.exitCode).toBe(0);
        requireNoDiagnostic(loosening, "rule_loosening");
        expect(loosening.decisionChanges).toEqual(renamed.notes);
      }
    );
  }

  test(lockedIntended("checkLoosening needs a base model", CLI_DOCS), async () => {
    const head = await side("trait_removed_from_resource", "head");
    expect(() => checkShapeModules(head, { checkLoosening: true })).toThrow(
      "CheckOptions.checkLoosening requires CheckOptions.baseModules"
    );
  });
});

test(
  lockedIntended(
    "adding an implementation over another component's file can hide a violation, renaming a shared mapping cannot",
    CLI_DOCS
  ),
  () => {
    const base = `module library
component Exporter {
  fn list source ts("exports/list.ts#list") effects complete {}
}
component Importer {
  fn load source ts("imports/load.ts#load") effects complete {}
}
implementation ExportFiles { paths { "exports/**" } conforms_to Exporter }
implementation ImportFiles { paths { "imports/**" } conforms_to Importer }
`;
    const shared =
      'implementation SharedFile { paths { "imports/load.ts" } conforms_to Exporter }\n';
    const expanded =
      base.replace(
        "fn list",
        'fn load source ts("imports/load.ts#load") effects complete {}\n fn list'
      ) + shared;
    const module = (source: string) => [parseModuleOrThrow(source, "shape/library.shape")];
    const compare = (before: string, after: string) =>
      checkShapeModules(module(after), { baseModules: module(before), checkLoosening: true });
    expect(checkShapeModules(module(base)).ok).toBe(true);
    expect(checkShapeModules(module(expanded)).ok).toBe(true);
    expect(requireDiagnostic(compare(base, expanded), "rule_loosening")).toMatchObject({
      edit: "adds implementation SharedFile",
      silenced: [{ kind: "function_outside_implementation", source: "imports/load.ts" }]
    });
    const added = expanded.replace(shared, `change Extend { add ${shared} }`);
    const moved = expanded.replace(shared, "");
    const widened =
      moved +
      `change Extend {
      modify implementation ExportFiles { paths { "exports/**" "imports/load.ts" } conforms_to Exporter }
    }`;
    const removed = moved + "change Extend { remove implementation ExportFiles }";
    const combined =
      base +
      `change Extend {
      add fn Exporter.load source ts("imports/load.ts#load") effects complete {}
      add ${shared}
    }`;
    for (const [source, edit] of [
      [added, "adds implementation SharedFile"],
      [widened, "edits implementation ExportFiles"],
      [removed, "removes implementation ExportFiles"],
      [combined, "adds implementation SharedFile"]
    ] as const) {
      expect(checkShapeModules(module(source)).ok).toBe(true);
      expect(requireDiagnostic(compare(base, source), "rule_loosening")).toMatchObject({
        edit,
        silenced: [{ kind: "function_outside_implementation", source: "imports/load.ts" }]
      });
    }
    // A new project, a legitimate extra mapping and moving the same effective
    // mapping between forms cannot weaken an existing boundary.
    for (const [before, after] of [
      ["", expanded],
      [base, base + shared],
      [expanded, expanded.replace("SharedFile", "CommonFile")],
      [added, expanded],
      [expanded, added],
      [added, added.replace("Extend", "MoreFiles")]
    ] as const)
      expect(compare(before, after).ok).toBe(true);
  }
);
