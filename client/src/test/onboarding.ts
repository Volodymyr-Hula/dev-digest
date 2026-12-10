/* Onboarding Tour fixtures shared by the tour page tests (spec: specs/onboarding-tour.md, C-01 / C-03). */
import type { OnboardingGenerationState, OnboardingResponse, OnboardingTour } from "@devdigest/shared";

export const TOUR_SHA = "abcdef1234567890abcdef1234567890abcdef12";

type TourOverrides = Partial<Omit<OnboardingTour, "meta">> & { meta?: Partial<OnboardingTour["meta"]> };

/** A full, valid tour (all five sections filled, index `full`, generated two hours ago). */
export function tourFixture(over: TourOverrides = {}): OnboardingTour {
  const { meta, ...rest } = over;
  return {
    architecture: {
      summary: "The API is a Fastify app; run it with `pnpm dev`.",
      diagram: "flowchart TD\n  A[Client] --> B[API]",
    },
    critical_paths: [
      { path: "server/src/app.ts", reason: "Builds the Fastify app" },
      { path: "server/src/modules/index.ts", reason: "Registers every feature module" },
      { path: "client/src/app/layout.tsx", reason: "Root layout of the studio" },
    ],
    run_steps: [
      { command: "pnpm install", source_path: "package.json" },
      { command: "pnpm dev", source_path: "package.json" },
    ],
    reading_path: [
      { path: "README.md", reason: "Product overview" },
      { path: "server/src/app.ts", reason: "Entry point of the API" },
      { path: "server/src/modules/index.ts", reason: "Module registry" },
    ],
    first_tasks: [
      { title: "Fix the TODO in the poller", why: "Small, self-contained", paths: ["server/src/platform/jobs.ts"] },
      { title: "Add a missing test", why: "Raises coverage of a low-rank file", paths: ["server/src/lib/format.ts"] },
      { title: "Tidy the nav", why: "Pure UI change", paths: ["client/src/vendor/ui/nav.ts", "client/src/components/app-shell/helpers.ts"] },
    ],
    ...rest,
    meta: {
      indexed_sha: TOUR_SHA,
      files_indexed: 128,
      index_status: "full",
      model: "claude-test",
      generated_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      setup_sources: ["package.json", "README.md"],
      ...meta,
    },
  };
}

export function generationFixture(over: Partial<OnboardingGenerationState> = {}): OnboardingGenerationState {
  return {
    status: "running",
    error_code: null,
    error: null,
    started_at: "2026-12-06T10:00:00.000Z",
    finished_at: null,
    ...over,
  };
}

type ResponseOverrides = {
  /** Omit for a full tour, pass `null` for "no tour stored". */
  tour?: OnboardingTour | null;
  generation?: OnboardingGenerationState | null;
  index?: Partial<OnboardingResponse["index"]>;
};

/** A C-01 response; by default a tour built from the repo's current index, no generation. */
export function responseFixture(over: ResponseOverrides = {}): OnboardingResponse {
  return {
    tour: "tour" in over ? (over.tour ?? null) : tourFixture(),
    generation: over.generation ?? null,
    index: { last_indexed_sha: TOUR_SHA, files_indexed: 128, status: "full", ...over.index },
  };
}
