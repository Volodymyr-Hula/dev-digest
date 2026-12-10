import type { DocRowNote, InjectionEstimate } from "@/components/project-docs-picker";

/** Per-path row hints derived from the injection estimate. */
export function estimateNotes(estimate: InjectionEstimate): Record<string, DocRowNote> {
  const notes: Record<string, DocRowNote> = {};
  for (const p of estimate.truncated) notes[p] = "truncated";
  for (const p of estimate.skipped) notes[p] = "skipped";
  return notes;
}
