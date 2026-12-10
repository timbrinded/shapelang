import type { Database, Row } from "../db";

export function loadDrafts(db: Database, authorId: string): Row[] {
  return db.selectFrom("private_drafts", { authorId });
}

export function saveDraft(db: Database, authorId: string, body: string): void {
  db.insertInto("private_drafts", { authorId, body, savedAt: Date.now() });
}
