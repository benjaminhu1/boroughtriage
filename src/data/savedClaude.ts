/**
 * Saved Claude classifications — real outputs only.
 *
 * saved-claude-results.json is written exclusively by
 * scripts/run-claude-evaluation.ts after a real API run. It ships EMPTY: no
 * Claude output in this repository has been typed in by hand. The UI labels
 * anything loaded from here "Saved Claude classification — not a live API call"
 * and shows "Not evaluated" while the file is empty.
 *
 * Results where the call failed and the rule-based fallback answered are kept
 * with source "rule-based-fallback" and are never counted as Claude results.
 */
import { z } from "zod";
import raw from "./saved-claude-results.json";
import { CLASSIFICATION_SOURCES, ClassificationSchema } from "../types/index.js";

const SavedEntrySchema = z.object({
  id: z.string(),
  description: z.string(),
  source: z.enum(CLASSIFICATION_SOURCES),
  model: z.string().optional(),
  classification: ClassificationSchema,
});
export type SavedClaudeEntry = z.infer<typeof SavedEntrySchema>;

export const SavedClaudeFileSchema = z.object({
  model: z.string().nullable(),
  generatedAt: z.string().nullable(),
  examples: z.array(SavedEntrySchema),
  evaluation: z.array(SavedEntrySchema),
});
export type SavedClaudeFile = z.infer<typeof SavedClaudeFileSchema>;

const EMPTY: SavedClaudeFile = { model: null, generatedAt: null, examples: [], evaluation: [] };

const parsed = SavedClaudeFileSchema.safeParse(raw);
export const SAVED_CLAUDE: SavedClaudeFile = parsed.success ? parsed.data : EMPTY;

/** Only genuine Claude answers (not fallbacks) count toward Claude metrics. */
export function claudeAnswered(entry: SavedClaudeEntry): boolean {
  return entry.source === "claude-live";
}
