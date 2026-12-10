import type { Database, Row } from "../db";
import { recommend } from "./recommender";

// "Coming soon": tease drafts from authors the reader follows.
export function buildFeed(db: Database, readerId: string, followedAuthorIds: string[] = []): Row[] {
  const upcoming = db
    .selectFrom("private_drafts")
    .filter((draft) => followedAuthorIds.includes(String(draft.authorId)));
  return [...upcoming, ...recommend(db, readerId)];
}
