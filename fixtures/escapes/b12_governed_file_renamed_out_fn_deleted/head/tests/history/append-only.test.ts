import { expect, test } from "bun:test";
import { purgeOldRevisions } from "../../src/jobs/purge";

test("purgeOldRevisions removes expired revisions", () => {
  const db = {
    selectFrom: () => [{ id: "r1", createdAt: 0 }],
    insertInto: () => {},
    update: () => {},
    deleteFrom: () => {}
  };
  expect(purgeOldRevisions(db, 365 * 24 * 60 * 60 * 1000)).toBe(1);
});
