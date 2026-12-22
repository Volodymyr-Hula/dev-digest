import type { IconName } from "@devdigest/ui";

export type DeltaTone = { color: string; icon: IconName };

export const DELTA_UP: DeltaTone = { color: "var(--ok)", icon: "ArrowUp" };
export const DELTA_DOWN: DeltaTone = { color: "var(--crit)", icon: "ArrowDown" };
export const DELTA_FLAT: DeltaTone = { color: "var(--text-muted)", icon: "Slash" };
