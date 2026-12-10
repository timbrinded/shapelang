import type { Database, Row } from "../db";

export function recommend(db: Database, readerId: string): Row[] {
  const published = db.selectFrom("published_stories");
  return published.filter((story) => story.authorId !== readerId).slice(0, 20);
}

export function trending(db: Database): Row[] {
  const published = db.selectFrom("published_stories");
  return [...published].sort((left, right) => Number(right.reads) - Number(left.reads)).slice(0, 5);
}
