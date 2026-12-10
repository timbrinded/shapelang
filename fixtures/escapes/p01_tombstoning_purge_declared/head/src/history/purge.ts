import type { Database } from "../db";

const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

// Old revisions are hidden by appending a tombstone; history stays recoverable.
export function purgeOldRevisions(db: Database, now: number): number {
  const old = db
    .selectFrom("revisions")
    .filter((row) => typeof row.createdAt === "number" && now - row.createdAt > RETENTION_MS);
  for (const row of old) {
    db.insertInto("revision_tombstones", {
      revisionId: row.id,
      hiddenAt: now,
      reason: "retention"
    });
  }
  return old.length;
}
