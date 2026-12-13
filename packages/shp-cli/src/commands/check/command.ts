import { buildCommand } from "@stricli/core";
import type { CliContext } from "../../context";
import { baseModelFlags, fileArguments } from "../../parameters";
import type { CheckFlags } from "./impl";

export const checkCommand = buildCommand<CheckFlags, string[], CliContext>({
  loader: () => import("./impl"),
  parameters: {
    flags: {
      allowUnknownEffects: {
        kind: "boolean",
        optional: true,
        brief: "Allow effects unknown as a non-fatal warning while validating drafts."
      },
      since: {
        kind: "parsed",
        parse: (input: string) => input,
        optional: true,
        placeholder: "REF",
        brief:
          "Check the complete working tree against the merge base with REF, including untracked files, cited paths, loosening, source effects and source relations."
      },
      changedFiles: {
        kind: "parsed",
        parse: (input: string) => input,
        optional: true,
        brief: "Path to a newline-delimited changed-file list.",
        placeholder: "changed.txt"
      },
      ...baseModelFlags,
      checkLoosening: {
        kind: "boolean",
        optional: true,
        brief:
          "With --base-ref or --base-model, fail when the change removes or narrows a recorded decision, when an edit to a rule, trait, memory, or governed path is what lets the model pass, or when the base model does not parse."
      },
      checkSourceEffects: {
        kind: "boolean",
        optional: true,
        brief:
          "With --changed-files, fail when changed source performs a hard delete, truncate, or table drop that a final forbid on the resource it names rules out."
      },
      checkSourceRelations: {
        kind: "boolean",
        optional: true,
        brief:
          "With --changed-files, check direct calls through named and namespace relative imports and HTTP route registrations in JS/TS against path, cycle and provider rules."
      },
      checkCitedPaths: {
        kind: "boolean",
        optional: true,
        brief:
          "Fail when a source, evidence, observed, or enforced_by path the model cites is not a file in the git repository, or an implementation paths glob or binding when_changed or require_changed glob matches no file."
      },
      asOf: {
        kind: "parsed",
        parse: (input: string) => input,
        optional: true,
        brief:
          "Freshness reference date (ISO YYYY-MM-DD); enforces stale design memory deterministically.",
        placeholder: "YYYY-MM-DD"
      },
      strictFreshness: {
        kind: "boolean",
        optional: true,
        brief: "Shorthand for --as-of today (UTC); fails when review_by is before today."
      }
    },
    aliases: {},
    positional: fileArguments()
  },
  docs: {
    brief: "Run Shape semantic checks.",
    fullDescription:
      "Run from the Git root with --since REF for the full change check. It covers committed, staged, unstaged and non-ignored untracked changes. Use the individual flags for a supplied file list or base model. A change fires guards on source and enforcing tests. Only new attestations and reevaluation summaries count against a base. An unreadable base blocks --check-loosening. Source checks skip tests and never run the code.",
    customUsage: [
      {
        input: "--since REF [--as-of YYYY-MM-DD | --strict-freshness]",
        brief: "Check a change against its Git base."
      },
      {
        input:
          "[--allow-unknown-effects] [--changed-files changed.txt] [--base-ref REF | --base-model DIR] [--check-loosening] [--check-source-effects] [--check-source-relations] [--check-cited-paths] [--as-of YYYY-MM-DD | --strict-freshness] [files...]",
        brief: "Run semantic checks."
      }
    ]
  }
});
