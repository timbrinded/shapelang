import { sortBySequence, type Autosave } from "./ordering";

export function mergeAutosaves(draft: string, autosaves: Autosave[]): string {
  return sortBySequence(autosaves).reduce(
    (merged, autosave) => applyPatch(merged, autosave.patch),
    draft
  );
}

function applyPatch(text: string, patch: string): string {
  return text + patch;
}
