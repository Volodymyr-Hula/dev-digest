import type { FindingActionKind } from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { ReviewRepository } from './repository.js';
import { findingRowToDto, type ReviewDtoFinding } from './helpers.js';

/**
 * Finding actions: accept / dismiss / learn. The accept and dismiss decisions
 * are the dataset for eval cases; `learn` stores the finding as a memory entry
 * (finding text is stored as data only).
 */
export async function actOnFinding(
  repo: ReviewRepository,
  workspaceId: string,
  findingId: string,
  action: FindingActionKind,
): Promise<{ finding: ReviewDtoFinding }> {
  const ctx = await repo.findingContext(findingId);
  if (!ctx || ctx.pull.workspaceId !== workspaceId) {
    throw new NotFoundError('Finding not found');
  }

  const evalCaseId = (await repo.evalCaseIdsByFinding([findingId])).get(findingId) ?? null;
  const memoryId = (await repo.memoryIdsByFinding([findingId])).get(findingId) ?? null;

  switch (action) {
    case 'accept': {
      const row = await repo.setFindingAccepted(findingId, new Date());
      return { finding: findingRowToDto(row!, evalCaseId, memoryId) };
    }
    case 'dismiss': {
      const row = await repo.setFindingDismissed(findingId, new Date());
      return { finding: findingRowToDto(row!, evalCaseId, memoryId) };
    }
    case 'learn': {
      const { finding, pull } = ctx;
      const entryId =
        memoryId ??
        (await repo.learnFromFinding({
          workspaceId,
          repoId: pull.repoId,
          content: [finding.title, finding.rationale, finding.suggestion].filter(Boolean).join('\n\n'),
          confidence: finding.confidence,
          sources: [
            {
              pr: pull.number,
              context: `finding ${finding.id} · ${finding.file}:${finding.startLine}-${finding.endLine}`,
            },
          ],
          sourceFindingId: finding.id,
        }));
      return { finding: findingRowToDto(finding, evalCaseId, entryId) };
    }
    default:
      throw new AppError('invalid_action', `Action '${action}' is not available in the starter`, 400);
  }
}
