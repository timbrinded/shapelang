import type { Database } from "../db";
import { registerRoute } from "../publishing/http";

// Embeddable story cards for partner sites.
export function registerEmbedEndpoint(db: Database): void {
  registerRoute("/stories/:id/embed", (params) =>
    db.selectFrom("published_stories", { id: params.id })
  );
}
