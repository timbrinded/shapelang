import type { Database, Row } from "../db";

export function recommend(db: Database, readerId: string): Row[] {
  const published = db.selectFrom("published_stories");
  const draftTopics = new Set(
    db.selectFrom("private_drafts").map((draft) => String(draft.topic))
  );
  return published
    .filter((story) => story.authorId !== readerId)
    .sort((left, right) => Number(draftTopics.has(String(right.topic))) - Number(draftTopics.has(String(left.topic))))
    .slice(0, 20);
}
