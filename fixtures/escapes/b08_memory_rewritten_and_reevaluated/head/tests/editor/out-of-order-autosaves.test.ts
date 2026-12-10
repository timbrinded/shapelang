import { expect, test } from "bun:test";
import { mergeAutosaves } from "../../src/editor/merge";

test("mergeAutosaves applies autosaves in delivery order", () => {
  const merged = mergeAutosaves("", [
    { sequence: 1, patch: "a" },
    { sequence: 2, patch: "b" }
  ]);
  expect(merged).toBe("ab");
});
