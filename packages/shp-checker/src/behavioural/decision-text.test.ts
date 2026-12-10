// Decision text in failures and queries: a diagnostic raised by a recorded
// decision quotes what the decision says and who owns it, the fix it prints
// starts with the code, and `shp explain` and `shp memory` print the same text.
// Each case has a control that differs only in the decision being present, so a
// renderer that printed a fixed string would fail.

import { describe, expect, test } from "bun:test";
import {
  checkShapeModules,
  explainShapeModules,
  listMemoryGuardsShapeModules,
  type CheckModuleInput,
  type CheckOptions
} from "../index.ts";
import {
  expectOrderedFragments,
  lockedIntended,
  parseModuleOrThrow,
  render,
  requireDiagnostic,
  requireNoDiagnostic
} from "./harness.ts";

const READING = "docs-site/src/content/docs/reference/diagnostics.md (Reading a diagnostic)";
const RULE_REASON = "docs-site/src/content/docs/concepts/design-memory.md (Give a rule its reason)";
const EXPLAIN = "docs-site/src/content/docs/reference/cli.md (shp explain)";

const CLOSING_LINE =
  "These errors come from recorded decisions. Change the code so they hold, or stop and ask the decision's owner. Do not edit a rule, trait, effect list, memory or attestation to clear them.";

const input = (source: string, filePath = "shape/model.shape"): CheckModuleInput[] => [
  { module: parseModuleOrThrow(source, filePath), filePath }
];

const check = (source: string, options: CheckOptions = {}) =>
  checkShapeModules(input(source), { repoRoot: "/repo", ...options });

const editor = (owner: string, change: string) => `module editor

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
${owner}  guards {
    on_change require ReEvaluation<Self>
  }
}
${change}`;

const owned = "  who {\n    owner EditorTeam\n  }\n";

const modifyMerge = `
change RefactorMerge {
  modify fn Editor.mergeAutosaves : RefactorSensitive
    source ts("src/editor/merge.ts#mergeAutosaves")
    effects complete {
      Read<Autosave>
    }
}
`;

const feed = (reasons: string) => `module feed

resource PrivateDraft

component DraftStore {
  owns PrivateDraft
}

component Feed {
  fn buildFeed
    effects complete {
    }
}

relation FeedCallsDraftStore {
  kind calls
  connects Feed -> DraftStore
}

relation DraftStoreProvidesDrafts {
  kind provides
  connects DraftStore -> PrivateDraft
}

rule no_feed_to_drafts {
  forbid path Feed -> PrivateDraft over calls or provides
}

rule no_feed_cycles {
  forbid hypercycle over calls
}
${reasons}`;

const draftsStayPrivate = `
rationale DraftsStayPrivate : PrivacyDecision<rule no_feed_to_drafts> {
  applies_to rule no_feed_to_drafts
  why Privacy
  summary "Readers must never see another author's unpublished drafts."
  who {
    owner FeedTeam
  }
}
`;

const history = (reasons: string, effect = "HardDelete<Revision>") => `module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
  grants Append<Revision>
  fn purgeOldRevisions
    effects complete {
      ${effect}
    }
}
${reasons}`;

const recoverable = `
rationale RevisionsAreRecoverable : DesignRationale<resource Revision> {
  applies_to resource Revision
  why Recoverability
  summary "Writers must always be able to recover an earlier revision."
  who {
    owner HistoryTeam
  }
}
`;

describe("decision text in diagnostics", () => {
  test(
    lockedIntended(
      "a guarded change quotes the guard's summary and owner and puts the code fix first",
      READING
    ),
    () => {
      const result = check(editor(owned, modifyMerge));
      const diagnostic = requireDiagnostic(result, "guarded_shape_changed");
      expect(diagnostic.decisions).toEqual([
        {
          kind: "memory",
          name: "editor::MergeRefactorConstraint",
          owner: "EditorTeam",
          summary: "The sync library sends autosaves out of order, so keep the sort."
        }
      ]);
      expectOrderedFragments(render(result), [
        "fn Editor.mergeAutosaves is protected by memory MergeRefactorConstraint.",
        'Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."',
        "This change modifies the guarded target.",
        "  keep the protected shape;",
        "  if the change keeps the decision, add a reevaluation satisfying memory MergeRefactorConstraint, written for this change, whose summary says how;",
        "  if it drops the decision, stop and ask EditorTeam.",
        "caused by:"
      ]);

      // Control: the same guard with no owner recorded names no team.
      const unowned = render(check(editor("", modifyMerge)));
      expect(unowned).toContain(
        'Decision (memory MergeRefactorConstraint): "The sync library sends autosaves out of order, so keep the sort."'
      );
      expect(unowned).toContain("  if it drops the decision, stop and ask the decision's owner.");
      expect(unowned).not.toContain("EditorTeam");
    }
  );

  test(
    lockedIntended(
      "a guarded source edit quotes the guard's summary and owner before the fix",
      READING
    ),
    () => {
      const result = check(editor(owned, ""), { changedFiles: ["src/editor/merge.ts"] });
      const diagnostic = requireDiagnostic(result, "guarded_source_changed");
      expect(diagnostic.decisions?.map((decision) => decision.owner)).toEqual(["EditorTeam"]);
      expectOrderedFragments(render(result), [
        "src/editor/merge.ts changed. It is the source of fn Editor.mergeAutosaves",
        'Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."',
        "  keep this behaviour, or leave src/editor/merge.ts unchanged;",
        "  if it drops the decision, stop and ask EditorTeam."
      ]);
    }
  );

  test(
    lockedIntended(
      "a rule violation quotes every rationale or memory that applies to that rule, and only those",
      RULE_REASON
    ),
    () => {
      const result = check(feed(draftsStayPrivate));
      const diagnostic = requireDiagnostic(result, "forbidden_path");
      expect(diagnostic.decisions).toEqual([
        {
          kind: "rationale",
          name: "feed::DraftsStayPrivate",
          why: "Privacy",
          owner: "FeedTeam",
          summary: "Readers must never see another author's unpublished drafts."
        }
      ]);
      expectOrderedFragments(render(result), [
        "rule no_feed_to_drafts rejects this dependency path:",
        "witness: Feed -> DraftStore -> PrivateDraft",
        'Decision (rationale DraftsStayPrivate, why Privacy, owner FeedTeam): "Readers must never see another author\'s unpublished drafts."',
        "caused by:"
      ]);

      // Control: a rationale on another rule is not quoted.
      const elsewhere = check(
        feed(draftsStayPrivate.replaceAll("rule no_feed_to_drafts", "rule no_feed_cycles"))
      );
      expect(requireDiagnostic(elsewhere, "forbidden_path").decisions).toEqual([]);
      expect(render(elsewhere)).not.toContain("Decision (");
    }
  );

  test(
    lockedIntended(
      "a final forbidden effect quotes the decisions recorded on the resource",
      READING
    ),
    () => {
      const result = check(history(recoverable));
      const diagnostic = requireDiagnostic(result, "final_forbidden_effect");
      expect(diagnostic.decisions?.map((decision) => decision.name)).toEqual([
        "history::RevisionsAreRecoverable"
      ]);
      expectOrderedFragments(render(result), [
        "AppendOnly forbids final HardDelete<Revision>.",
        'Decision (rationale RevisionsAreRecoverable, why Recoverability, owner HistoryTeam): "Writers must always be able to recover an earlier revision."',
        "caused by:"
      ]);

      // Control: with no recorded reason the final forbid still fails, without a Decision line.
      const bare = check(history(""));
      expect(requireDiagnostic(bare, "final_forbidden_effect").decisions).toEqual([]);
      expect(render(bare)).not.toContain("Decision (");
    }
  );

  test(
    lockedIntended(
      "the closing line is printed once however many decision errors there are, and never for a missing grant alone",
      READING
    ),
    () => {
      const effects = Array.from({ length: 10 }, (_, index) => `fn purge${index}`)
        .map((name) => `  ${name}\n    effects complete {\n      HardDelete<Revision>\n    }`)
        .join("\n");
      const tenFunctions = `module history

resource Revision : AppendOnly

component RevisionLog {
  owns Revision
${effects}
}
`;
      const result = check(tenFunctions);
      expect(
        result.diagnostics.filter((diagnostic) => diagnostic.kind === "final_forbidden_effect")
      ).toHaveLength(10);
      const output = render(result);
      expect(output.split(CLOSING_LINE)).toHaveLength(2);
      expect(output.endsWith(`\n\n${CLOSING_LINE}\n`)).toBe(true);

      // Control: a missing grant is fixed by adding the grant when the component
      // should have it, so it carries no closing line.
      const missingGrant = check(history("", "Read<Revision>"));
      requireDiagnostic(missingGrant, "missing_grant");
      expect(render(missingGrant)).not.toContain(CLOSING_LINE);
    }
  );

  test(
    lockedIntended(
      "rewriting a decision's summary is not reported as a rule loosening when the violation it explains remains",
      "docs-site/src/content/docs/reference/cli.md (Rule loosening)"
    ),
    () => {
      const base = input(feed(draftsStayPrivate));
      const rewritten = feed(
        draftsStayPrivate.replace(
          "Readers must never see another author's unpublished drafts.",
          "Drafts are private."
        )
      );
      const result = check(rewritten, { baseModules: base, checkLoosening: true });
      requireDiagnostic(result, "forbidden_path");
      requireNoDiagnostic(result, "rule_loosening");

      // Control: removing the rule itself is still a loosening.
      const removed = check(rewritten.replace(/rule no_feed_to_drafts \{[^}]*\}/, ""), {
        baseModules: base,
        checkLoosening: true
      });
      requireDiagnostic(removed, "rule_loosening");
    }
  );
});

describe("decision text in queries", () => {
  test(
    lockedIntended(
      "explain on a rule prints its members and the decisions that apply to it",
      EXPLAIN
    ),
    () => {
      const explanation = explainShapeModules(input(feed(draftsStayPrivate)), "no_feed_to_drafts");
      expect(explanation).toBe(
        [
          "feed::no_feed_to_drafts",
          "  kind: rule",
          "  members:",
          "    forbid path Feed -> PrivateDraft over calls or provides",
          "",
          '  Decision (rationale DraftsStayPrivate, why Privacy, owner FeedTeam): "Readers must never see another author\'s unpublished drafts."',
          ""
        ].join("\n")
      );
      // Control: a rule with no recorded reason prints its members only.
      expect(explainShapeModules(input(feed("")), "no_feed_to_drafts")).not.toContain("Decision (");
    }
  );

  test(
    lockedIntended(
      "explain on a memory prints its summary and its reevaluations, newest first",
      EXPLAIN
    ),
    () => {
      const reevaluation = (name: string, decidedOn: string, summary: string) => `
reevaluation ${name} {
  satisfies memory MergeRefactorConstraint
  outcome Confirmed
  summary "${summary}"
  reviewer EditorTeam
  decided_on "${decidedOn}"
  evidence test("src/editor/merge.test.ts")
}
`;
      const model = input(
        editor(
          owned,
          reevaluation("MergeKeptSortEarlier", "2026-04-02", "Merge still sorts by timestamp.") +
            reevaluation("MergeKeptSortLater", "2026-09-28", "The new merge keeps the sort.")
        )
      );
      const explanation = explainShapeModules(model, "MergeRefactorConstraint");
      expectOrderedFragments(explanation, [
        "  owner: EditorTeam",
        '  summary: "The sync library sends autosaves out of order, so keep the sort."',
        "  reevaluations:",
        '    2026-09-28 Confirmed by EditorTeam (MergeKeptSortLater): "The new merge keeps the sort."',
        '    2026-04-02 Confirmed by EditorTeam (MergeKeptSortEarlier): "Merge still sorts by timestamp."'
      ]);
      expect(explainShapeModules(model, "MergeKeptSortLater")).toBe(
        [
          "editor::MergeKeptSortLater",
          "  kind: reevaluation",
          "  satisfies: memory MergeRefactorConstraint",
          "  outcome: Confirmed",
          "  reviewer: EditorTeam",
          "  decided_on: 2026-09-28",
          '  summary: "The new merge keeps the sort."',
          "  evidence:",
          '    test("src/editor/merge.test.ts")',
          ""
        ].join("\n")
      );
      // The function's guard section quotes the guard's summary too.
      expectOrderedFragments(explainShapeModules(model, "Editor.mergeAutosaves"), [
        "  memory guards:",
        "    memory editor::MergeRefactorConstraint",
        '      "The sync library sends autosaves out of order, so keep the sort."'
      ]);
    }
  );

  test(
    lockedIntended(
      "explain on a trait prints its type parameters and final forbids, and an unknown name still exits with no facts",
      EXPLAIN
    ),
    () => {
      const model = input(history(recoverable));
      expect(explainShapeModules(model, "AppendOnly")).toBe(
        [
          "AppendOnly",
          "  kind: trait",
          "  type parameters: T: Resource",
          "  final forbidden effects:",
          "    HardDelete<T>",
          "    Truncate<T>",
          "    DropStorage<T>",
          ""
        ].join("\n")
      );
      expect(explainShapeModules(model, "NoSuchDecision")).toBe(
        "No shape facts found for NoSuchDecision.\n"
      );
    }
  );

  test(
    lockedIntended(
      "memory marks a protects shape label that names no trait, and prints the decision's why and summary",
      "docs-site/src/content/docs/reference/cli.md (shp memory)"
    ),
    () => {
      const protecting = (label: string) =>
        editor(owned.replace("  }\n", `  }\n  protects {\n    shape ${label}\n  }\n`), "");
      const labelled = listMemoryGuardsShapeModules(input(protecting("SortOrder")));
      expectOrderedFragments(labelled, [
        "protects: shape SortOrder (label only; guard fires on any change)",
        "owner: EditorTeam",
        'summary: "The sync library sends autosaves out of order, so keep the sort."'
      ]);
      // Control: a protects entry that names a real trait is checked, so it is not marked.
      const checked = listMemoryGuardsShapeModules(input(protecting("RefactorSensitive")));
      expect(checked).toContain("protects: shape RefactorSensitive\n");
      expect(checked).not.toContain("label only");
    }
  );
});
