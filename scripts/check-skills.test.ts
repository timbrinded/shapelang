import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { inlineShapeCommands, validateShapeCommands, validateSkillPackage } from "./check-skills";

const repositoryRoot = resolve(import.meta.dir, "..");

// validateSkillPackage spawns `node --check` and `bun shp <route> --help` for every
// documented command, so it outlasts bun's 5s default on slow CI runners; at the
// timeout bun kills the in-flight child and the check reports a spurious failure.
test("shipped skill package satisfies routing, resource, fixture, metadata, and CLI contracts", () => {
  expect(validateSkillPackage(repositoryRoot)).toEqual([]);
}, 60_000);

test("a prompt's inline bun shp command is checked against the current CLI help", () => {
  const prompt = [
    "When a base is known, also run",
    "  `bun shp check --changed-files changed.txt --base-ref <base>",
    "  --check-loosening`; use `bun shp explain SYMBOL` for context.",
    "Use `git show` for base contents."
  ].join("\n");
  const commands = inlineShapeCommands(prompt);
  expect(commands).toEqual([
    "bun shp check --changed-files changed.txt --base-ref <base> --check-loosening",
    "bun shp explain SYMBOL"
  ]);

  const accepted: string[] = [];
  validateShapeCommands(repositoryRoot, "prompt.md", commands, accepted);
  expect(accepted).toEqual([]);

  const rejected: string[] = [];
  validateShapeCommands(
    repositoryRoot,
    "prompt.md",
    ["bun shp check --changed-files changed.txt --loosen-everything"],
    rejected
  );
  expect(rejected).toEqual([
    "prompt.md: current CLI help for `check` does not contain --loosen-everything"
  ]);
}, 30_000);
