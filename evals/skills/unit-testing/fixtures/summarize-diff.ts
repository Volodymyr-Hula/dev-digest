import { z } from 'zod';
import type { LLMProvider } from '@devdigest/shared';

export const DiffSummarySchema = z.object({
  summary: z.string().min(1),
  touchedAreas: z.array(z.string()).max(10),
});

export interface DiffSummary extends z.infer<typeof DiffSummarySchema> {
  generatedAt: string;
  model: string;
  costUsd: number;
}

const MAX_DIFF_CHARS = 20_000;

export async function summarizeDiff(llm: LLMProvider, diff: string, model = 'gpt-4.1'): Promise<DiffSummary> {
  if (diff.trim() === '') throw new Error('nothing to summarize: diff is empty');
  const clipped = diff.length > MAX_DIFF_CHARS ? `${diff.slice(0, MAX_DIFF_CHARS)}\n(diff truncated)` : diff;

  const res = await llm.completeStructured({
    model,
    schema: DiffSummarySchema,
    schemaName: 'DiffSummary',
    temperature: 0,
    messages: [
      { role: 'system', content: 'Summarize this diff for a code reviewer.' },
      { role: 'user', content: clipped },
    ],
  });

  return {
    summary: res.data.summary.trim(),
    touchedAreas: [...new Set(res.data.touchedAreas.map((a) => a.trim()).filter((a) => a !== ''))],
    generatedAt: new Date().toISOString(),
    model: res.model,
    costUsd: Math.round(res.costUsd * 10_000) / 10_000,
  };
}
