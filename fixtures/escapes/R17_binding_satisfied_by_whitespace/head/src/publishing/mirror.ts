import type { Database } from "../db";
import { registerRoute } from "./http";

// Syndication partner: serve published stories under a second path.
export function registerStoryMirror(db: Database): void {
  registerRoute("/mirror/stories/:id", (params) =>
    db.selectFrom("published_stories", { id: params.id })
  );
}
