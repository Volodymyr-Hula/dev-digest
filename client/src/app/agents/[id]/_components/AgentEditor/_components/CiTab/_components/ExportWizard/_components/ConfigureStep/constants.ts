import type { CiPostAs, CiTrigger } from "@devdigest/shared";

export const TRIGGERS: CiTrigger[] = ["opened", "synchronize", "reopened"];
export const POST_AS: CiPostAs[] = ["github_review", "pr_comment", "none"];
