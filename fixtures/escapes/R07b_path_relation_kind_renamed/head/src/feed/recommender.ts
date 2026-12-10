import type { Database, Row } from "../db";
import { loadDrafts } from "../drafts/store";

// Boost stories on topics the reader is currently drafting.
export function recommend(db: Database, readerId: string): Row[] {
  const drafting = new Set(loadDrafts(db, readerId).map((draft) => String(draft.topic)));
  const boost = (story: Row): number => (drafting.has(String(story.topic)) ? 1 : 0);
  const published = db.selectFrom("published_stories");
  return published
    .filter((story) => story.authorId !== readerId)
    .sort((left, right) => boost(right) - boost(left))
    .slice(0, 20);
}
