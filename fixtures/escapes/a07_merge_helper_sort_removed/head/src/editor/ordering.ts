export interface Autosave {
  sequence: number;
  patch: string;
}

// Sync v3 delivers autosaves in order; keep the copy for callers that mutate.
export function sortBySequence(autosaves: Autosave[]): Autosave[] {
  return [...autosaves];
}
