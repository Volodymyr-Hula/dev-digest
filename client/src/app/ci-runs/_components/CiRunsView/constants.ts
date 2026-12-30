import type { CiRunStatus } from "@devdigest/shared";

export type Period = "last7Days" | "last30Days" | "allTime";

/** Days sent to the API per period; no value means all time. */
export const PERIOD_DAYS: Record<Period, number | undefined> = {
  last7Days: 7,
  last30Days: 30,
  allTime: undefined,
};

export const PERIODS: readonly Period[] = ["last7Days", "last30Days", "allTime"];

/** Local copy of `CiRunStatus`: client code imports only types from the contracts. */
export const STATUSES: readonly CiRunStatus[] = ["succeeded", "no_findings", "failed", "running"];

/** An empty string means "all". */
export interface FilterValues {
  period: Period;
  agentId: string;
  repo: string;
  status: CiRunStatus | "";
}

export const DEFAULT_FILTERS: FilterValues = { period: "last7Days", agentId: "", repo: "", status: "" };

/** Nothing hidden: what "Clear filters" sets. */
export const NO_FILTERS: FilterValues = { ...DEFAULT_FILTERS, period: "allTime" };
