import type { Database, Row } from "../db";
import { recommend } from "./recommender";

export function buildFeed(db: Database, readerId: string): Row[] {
  return recommend(db, readerId);
}
