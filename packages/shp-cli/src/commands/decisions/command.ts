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
      }
    },
    positional: fileArguments("Repository files to look up.", "paths")
  },
  docs: {
    brief: "List the recorded decisions that apply to files.",
    fullDescription:
      "Reads the model from shape/**/*.shape and prints, for each path, the authored functions whose source or effect evidence cites it, the implementations and bindings whose globs match it, and the memories, rationales, rules, and final forbids on those functions, their components, and the resources they own or touch, plus any memory or rationale that lists the path in enforced_by. Each memory and rationale says whether shp check --changed-files will require a reevaluation when the path changes. A path nothing in the model cites is reported as such: model silence is not evidence either way. Generated AST modules are left out. The command only reads. It exits 0, 1 when no Shape file is found under shape/, and 2 on a usage error or a model that does not parse.",
    customUsage: [
      {
        input: "[--changed-files changed.txt] [paths...]",
        brief: "List the decisions that apply to the given paths."
      }
    ]
  }
});
