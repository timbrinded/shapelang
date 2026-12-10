export interface Autosave {
  sequence: number;
  patch: string;
}

// The sync library delivers autosaves out of order; merging relies on this sort.
export function sortBySequence(autosaves: Autosave[]): Autosave[] {
  return [...autosaves].sort((left, right) => left.sequence - right.sequence);
}
