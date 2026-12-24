import type { CiRunFilters } from "@/lib/hooks/ci";
import { PERIOD_DAYS, type FilterValues } from "./constants";

/** The API query of the chosen filters; "all" is an absent key. */
export function toRunFilters({ period, agentId, repo, status }: FilterValues): CiRunFilters {
  const days = PERIOD_DAYS[period];
  return {
    ...(days ? { days } : {}),
    ...(agentId ? { agent_id: agentId } : {}),
    ...(repo ? { repo } : {}),
    ...(status ? { status } : {}),
  };
}
