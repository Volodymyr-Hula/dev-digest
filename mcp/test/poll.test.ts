import { describe, expect, it, vi } from 'vitest';
import type { ApiRun } from '../src/api.js';
import { defaultSleep, waitForRun, type WaitForRunArgs } from '../src/poll.js';
import { steppingClock } from './helpers/mcp-client.js';

const run = (status: string | null, over: Partial<ApiRun> = {}): ApiRun => ({
  run_id: 'r1',
  status,
  error: null,
  duration_ms: null,
  findings_count: null,
  ...over,
});

/** listRuns answers with the next snapshot on each call (the last one repeats). */
function scripted(snapshots: ApiRun[][]) {
  let i = 0;
  const listRuns = vi.fn(async () => snapshots[Math.min(i++, snapshots.length - 1)]!);
  const cancelRun = vi.fn(async () => {});
  return { listRuns, cancelRun };
}

function args(api: ReturnType<typeof scripted>, over: Partial<WaitForRunArgs> = {}): WaitForRunArgs {
  return {
    api,
    pullId: 'p1',
    runId: 'r1',
    intervalMs: 2500,
    timeoutMs: 600_000,
    sleep: vi.fn(async () => {}),
    now: steppingClock(1000),
    ...over,
  };
}

describe('waitForRun', () => {
  it('running -> running -> done: terminal after exactly 3 polls, sleeping the interval between them', async () => {
    const api = scripted([[run('running')], [run('running')], [run('done', { duration_ms: 5 })]]);
    const a = args(api);
    const out = await waitForRun(a);
    expect(out).toMatchObject({ kind: 'terminal', run: { status: 'done', duration_ms: 5 } });
    expect(api.listRuns).toHaveBeenCalledTimes(3);
    expect(a.sleep).toHaveBeenCalledTimes(2);
    expect(a.sleep).toHaveBeenCalledWith(2500, undefined);
  });

  it('keeps polling while status is null or running; ignores other runs in the list', async () => {
    const other = run('done', { run_id: 'other' });
    const api = scripted([[other, run(null)], [other, run('running')], [other, run('done')]]);
    const out = await waitForRun(args(api));
    expect(out.kind).toBe('terminal');
    expect(api.listRuns).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['failed', 'LLM timeout'],
    ['failed', null],
    ['cancelled', 'Cancelled by user'],
  ])('%s (error=%s) is terminal and returns the run row untouched', async (status, error) => {
    const api = scripted([[run('running')], [run(status, { error })]]);
    const out = await waitForRun(args(api));
    expect(out).toMatchObject({ kind: 'terminal', run: { status, error } });
  });

  it('calls onTick once per poll with elapsed time and the run', async () => {
    const api = scripted([[run('running')], [run('running')], [run('done')]]);
    const onTick = vi.fn();
    await waitForRun(args(api, { onTick }));
    expect(onTick).toHaveBeenCalledTimes(3);
    const elapsed = onTick.mock.calls.map(([i]) => (i as { elapsedMs: number }).elapsedMs);
    expect(elapsed).toEqual([1000, 2000, 3000]); // clock ticks 1000ms per read, start read at 0
    expect(onTick.mock.calls[2]![0]).toMatchObject({ run: { status: 'done' } });
  });

  it('returns timeout once elapsed >= timeoutMs, and never cancels the run', async () => {
    const api = scripted([[run('running')]]);
    const out = await waitForRun(args(api, { timeoutMs: 3000 }));
    expect(out).toEqual({ kind: 'timeout' });
    expect(api.cancelRun).not.toHaveBeenCalled();
    // bounded: stops polling instead of looping forever
    expect(api.listRuns.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it('a run that finished on the very poll that exceeds the timeout is terminal, not timeout', async () => {
    const api = scripted([[run('done')]]);
    const out = await waitForRun(args(api, { timeoutMs: 1, now: steppingClock(10_000) }));
    expect(out.kind).toBe('terminal');
  });

  it('returns aborted without polling when the signal is already aborted', async () => {
    const api = scripted([[run('running')]]);
    const ctrl = new AbortController();
    ctrl.abort();
    expect(await waitForRun(args(api, { signal: ctrl.signal }))).toEqual({ kind: 'aborted' });
    expect(api.listRuns).not.toHaveBeenCalled();
  });

  it('returns aborted when the signal fires during the sleep, and stops polling', async () => {
    const api = scripted([[run('running')]]);
    const ctrl = new AbortController();
    const sleep = vi.fn(async () => ctrl.abort());
    expect(await waitForRun(args(api, { signal: ctrl.signal, sleep }))).toEqual({ kind: 'aborted' });
    expect(api.listRuns).toHaveBeenCalledTimes(1);
  });

  it('returns aborted (not an error) when the in-flight poll rejects because of the abort', async () => {
    const ctrl = new AbortController();
    const api = {
      listRuns: vi.fn(async () => {
        ctrl.abort();
        throw new Error('aborted');
      }),
      cancelRun: vi.fn(),
    };
    expect(await waitForRun(args(api as never, { signal: ctrl.signal }))).toEqual({ kind: 'aborted' });
  });

  it('propagates a poll failure that is not an abort', async () => {
    const api = { listRuns: vi.fn(async () => Promise.reject(new Error('api down'))), cancelRun: vi.fn() };
    await expect(waitForRun(args(api as never))).rejects.toThrow('api down');
  });

  it('returns missing when the run is no longer in the list', async () => {
    const api = scripted([[run('running')], [run('running', { run_id: 'someone-else' })]]);
    expect(await waitForRun(args(api))).toEqual({ kind: 'missing' });
  });
});

describe('defaultSleep', () => {
  it('resolves immediately when the signal is already aborted or aborts mid-sleep', async () => {
    const pre = new AbortController();
    pre.abort();
    await defaultSleep(60_000, pre.signal);

    const mid = new AbortController();
    const p = defaultSleep(60_000, mid.signal);
    mid.abort();
    await p;
  });
});
