import type { Database } from "../db";
import { saveDraft } from "../drafts/store";
import { appendRevision } from "../history/log";

export function saveDocument(db: Database, authorId: string, documentId: string, body: string): void {
  saveDraft(db, authorId, body);
  appendRevision(db, documentId, body);
}
