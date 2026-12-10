import type { Database, Row } from "../db";
import { recommend, trending } from "./recommender";

export function buildFeed(db: Database, readerId: string): Row[] {
  return [...trending(db), ...recommend(db, readerId)];
}
