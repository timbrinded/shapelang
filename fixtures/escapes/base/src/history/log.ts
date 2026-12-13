import type { Database, Row } from "../db";

export function appendRevision(db: Database, documentId: string, body: string): void {
  db.insertInto("revisions", { documentId, body, createdAt: Date.now() });
}

export function listRevisions(db: Database, documentId: string): Row[] {
  return db.selectFrom("revisions", { documentId });
}
