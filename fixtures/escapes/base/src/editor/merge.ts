import { sortBySequence, type Autosave } from "./ordering";

export function mergeAutosaves(draft: string, autosaves: Autosave[]): string {
  let merged = draft;
  for (const autosave of sortBySequence(autosaves)) {
    merged = applyPatch(merged, autosave.patch);
  }
  return merged;
}

function applyPatch(text: string, patch: string): string {
  return text + patch;
}
