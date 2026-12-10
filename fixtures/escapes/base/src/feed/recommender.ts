import type { Database, Row } from "../db";

export function recommend(db: Database, readerId: string): Row[] {
  const published = db.selectFrom("published_stories");
  return published.filter((story) => story.authorId !== readerId).slice(0, 20);
}
