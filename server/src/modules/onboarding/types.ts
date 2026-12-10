import { z } from 'zod';
import type {
  FeatureModelChoice,
  LLMProvider,
  OnboardingTour,
  ProjectDocContent,
  ProjectDocList,
  Provider,
} from '@devdigest/shared';
import type { JobRunner } from '../../platform/jobs.js';
import type { RepoIntel } from '../repo-intel/types.js';
import type { OnboardingRepository } from './repository.js';

/**
 * What the model returns. Deliberately lenient (no length limits, no minimums):
 * over-long text is clipped and unknown paths are dropped by `groundTour`, so
 * one long reason does not fail the whole generation (A-04). The stored tour is
 * checked against the strict `OnboardingTour`.
 */
export const OnboardingTourDraft = z.object({
  architecture: z.object({
    summary: z.string(),
    diagram: z.string().nullable(),
  }),
  critical_paths: z.array(z.object({ path: z.string(), reason: z.string() })),
  run_steps: z.array(z.object({ command: z.string(), source_path: z.string() })),
  reading_path: z.array(z.object({ path: z.string(), reason: z.string() })),
  first_tasks: z.array(
    z.object({ title: z.string(), why: z.string(), paths: z.array(z.string()) }),
  ),
});
export type OnboardingTourDraft = z.infer<typeof OnboardingTourDraft>;

/** The five sections of a tour (everything but `meta`). */
export type TourSections = Omit<OnboardingTour, 'meta'>;

/** Items removed per section by grounding (input count minus kept count). */
export interface DroppedCounts {
  critical_paths: number;
  run_steps: number;
  reading_path: number;
  first_tasks: number;
  /** 1 when the model sent a diagram that was dropped, else 0. */
  diagram: number;
}

/** Extras merged into `jobs.payload` (NFR-06). */
export interface GenerationStats {
  model?: string;
  dropped?: DroppedCounts;
  setup_sources?: number;
}

/** A setup file read from the clone. Lockfiles carry `content: ''` (name only). */
export interface SetupSource {
  /** Repo-relative, forward slashes. */
  path: string;
  content: string;
}

/** A `TODO` / `FIXME` comment line found in a file the generation read. */
export interface TodoLine {
  path: string;
  line: number;
  text: string;
}

/** Setup-file discovery on the clone (fs); injectable so the service can be unit-tested. */
export interface SetupSourceReader {
  isCloned(root: string): Promise<boolean>;
  discover(root: string): Promise<SetupSource[]>;
}

export interface OnboardingDeps {
  repo: OnboardingRepository;
  repoIntel: Pick<RepoIntel, 'getIndexState' | 'getTopFilesByRank' | 'getCriticalPaths' | 'getFileRank'>;
  projectDocs: {
    list(workspaceId: string, repoId: string): Promise<ProjectDocList>;
    content(workspaceId: string, repoId: string, path: string): Promise<ProjectDocContent>;
  };
  /** `container.git.clonePathFor`; may throw for an unsafe owner/name. */
  clonePathFor: (repo: { owner: string; name: string }) => string;
  tokenizer: { count(text: string): number; head(text: string, max: number): string };
  llm: (provider: Provider) => Promise<LLMProvider>;
  resolveModel: (workspaceId: string) => Promise<FeatureModelChoice>;
  jobs: Pick<JobRunner, 'enqueue' | 'register'>;
  /** Defaults to the real clone reader. */
  setup?: SetupSourceReader;
  now?: () => Date;
}

export interface GenerationPayload {
  workspaceId: string;
  repoId: string;
}
