import { BlastRadius, PriorPrsResponse } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import {
  PRIOR_PRS_CACHE_MAX_ENTRIES,
  PRIOR_PRS_CACHE_TTL_MS,
  PRIOR_PRS_COMMITS_PER_PATH,
  PRIOR_PRS_MAX_FILES,
  PRIOR_PRS_MAX_RESULTS,
} from './constants.js';
import { classifyGitHubError, toBlastRadius, toPriorPrs } from './helpers.js';
import type { BlastDeps, BlastLogger } from './types.js';

interface CacheEntry {
  at: number;
  value: PriorPrsResponse;
}

/** Blast radius of a PR (index reads only, never an LLM) and the merged PRs that touched its files. */
export class BlastRadiusService {
  /** (repoId, PR number, headSha) → successful prior-PR result. Insertion order = FIFO eviction order. */
  private readonly priorCache = new Map<string, CacheEntry>();

  constructor(private readonly deps: BlastDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  async getBlast(workspaceId: string, prId: string, logger?: BlastLogger): Promise<BlastRadius> {
    const { reads, repoIntel } = this.deps;
    const pull = await reads.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const files = await reads.getPrFiles(prId);
    const result = await repoIntel.getBlastRadius(
      pull.repoId,
      files.map((f) => f.path),
    );
    const blast = toBlastRadius(result);

    // Explicit safeParse: a shape violation is a 500, never a malformed 200. A plain Error
    // (not a ZodError, which app.ts maps to 422) falls through to the 500 handler.
    const parsed = BlastRadius.safeParse(blast);
    if (!parsed.success) {
      throw new Error(`blast response violates the BlastRadius contract: ${parsed.error.message}`);
    }

    logger?.info(
      {
        prId,
        repoId: pull.repoId,
        source: result.source,
        indexStatus: result.indexStatus,
        reason: result.reason ?? null,
        symbols: blast.counts?.symbols ?? 0,
        callers: blast.counts?.callers ?? 0,
      },
      result.source === 'persistent' ? 'blast: served from persistent index' : 'blast: served from fallback',
    );
    return parsed.data;
  }

  async getPriorPrs(workspaceId: string, prId: string, logger?: BlastLogger): Promise<PriorPrsResponse> {
    const { reads } = this.deps;
    const pull = await reads.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    // The cached history already excludes this PR (`toPriorPrs(..., pull.number, ...)`), so the
    // key carries the PR number: two PRs sharing a head sha must not share an entry.
    const key = `${pull.repoId}:${pull.number}:${pull.headSha}`;
    const cached = this.priorCache.get(key);
    if (cached && this.now() - cached.at < PRIOR_PRS_CACHE_TTL_MS) return cached.value;

    const [repo, files] = await Promise.all([reads.getRepo(pull.repoId), reads.getPrFiles(prId)]);
    if (!repo) throw new NotFoundError('Repository not found');
    const paths = files.slice(0, PRIOR_PRS_MAX_FILES).map((f) => f.path);

    let response: PriorPrsResponse;
    try {
      const pathPulls =
        paths.length === 0
          ? []
          : await (await this.deps.github()).listPullsTouchingPaths({ owner: repo.owner, name: repo.name }, paths, {
              commitsPerPath: PRIOR_PRS_COMMITS_PER_PATH,
            });
      response = { history: toPriorPrs(pathPulls, pull.number, PRIOR_PRS_MAX_RESULTS) };
    } catch (err) {
      // Deliberate degraded 200: GitHub being unavailable must not break the Overview tab.
      // Not cached, so the next load retries.
      const reason = classifyGitHubError(err);
      logger?.warn(
        { prId, repoId: pull.repoId, reason, err: err instanceof Error ? err.message : String(err) },
        'prior-prs: degraded',
      );
      return { history: [], degraded: true, reason };
    }

    const parsed = PriorPrsResponse.safeParse(response);
    if (!parsed.success) {
      throw new Error(`prior-prs response violates the PriorPrsResponse contract: ${parsed.error.message}`);
    }
    this.store(key, parsed.data);
    return parsed.data;
  }

  private store(key: string, value: PriorPrsResponse): void {
    this.priorCache.delete(key);
    this.priorCache.set(key, { at: this.now(), value });
    while (this.priorCache.size > PRIOR_PRS_CACHE_MAX_ENTRIES) {
      const oldest = this.priorCache.keys().next().value;
      if (oldest === undefined) break;
      this.priorCache.delete(oldest);
    }
  }
}
