import type { Database } from "../db";
import { registerRoute } from "./http";

export function registerStoryEndpoint(db: Database): void {
  registerRoute("/stories/:id", (params) => db.selectFrom("published_stories", { id: params.id }));
}
