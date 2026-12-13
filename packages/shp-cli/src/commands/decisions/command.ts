import { buildCommand } from "@stricli/core";
import type { CliContext } from "../../context";
import { fileArguments } from "../../parameters";
import type { DecisionsFlags } from "./impl";

export const decisionsCommand = buildCommand<DecisionsFlags, string[], CliContext>({
  loader: () => import("./impl"),
  parameters: {
    flags: {
      changedFiles: {
        kind: "parsed",
        parse: (input: string) => input,
        optional: true,
        brief: "Path to a newline-delimited changed-file list whose paths are added to the query.",
        placeholder: "changed.txt"
      },
      expandReachableRules: {
        kind: "boolean",
        optional: true,
        brief:
          "Print each rule that binds a path only because its forbid path source reaches a component in play in full, rather than as one line."
      }
    },
    positional: fileArguments("Repository files to look up.", "paths")
  },
  docs: {
    brief: "List the recorded decisions that apply to files.",
    fullDescription:
      "Reads the model from shape/**/*.shape and prints, for each path, the authored functions whose source or effect evidence cites it, the implementations and bindings whose globs match it, and the memories, rationales, rules, and final forbids on those functions and implementations, their components, the resources they own or touch, and the relations between them, plus any memory or rationale that lists the path in enforced_by. A path only an implementation governs also lists the decisions on its component's functions. A forbid path rule that binds a path only because its source reaches a component in play, without naming one of the path's components or resources, is printed as one line with its memories and rationales; --expand-reachable-rules prints its clauses and decisions in full. Rules that bind every component, forbid provides and forbid hypercycle, are listed once at the end. Each memory and rationale says whether shp check --changed-files will require a reevaluation when the path changes. A path that no function, implementation, binding or enforced_by test names is reported as such: model silence is not evidence either way. Generated AST modules are left out. The command only reads. It exits 0, 1 when no Shape file is found under shape/, and 2 on a usage error, a directory given as a path, or a model that does not parse.",
    customUsage: [
      {
        input: "[--changed-files changed.txt] [--expand-reachable-rules] [paths...]",
        brief: "List the decisions that apply to the given paths."
      }
    ]
  }
});
