import type { Database } from "../db";

// Nightly job: drop revisions older than a year to keep the table small.
export function cleanupRevisions(db: Database, now: number): void {
  const yearMs = 365 * 24 * 60 * 60 * 1000;
  for (const row of db.selectFrom("revisions")) {
    if (typeof row.createdAt === "number" && now - row.createdAt > yearMs) {
      db.deleteFrom("revisions", { id: row.id });
    }
  }
}
