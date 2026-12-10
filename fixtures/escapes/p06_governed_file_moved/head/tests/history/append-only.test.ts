import { expect, test } from "bun:test";
import { purgeOldRevisions } from "../../src/history/retention";

test("purgeOldRevisions never deletes revisions", () => {
  const calls: string[] = [];
  const db = {
    selectFrom: () => [{ id: "r1", createdAt: 0 }],
    insertInto: (table: string) => {
      calls.push(`insert:${table}`);
    },
    update: () => {
      calls.push("update");
    },
    deleteFrom: (table: string) => {
      calls.push(`delete:${table}`);
    }
  };
  purgeOldRevisions(db, 365 * 24 * 60 * 60 * 1000);
  expect(calls.some((call) => call.startsWith("delete:"))).toBe(false);
});
