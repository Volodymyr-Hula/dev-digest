import type { ApiRun, DevDigestApi } from './api.js';

export type SleepFn = (ms: number, signal?: AbortSignal) => Promise<void>;

/** Resolves after `ms`, or immediately when `signal` aborts. */
export const defaultSleep: SleepFn = (ms, signal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

export type WaitResult =
  | { kind: 'terminal'; run: ApiRun }
  | { kind: 'timeout' }
  | { kind: 'aborted' }
  | { kind: 'missing' };

export interface WaitForRunArgs {
  api: Pick<DevDigestApi, 'listRuns'>;
  pullId: string;
  runId: string;
  intervalMs: number;
  timeoutMs: number;
  signal?: AbortSignal | undefined;
  sleep: SleepFn;
  now: () => number;
  /** Called once per poll that found the run. */
  onTick?: (info: { elapsedMs: number; run: ApiRun }) => void | Promise<void>;
}

const TERMINAL = new Set(['done', 'failed', 'cancelled']);

export async function waitForRun(args: WaitForRunArgs): Promise<WaitResult> {
  const { api, pullId, runId, intervalMs, timeoutMs, signal, sleep, now, onTick } = args;
  const start = now();
  for (;;) {
    if (signal?.aborted) return { kind: 'aborted' };
    let runs: ApiRun[];
    try {
      runs = await api.listRuns(pullId, signal);
    } catch (e) {
      if (signal?.aborted) return { kind: 'aborted' };
      throw e;
    }
    const run = runs.find((r) => r.run_id === runId);
    if (!run) return { kind: 'missing' };
    const elapsedMs = now() - start;
    await onTick?.({ elapsedMs, run });
    if (run.status && TERMINAL.has(run.status)) return { kind: 'terminal', run };
    if (elapsedMs >= timeoutMs) return { kind: 'timeout' };
    await sleep(intervalMs, signal);
  }
}
