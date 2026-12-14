export type RunStatus = 'queued' | 'running' | 'done' | 'failed';

export interface RunInfo {
  id: string;
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
}

const STALE_AFTER_MS = 15 * 60_000;

function formatMinutes(ms: number): string {
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'less than a minute';
  if (mins === 1) return '1 minute';
  return `${mins} minutes`;
}

export function describeRun(run: RunInfo): { label: string; stale: boolean } {
  const start = Date.parse(run.startedAt);
  if (Number.isNaN(start)) throw new Error(`invalid startedAt: ${run.startedAt}`);
  if (run.status === 'queued') return { label: 'queued', stale: false };
  const end = run.finishedAt ? Date.parse(run.finishedAt) : Date.now();
  const age = formatMinutes(end - start);
  if (run.status === 'running') {
    return { label: `running for ${age}`, stale: Date.now() - start > STALE_AFTER_MS };
  }
  return { label: `${run.status} after ${age}`, stale: false };
}

export async function waitForRun(
  fetchRun: () => Promise<RunInfo>,
  opts: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<RunInfo> {
  const intervalMs = opts.intervalMs ?? 1_000;
  const deadline = Date.now() + (opts.timeoutMs ?? 30_000);
  for (;;) {
    const run = await fetchRun();
    if (run.status === 'done' || run.status === 'failed') return run;
    if (Date.now() >= deadline) throw new Error(`run ${run.id} still ${run.status} after timeout`);
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
