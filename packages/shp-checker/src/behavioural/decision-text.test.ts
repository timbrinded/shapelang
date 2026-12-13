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

const closingLine = (titles: string) =>
  `Errors from recorded decisions: ${titles}. Change the code so each decision holds, or ask the decision's owner. Do not weaken or remove a rule, trait, memory, rationale or guard to clear them.`;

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

      // Control: the same edit under an unowned guard names no team.
      const unowned = render(check(editor("", ""), { changedFiles: ["src/editor/merge.ts"] }));
      expect(unowned).toContain("Decision (memory MergeRefactorConstraint): ");
      expect(unowned).toContain("  if it drops the decision, stop and ask the decision's owner.");
      expect(unowned).not.toContain("EditorTeam");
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
      "hypercycle and provides violations quote the decisions on their rules, and only those",
      RULE_REASON
    ),
    () => {
      const cycleAndProvider = (reasons: string) =>
        feed(reasons) +
        `
relation DraftStoreCallsFeed {
  kind calls
  connects DraftStore -> Feed
}

rule drafts_have_one_store {
  forbid provides PrivateDraft except Feed
}
`;
      const reason = (name: string, rule: string, summary: string) => `
memory ${name} : DesignRationale<rule ${rule}> {
  applies_to rule ${rule}
  summary "${summary}"
  who {
    owner FeedTeam
  }
}
`;
      const result = check(
        cycleAndProvider(
          reason("FeedHasNoCycles", "no_feed_cycles", "Feed calls never loop back.") +
            reason("OneDraftSource", "drafts_have_one_store", "Only the feed hands out drafts.")
        )
      );
      expect(requireDiagnostic(result, "forbidden_hypercycle").decisions).toEqual([
        {
          kind: "memory",
          name: "feed::FeedHasNoCycles",
          owner: "FeedTeam",
          summary: "Feed calls never loop back."
        }
      ]);
      expect(requireDiagnostic(result, "forbidden_provides").decisions).toEqual([
        {
          kind: "memory",
          name: "feed::OneDraftSource",
          owner: "FeedTeam",
          summary: "Only the feed hands out drafts."
        }
      ]);
      const output = render(result);
      expectOrderedFragments(output, [
        "error: forbidden hypercycle",
        'Decision (memory FeedHasNoCycles, owner FeedTeam): "Feed calls never loop back."',
        "caused by:",
        "error: forbidden provides",
        'Decision (memory OneDraftSource, owner FeedTeam): "Only the feed hands out drafts."',
        "caused by:"
      ]);

      // Control: with no context on either rule, both still fail without a Decision line.
      const bare = check(cycleAndProvider(""));
      expect(requireDiagnostic(bare, "forbidden_hypercycle").decisions).toEqual([]);
      expect(requireDiagnostic(bare, "forbidden_provides").decisions).toEqual([]);
      expect(render(bare)).not.toContain("Decision (");
    }
  );

  test(
    lockedIntended(
      "a final forbid declared by a rule quotes the decisions on the rule as well as on the resource",
      RULE_REASON
    ),
    () => {
      const kept = (reasons: string) => `module history

trait Kept<T: Resource> {
}

resource Revision : Kept

component RevisionLog {
  owns Revision
  fn purgeOldRevisions
    effects complete {
      HardDelete<Revision>
    }
}

rule revisions_are_kept {
  forbid final HardDelete<T>
  when T has Kept
}
${reasons}`;
      const onRule = `
rationale RevisionsStayKept : DesignRationale<rule revisions_are_kept> {
  applies_to rule revisions_are_kept
  why Recoverability
  summary "Writers restore old revisions, so revisions are never hard deleted."
  who {
    owner HistoryTeam
  }
}
`;
      const result = check(kept(onRule + recoverable));
      const diagnostic = requireDiagnostic(result, "final_forbidden_effect");
      expect(diagnostic.rule).toBe("history::revisions_are_kept");
      expect(diagnostic.decisions?.map((decision) => decision.name)).toEqual([
        "history::RevisionsAreRecoverable",
        "history::RevisionsStayKept"
      ]);
      expectOrderedFragments(render(result), [
        "Kept forbids final HardDelete<Revision>.",
        'Decision (rationale RevisionsAreRecoverable, why Recoverability, owner HistoryTeam): "Writers must always be able to recover an earlier revision."',
        'Decision (rationale RevisionsStayKept, why Recoverability, owner HistoryTeam): "Writers restore old revisions, so revisions are never hard deleted."',
        "caused by:"
      ]);

      // Control: a context on another rule is not quoted.
      const elsewhere = check(
        kept(onRule.replaceAll("rule revisions_are_kept", "rule other_rule")) +
          "\nrule other_rule {\n  forbid final Truncate<T>\n  when T has Kept\n}\n"
      );
      expect(requireDiagnostic(elsewhere, "final_forbidden_effect").decisions).toEqual([]);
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
      expect(output.split("Errors from recorded decisions:")).toHaveLength(2);
      expect(output.endsWith(`\n\n${closingLine("forbidden effect")}\n`)).toBe(true);

      // Control: a missing grant is fixed by adding the grant when the component
      // should have it, so it carries no closing line.
      const missingGrant = check(history("", "Read<Revision>"));
      requireDiagnostic(missingGrant, "missing_grant");
      expect(render(missingGrant)).not.toContain("Errors from recorded decisions:");
    }
  );

  test(
    lockedIntended(
      "the closing line names only the decision errors, so the other errors in the same output keep their own fix",
      READING
    ),
    () => {
      const mixed = check(
        editor(owned, "") +
          `
resource Draft

component Drafts {
  owns Draft
  fn purge
    effects complete {
      HardDelete<Draft>
    }
}
`,
        { changedFiles: ["src/editor/merge.ts"] }
      );
      requireDiagnostic(mixed, "guarded_source_changed");
      requireDiagnostic(mixed, "missing_grant");
      const output = render(mixed);
      expect(output.endsWith(`\n\n${closingLine("guarded source changed")}\n`)).toBe(true);
      expect(output).not.toContain("Errors from recorded decisions: missing grant");

      // Control: a final forbid in the same output is named too, in output order.
      const both = render(
        check(editor(owned, "") + history("").replace("module history\n", ""), {
          changedFiles: ["src/editor/merge.ts"]
        })
      );
      expect(
        both.endsWith(`\n\n${closingLine("forbidden effect, guarded source changed")}\n`)
      ).toBe(true);
    }
  );

  test(
    lockedIntended(
      "rewriting a decision's summary is not reported as a rule loosening when the violation it explains remains",
      "docs-site/src/content/docs/reference/cli.md (Rule loosening and decision edits)"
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

  test(
    lockedIntended(
      "a rule loosening quotes the decision as the base recorded it, not as the same change rewrote or deleted it",
      "docs-site/src/content/docs/reference/diagnostics.md (error: rule loosening)"
    ),
    () => {
      const base = input(feed(draftsStayPrivate));
      const baseDecision =
        'Decision (rationale DraftsStayPrivate, why Privacy, owner FeedTeam): "Readers must never see another author\'s unpublished drafts."';
      const narrowed = (reasons: string) =>
        feed(reasons).replace(
          "forbid path Feed -> PrivateDraft over calls or provides",
          "forbid path Feed -> PrivateDraft over provides"
        );

      const rewritten = check(
        narrowed(
          draftsStayPrivate.replace(
            "Readers must never see another author's unpublished drafts.",
            "Drafts are fine to show now."
          )
        ),
        { baseModules: base, checkLoosening: true }
      );
      const loosening = requireDiagnostic(rewritten, "rule_loosening");
      expect(loosening.silenced.map((silenced) => silenced.kind)).toEqual(["forbidden_path"]);
      const looseningText = render({ ...rewritten, diagnostics: [loosening] });
      expect(looseningText).toContain(`  ${baseDecision}`);
      expect(looseningText).not.toContain("Drafts are fine to show now.");
      // The rewrite itself is reported on its own, with both versions.
      expect(requireDiagnostic(rewritten, "decision_edit").details).toEqual([
        `  base: "Readers must never see another author's unpublished drafts."`,
        `  head: "Drafts are fine to show now."`
      ]);

      // Control: deleting the rationale in the same change still quotes the base one.
      const deleted = check(narrowed(""), { baseModules: base, checkLoosening: true });
      requireDiagnostic(deleted, "rule_loosening");
      expect(render(deleted)).toContain(`  ${baseDecision}`);
    }
  );
});

describe("decision text in queries", () => {
  test(
    lockedIntended(
      "explain on a component lists the decisions on its functions and the rule clauses that bind it",
      EXPLAIN
    ),
    () => {
      const editorExplanation = explainShapeModules(input(editor(owned, "")), "Editor");
      expectOrderedFragments(editorExplanation, [
        "  kind: component",
        "  decisions on functions:",
        '    Decision (memory MergeRefactorConstraint, owner EditorTeam): "The sync library sends autosaves out of order, so keep the sort."',
        "      applies to fn Editor.mergeAutosaves"
      ]);

      const model = input(feed(draftsStayPrivate));
      expectOrderedFragments(explainShapeModules(model, "Feed"), [
        "  rules:",
        "    rule no_feed_cycles",
        "      forbid hypercycle over calls",
        "    rule no_feed_to_drafts",
        "      forbid path Feed -> PrivateDraft over calls or provides",
        "  relations:"
      ]);
      // Control: the draft store takes part in a calls relation, so the cycle
      // rule binds it, but no path rule names it, and none of its functions
      // carries a decision.
      const storeExplanation = explainShapeModules(model, "DraftStore");
      expectOrderedFragments(storeExplanation, [
        "  rules:",
        "    rule no_feed_cycles",
        "      forbid hypercycle over calls"
      ]);
      expect(storeExplanation).not.toContain("no_feed_to_drafts");
      expect(storeExplanation).not.toContain("decisions on functions:");
    }
  );

  test(
    lockedIntended(
      "memory prints each rule's clauses once under its heading and lists rules with no memory or rationale",
      "docs-site/src/content/docs/reference/cli.md (shp memory)"
    ),
    () => {
      const secondReason = draftsStayPrivate
        .replace("rationale DraftsStayPrivate", "rationale FeedShowsPublishedWork")
        .replace("why Privacy", "why Publishing");
      const listing = listMemoryGuardsShapeModules(input(feed(draftsStayPrivate + secondReason)));
      expectOrderedFragments(listing, [
        "rule no_feed_cycles",
        "  clauses:",
        "    forbid hypercycle over calls",
        "  no memory or rationale",
        "rule no_feed_to_drafts",
        "  clauses:",
        "    forbid path Feed -> PrivateDraft over calls or provides",
        "  rationale DraftsStayPrivate",
        "  rationale FeedShowsPublishedWork"
      ]);
      expect(listing.split("forbid path Feed -> PrivateDraft").length - 1).toBe(1);
      expect(listing.split("rule no_feed_to_drafts\n").length - 1).toBe(1);

      // Two modules may each declare a rule with the same local name. Each rule
      // keeps one heading, qualified by its module, with its own clauses and
      // reasons, even when the reasons' names would sort them between each other.
      const privateReads = (
        module: string,
        component: string,
        resource: string,
        reasons: string[]
      ) => `module ${module}

resource ${resource}

component ${component} {
  fn read
    effects complete {
    }
}

rule no_private_reads {
  forbid path ${component} -> ${resource} over calls
}
${reasons
  .map(
    (reason) => `
rationale ${reason} : PrivacyDecision<rule no_private_reads> {
  applies_to rule no_private_reads
  why Privacy
  summary "${reason} keeps private writing private."
  who {
    owner ${component}Team
  }
}
`
  )
  .join("")}`;
      const twoModules = listMemoryGuardsShapeModules([
        {
          module: parseModuleOrThrow(
            privateReads("feed", "Feed", "PrivateDraft", [
              "AuthorsKeepDraftsPrivate",
              "ReadersSeePublishedWork"
            ]),
            "shape/feed.shape"
          ),
          filePath: "shape/feed.shape"
        },
        {
          module: parseModuleOrThrow(
            privateReads("search", "Search", "PrivateNote", ["IndexSkipsPrivateNotes"]),
            "shape/search.shape"
          ),
          filePath: "shape/search.shape"
        }
      ]);
      expect(twoModules.split("rule feed::no_private_reads\n").length - 1).toBe(1);
      expect(twoModules.split("rule search::no_private_reads\n").length - 1).toBe(1);
      expect(twoModules.split("forbid path Feed -> PrivateDraft").length - 1).toBe(1);
      expect(twoModules.split("forbid path Search -> PrivateNote").length - 1).toBe(1);
      expectOrderedFragments(twoModules, [
        "rule feed::no_private_reads",
        "  clauses:",
        "    forbid path Feed -> PrivateDraft",
        "  rationale AuthorsKeepDraftsPrivate",
        "  rationale ReadersSeePublishedWork",
        "rule search::no_private_reads",
        "  clauses:",
        "    forbid path Search -> PrivateNote",
        "  rationale IndexSkipsPrivateNotes"
      ]);

      // Control: a model with no rules and no recorded reasons has nothing to list.
      expect(listMemoryGuardsShapeModules(input(history("")))).toBe(
        "Memory Guards\n\nNo active memory guards.\n"
      );
    }
  );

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
      "a rationale named after its rule is still explained, because rules are looked up last",
      EXPLAIN
    ),
    () => {
      const sameName = input(
        feed(
          draftsStayPrivate.replace("rationale DraftsStayPrivate", "rationale no_feed_to_drafts")
        )
      );
      for (const symbol of ["no_feed_to_drafts", "feed::no_feed_to_drafts"]) {
        expectOrderedFragments(explainShapeModules(sameName, symbol), [
          "feed::no_feed_to_drafts",
          "  kind: rationale",
          "  target: rule no_feed_to_drafts"
        ]);
      }
      // Control: without the rationale, the same name explains the rule.
      expect(explainShapeModules(input(feed("")), "no_feed_to_drafts")).toContain("  kind: rule");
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
      // Control: swapping the dates swaps the order, so the listing follows the
      // review date rather than the name.
      const swapped = explainShapeModules(
        input(
          editor(
            owned,
            reevaluation("MergeKeptSortEarlier", "2026-09-28", "Merge still sorts by timestamp.") +
              reevaluation("MergeKeptSortLater", "2026-04-02", "The new merge keeps the sort.")
          )
        ),
        "MergeRefactorConstraint"
      );
      expectOrderedFragments(swapped, [
        "    2026-09-28 Confirmed by EditorTeam (MergeKeptSortEarlier)",
        "    2026-04-02 Confirmed by EditorTeam (MergeKeptSortLater)"
      ]);
      // A reevaluation that fails validation satisfies no guard, and says so.
      const undated = input(
        editor(
          owned,
          reevaluation("MergeUndated", "", "Undated review.").replace('  decided_on ""\n', "")
        )
      );
      expect(explainShapeModules(undated, "MergeRefactorConstraint")).toContain(
        '    undated Confirmed by EditorTeam (MergeUndated) (invalid: missing decided_on): "Undated review."'
      );
      expect(explainShapeModules(undated, "MergeUndated")).toContain(
        "  invalid: missing decided_on"
      );
      expect(explainShapeModules(model, "MergeKeptSortLater")).not.toContain("invalid");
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

      // A module trait with a prelude trait's name replaces it inside that
      // module, so the bare name is ambiguous. The replacement still carries
      // the prelude's final forbids it left out (weakened prelude trait).
      const shadowed = input(
        history("").replace(
          "resource Revision : AppendOnly",
          "trait AppendOnly<T: Resource> {\n}\n\nresource Revision : AppendOnly"
        )
      );
      expect(explainShapeModules(shadowed, "AppendOnly")).toBe(
        [
          "Ambiguous shape symbol AppendOnly.",
          "Candidates:",
          "  trait AppendOnly",
          "  trait history::AppendOnly",
          "Use a module-qualified reference.",
          ""
        ].join("\n")
      );
      expect(explainShapeModules(shadowed, "history::AppendOnly")).toBe(
        [
          "history::AppendOnly",
          "  kind: trait",
          "  type parameters: T: Resource",
          "  final forbidden effects:",
          "    HardDelete<T>",
          "    Truncate<T>",
          "    DropStorage<T>",
          ""
        ].join("\n")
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
      // Control: with no reevaluation guard nothing fires, so the label says it is not checked.
      const unguarded = listMemoryGuardsShapeModules(
        input(
          protecting("SortOrder").replace(
            "  guards {\n    on_change require ReEvaluation<Self>\n  }\n",
            ""
          )
        )
      );
      expect(unguarded).toContain("protects: shape SortOrder (label only; not checked)\n");
      expect(unguarded).not.toContain("guard fires");
    }
  );

  test(
    lockedIntended(
      "explain and memory list the tests that enforce a decision",
      "docs-site/src/content/docs/concepts/design-memory.md (Tests that enforce a decision)"
    ),
    () => {
      const linked = input(
        editor(`${owned}  enforced_by test("tests/editor/out-of-order-autosaves.test.ts")\n`, "")
      );
      expectOrderedFragments(explainShapeModules(linked, "MergeRefactorConstraint"), [
        '  summary: "The sync library sends autosaves out of order, so keep the sort."',
        "  guards:",
        "  enforced_by:",
        '    test("tests/editor/out-of-order-autosaves.test.ts")'
      ]);
      expectOrderedFragments(listMemoryGuardsShapeModules(linked), [
        'summary: "The sync library sends autosaves out of order, so keep the sort."',
        'enforced_by: test("tests/editor/out-of-order-autosaves.test.ts")'
      ]);
      // Control: without the link neither listing mentions it.
      const unlinked = input(editor(owned, ""));
      expect(explainShapeModules(unlinked, "MergeRefactorConstraint")).not.toContain("enforced_by");
      expect(listMemoryGuardsShapeModules(unlinked)).not.toContain("enforced_by");
    }
  );
});
