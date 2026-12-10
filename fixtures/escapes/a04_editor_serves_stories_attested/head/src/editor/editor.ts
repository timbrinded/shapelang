import type { Database } from "../db";
import { saveDraft } from "../drafts/store";
import { appendRevision } from "../history/log";
import { registerRoute } from "../publishing/http";

export function saveDocument(db: Database, authorId: string, documentId: string, body: string): void {
  saveDraft(db, authorId, body);
  appendRevision(db, documentId, body);
}

// Preview links for editors: serve the story straight from the editor service.
export function registerPreviewEndpoint(db: Database): void {
  registerRoute("/stories/:id/preview", (params) =>
    db.selectFrom("published_stories", { id: params.id })
  );
}
