import type { CiPostAs, CiTrigger } from "@devdigest/shared";

/** Mirrors CI_WORKFLOW_MAX_CHARS of the contract: client code imports only types from it. */
export const WORKFLOW_MAX_CHARS = 65_536;
export const DEFAULT_TRIGGERS: CiTrigger[] = ["opened", "synchronize"];
export const DEFAULT_POST_AS: CiPostAs = "github_review";
export const STEPS = ["target", "preview", "configure", "install"] as const;
