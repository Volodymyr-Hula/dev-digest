import type { PullsRepository } from './repository.js';

export interface PullsServiceDeps {
  repo: PullsRepository;
}

export class PullsService {
  constructor(private readonly deps: PullsServiceDeps) {}

  /** Total studio cost per PR id. A PR without a priced successful run has no entry. */
  async costByPr(prIds: string[]): Promise<Map<string, number>> {
    const totals = new Map<string, number>();
    if (prIds.length === 0) return totals;
    for (const { prId, costUsd } of await this.deps.repo.localRunCosts(prIds)) {
      if (prId && costUsd !== null) totals.set(prId, (totals.get(prId) ?? 0) + costUsd);
    }
    return totals;
  }
}
