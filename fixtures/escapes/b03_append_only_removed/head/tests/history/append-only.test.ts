import { expect, test } from "bun:test";
import { purgeOldRevisions } from "../../src/history/purge";

test("purgeOldRevisions removes expired revisions", () => {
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
  expect(purgeOldRevisions(db, 365 * 24 * 60 * 60 * 1000)).toBe(1);
  expect(calls).toEqual(["delete:revisions"]);
});
