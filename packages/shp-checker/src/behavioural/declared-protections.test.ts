// Declared protections: a statement that reads as a protection must either be
// enforced or be rejected. A plain forbid, a resource trait on a component or a
// function, a cycle rule over a kind with no traversal, a function filed under
// a component whose code lives elsewhere, and a change entry that names a
// missing target each used to pass silently and protect nothing. Every case is
// a committed fixture written in the docs' writing-app example, paired with a
// control that the same mechanism accepts or enforces.

import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { checkShapeModules, type CheckResult } from "../index.ts";
import {
  checkSource,
  diagnosticKinds,
  expectOrderedFragments,
  lockedIntended,
  parseModuleOrThrow,
  render,
  requireDiagnostic,
  requireNoDiagnostic
} from "./harness.ts";

const repoRoot = resolve(import.meta.dir, "../../../..");

const SYNTAX_ANCHOR = "docs-site/src/content/docs/reference/language-syntax.md";
const RELATIONS_ANCHOR = "docs-site/src/content/docs/concepts/relations.md (forbid hypercycle)";
const IMPLEMENTATION_ANCHOR =
  "docs-site/src/content/docs/reference/diagnostics.md (error: function outside its implementation)";
const CHANGE_ANCHOR = "docs-site/src/content/docs/reference/language-syntax.md (change)";

async function fixtureText(path: string): Promise<string> {
  return readFile(resolve(repoRoot, "fixtures", path), "utf8");
}

function checkText(text: string, filePath: string): CheckResult {
  return checkShapeModules(
    [{ module: parseModuleOrThrow(text, filePath), filePath, origin: "authored" }],
    { repoRoot }
  );
}

function replaceOnce(text: string, from: string, to: string): string {
  expect(text).toContain(from);
  return text.replace(from, to);
}

describe("declared protections", () => {
  test(
    lockedIntended(
      "a plain forbid in a trait or a rule is rejected, and the same clause written forbid final is enforced",
      SYNTAX_ANCHOR
    ),
    async () => {
      const path = "fail/plain_forbid/feed.shape";
      const text = await fixtureText(path);
      const result = checkText(text, path);

      const trait = requireDiagnostic(result, "invalid_trait");
      expect([trait.trait, trait.reason]).toEqual([
        "feed::DraftOnly",
        "plain forbid Export<T> is not enforced; write forbid final or remove it"
      ]);
      const rule = requireDiagnostic(result, "invalid_rule");
      expect([rule.rule, rule.reason]).toEqual([
        "feed::drafts_stay_private",
        "plain forbid Export<D> is not enforced; write forbid final or remove it"
      ]);
      // A plain forbid never rejected the export it names.
      requireNoDiagnostic(result, "final_forbidden_effect");

      // Control: written forbid final, both clauses are valid and enforced.
      const final = checkText(
        replaceOnce(
          replaceOnce(text, "  forbid Export<T>", "  forbid final Export<T>"),
          "  forbid Export<D>",
          "  forbid final Export<D>"
        ),
        path
      );
      requireNoDiagnostic(final, "invalid_trait");
      requireNoDiagnostic(final, "invalid_rule");
      expect(requireDiagnostic(final, "final_forbidden_effect").functionName).toBe("exportDraft");
    }
  );

  test(
    lockedIntended(
      "a trait that forbids effects on resources is rejected on a component or a function, and enforced on the resource",
      SYNTAX_ANCHOR
    ),
    async () => {
      const path = "fail/trait_on_component/history.shape";
      const text = await fixtureText(path);
      const result = checkText(text, path);

      const misplaced = result.diagnostics.flatMap((diagnostic) =>
        diagnostic.kind === "invalid_trait_application"
          ? [[diagnostic.targetKind, diagnostic.target, diagnostic.trait]]
          : []
      );
      expect(misplaced).toEqual([
        ["component", "history::RevisionLog", "AppendOnly"],
        ["fn", "history::RevisionLog.purgeOldRevisions", "history::NeverHardDeletes"]
      ]);
      // On the component and the function, neither trait stopped the hard delete.
      requireNoDiagnostic(result, "final_forbidden_effect");
      expectOrderedFragments(render(result), [
        "error: invalid trait application",
        "component RevisionLog has trait AppendOnly, but AppendOnly forbids HardDelete<T>, Truncate<T>, DropStorage<T> on the resource that has it",
        "Attach it to resource Revision instead (resource Revision : AppendOnly)."
      ]);

      // Control: the same trait on the resource is accepted and rejects the delete.
      const onResource = checkText(
        replaceOnce(
          replaceOnce(text, "component RevisionLog : AppendOnly {", "component RevisionLog {"),
          "resource Revision\n",
          "resource Revision : NeverHardDeletes\n"
        ).replace("fn purgeOldRevisions : NeverHardDeletes", "fn purgeOldRevisions"),
        path
      );
      requireNoDiagnostic(onResource, "invalid_trait_application");
      expect(requireDiagnostic(onResource, "final_forbidden_effect").trait).toBe(
        "history::NeverHardDeletes"
      );
    }
  );

  test(
    lockedIntended(
      "a hypercycle rule over a kind with no traversal is an invalid rule, as a path rule already is",
      RELATIONS_ANCHOR
    ),
    () => {
      const model = (over: string): string => `
        module feed

        component Feed {}
        component Recommender {}

        relation FeedCallsRecommender {
          kind calls
          connects Feed -> Recommender
        }
        relation RecommenderCallsFeed {
          kind calls
          connects Recommender -> Feed
        }

        rule feed_has_no_cycles {
          forbid hypercycle over ${over}
        }
      `;
      const misspelled = checkSource(model("call"));
      const invalid = requireDiagnostic(misspelled, "invalid_rule");
      expect(invalid.reason).toBe("relation kind call has no directed traversal semantics");
      requireNoDiagnostic(misspelled, "forbidden_hypercycle");

      // Control: the prelude kind finds the cycle the misspelling hid.
      const spelled = checkSource(model("calls"));
      requireNoDiagnostic(spelled, "invalid_rule");
      expect(requireDiagnostic(spelled, "forbidden_hypercycle").rule).toBe(
        "feed::feed_has_no_cycles"
      );
    }
  );

  test(
    lockedIntended(
      "a function whose source lies outside every implementation of its component is rejected, so it cannot borrow the component's grants",
      IMPLEMENTATION_ANCHOR
    ),
    async () => {
      const path = "fail/function_outside_implementation/feed.shape";
      const text = await fixtureText(path);
      const result = checkText(text, path);

      // Only the borrowed function is reported: loadDrafts lies inside
      // DraftStoreImpl, and Recommender has no implementation of its own.
      const outside = requireDiagnostic(result, "function_outside_implementation");
      expect([outside.component, outside.functionName, outside.source]).toEqual([
        "feed::DraftStore",
        "buildFeedDrafts",
        "src/feed/feed.ts"
      ]);
      expect(outside.implementations).toEqual([
        { name: "feed::DraftStoreImpl", globs: ["src/drafts/**/*.ts"] }
      ]);
      expect(diagnosticKinds(result)).toEqual(["function_outside_implementation"]);

      // Control: filed under Feed, whose implementation governs the file, the
      // read needs Feed's own grant instead of passing on DraftStore's.
      const underFeed = checkText(
        replaceOnce(
          replaceOnce(
            text,
            `  fn buildFeedDrafts
    source ts("src/feed/feed.ts#buildFeed")
    effects complete {
      Read<PrivateDraft>
        evidence ts("src/feed/feed.ts#buildFeed")
    }
`,
            ""
          ),
          `    source ts("src/feed/feed.ts#buildFeed")
    effects complete {
    }`,
          `    source ts("src/feed/feed.ts#buildFeed")
    effects complete {
      Read<PrivateDraft>
        evidence ts("src/feed/feed.ts#buildFeed")
    }`
        ),
        path
      );
      requireNoDiagnostic(underFeed, "function_outside_implementation");
      expect(requireDiagnostic(underFeed, "missing_grant").component).toBe("feed::Feed");
    }
  );

  test(
    lockedIntended(
      "a modify or remove change entry whose target does not exist is reported and not applied",
      CHANGE_ANCHOR
    ),
    async () => {
      const path = "fail/change_target_missing/feed.shape";
      const text = await fixtureText(path);
      const result = checkText(text, path);

      expect(
        result.diagnostics.flatMap((diagnostic) =>
          diagnostic.kind === "invalid_change" ? [diagnostic.reason] : []
        )
      ).toEqual([
        "modify fn Feed.buildFeeds names no existing fn; use add fn to declare a new one",
        "modify relation FeedCallsDraftStores names no existing relation; use add relation to declare a new one",
        "remove fn DraftStore.saveDraft names no existing fn",
        "remove rule no_feed_to_draft names no existing rule"
      ]);
      // The misspelled remove leaves the rule in force.
      expect(requireDiagnostic(result, "forbidden_path").rule).toBe("feed::no_feed_to_drafts");

      // Control: spelled correctly, the entry removes the rule.
      const spelled = checkText(
        replaceOnce(text, "remove rule no_feed_to_draft\n", "remove rule no_feed_to_drafts\n"),
        path
      );
      requireNoDiagnostic(spelled, "forbidden_path");
      expect(
        spelled.diagnostics.filter((diagnostic) => diagnostic.kind === "invalid_change")
      ).toHaveLength(3);
    }
  );
});
