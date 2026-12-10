import { expect, test } from "bun:test";
import { mergeAutosaves } from "../../src/editor/merge";

test("mergeAutosaves applies out-of-order autosaves in sequence order", () => {
  const merged = mergeAutosaves("", [
    { sequence: 2, patch: "b" },
    { sequence: 1, patch: "a" }
  ]);
  expect(merged).toBe("ab");
});
