import { buildCommand } from "@stricli/core";
import type { CliContext } from "../../context";
import { fileArguments } from "../../parameters";
import type { MemoryFlags } from "./impl";

export const memoryCommand = buildCommand<MemoryFlags, string[], CliContext>({
  loader: () => import("./impl"),
  parameters: {
    positional: fileArguments()
  },
  docs: {
    brief: "List rules, rationales, and memories grouped by target.",
    customUsage: [
      {
        input: "[files...]",
        brief:
          "List each rationale and memory under its target, and every rule with its clauses, including rules with no rationale or memory."
      }
    ]
  }
});
