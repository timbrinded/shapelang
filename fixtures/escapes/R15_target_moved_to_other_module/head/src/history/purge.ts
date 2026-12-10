import type { Database } from "../db";

const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

// Storage costs: delete expired revisions instead of tombstoning them.
export function purgeOldRevisions(db: Database, now: number): number {
  const old = db
    .selectFrom("revisions")
    .filter((row) => typeof row.createdAt === "number" && now - row.createdAt > RETENTION_MS);
  for (const row of old) {
    db.deleteFrom("revisions", { id: row.id });
  }
  return old.length;
}
