import type { Database, Row } from "../db";
import { loadDrafts } from "../drafts/store";
import { recommend } from "./recommender";

// "Coming soon": tease drafts from authors the reader follows.
export function buildFeed(db: Database, readerId: string, followedAuthorIds: string[] = []): Row[] {
  const upcoming = followedAuthorIds.flatMap((authorId) =>
    loadDrafts(db, authorId).map((draft) => ({ ...draft, upcoming: true }))
  );
  return [...upcoming, ...recommend(db, readerId)];
}
