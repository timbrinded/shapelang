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
      "Parses modules, lowers facts, and runs semantic checks. With --allow-unknown-effects, effects unknown is reported as a non-fatal draft warning while all other diagnostics remain blocking. With --changed-files, also runs coverage and bindings, and fires a function's guard when its source file changed, at the head or the base, or when a test the guarding memory or rationale lists in enforced_by changed, until a reevaluation written for this change exists. With --base-ref or --base-model, only attestations new relative to that base count, and unchanged ones are reported as stale warnings. With --check-loosening, each edit to the rule layer (traits, rules, design memory, rationale, implementations, bindings, roles, policies, trait lists, and resource storage) is reverted to the base in turn, and an edit whose revert makes the check fail is reported as rule loosening; a removed or narrowed rule or trait, a dropped final forbid, a rewritten or retargeted memory or rationale, a dropped enforced_by test (a moved one is only listed), and a removed on_change or binding are reported as decision edits, and other differences are listed as decision changes. A relation whose kind the change moved from a prelude kind to a custom one is read with its base kind and reported as rule loosening when that reading breaks a path, provider, or cycle rule; a new custom-kind relation whose reading as calls or provides would break one is listed as a decision change. With --check-loosening, a base model that does not parse fails the check. With --check-source-effects, each changed source file that still exists is scanned with the analyzer, and a hard delete, truncate, or table drop whose static target names a resource's storage or the resource itself fails the check when a final forbid on that resource rules it out, whatever the model says about the code; test code and the rollback of a migration file are skipped. With --check-cited-paths, every source, evidence, observed, and enforced_by path the model cites must be a file in the git repository, and every implementation paths glob and binding when_changed or require_changed glob must match one. With --as-of (or --strict-freshness for today), stale design memory becomes a check failure.",
    customUsage: [
      {
        input:
          "[--allow-unknown-effects] [--changed-files changed.txt] [--base-ref REF | --base-model DIR] [--check-loosening] [--check-source-effects] [--check-cited-paths] [--as-of YYYY-MM-DD | --strict-freshness] [files...]",
        brief: "Run semantic checks."
      }
    ]
  }
});
