/** Mirror of `PROJECT_CONTEXT_LIMITS` in `@devdigest/shared` (SPEC-01 NFR-02).
 *  Value imports from the shared barrel break Next's bundler, so the numbers are
 *  copied here — keep them equal to `src/vendor/shared/contracts/project-context.ts`. */
export const PROJECT_CONTEXT_LIMITS = {
  perDocTokens: 8000,
  totalTokens: 20000,
  maxPaths: 50,
  maxListed: 1000,
} as const;

/** Max characters of a path shown in a row before it is cut in the middle. */
export const PATH_MAX_CHARS = 56;

/** Heading the attached paths serialize under in the review prompt (AC-054). */
export const SERIALIZED_HEADING = "## Project context";

/** Custom drag-and-drop payload type carrying the dragged path. */
export const DRAG_MIME = "text/x-project-doc-path";
