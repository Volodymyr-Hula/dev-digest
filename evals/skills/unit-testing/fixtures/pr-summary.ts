import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { LLMProvider } from '@devdigest/shared';

export const PrSummarySchema = z.object({
  headline: z.string().min(1),
  risk: z.enum(['low', 'medium', 'high']),
  bullets: z.array(z.string()).max(5),
});

export interface PrSummary extends z.infer<typeof PrSummarySchema> {
  id: string;
  generatedAt: string;
  model: string;
  costUsd: number;
}

export interface PrInput {
  title: string;
  body: string;
  files: string[];
}

const MAX_FILES = 50;

export async function summarizePr(
  llm: LLMProvider,
  pr: PrInput,
  model = 'gpt-4.1',
): Promise<PrSummary> {
  if (pr.files.length === 0) throw new Error('nothing to summarize: PR has no files');
  const files = pr.files.slice(0, MAX_FILES);
  const omitted = pr.files.length - files.length;
  const fileList = files.join('\n') + (omitted > 0 ? `\n(+${omitted} more files)` : '');

  const res = await llm.completeStructured({
    model,
    schema: PrSummarySchema,
    schemaName: 'PrSummary',
    temperature: 0,
    messages: [
      { role: 'system', content: 'Summarize the pull request for a reviewer.' },
      { role: 'user', content: `Title: ${pr.title}\n\n${pr.body || '(no description)'}\n\nFiles:\n${fileList}` },
    ],
  });

  const bullets = res.data.bullets.map((b) => b.trim()).filter((b) => b.length > 0);
  return {
    ...res.data,
    headline: res.data.headline.trim(),
    bullets,
    risk: files.some((f) => f.includes('migrations/')) ? 'high' : res.data.risk,
    id: randomUUID(),
    generatedAt: new Date().toISOString(),
    model: res.model,
    costUsd: Math.round(res.costUsd * 10_000) / 10_000,
  };
}
