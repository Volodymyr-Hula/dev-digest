export type Severity = 'CRITICAL' | 'WARNING' | 'SUGGESTION';

export interface ReviewConfig {
  maxFindings: number;
  minSeverity: Severity;
  ignore: string[];
}

export const DEFAULT_CONFIG: ReviewConfig = {
  maxFindings: 20,
  minSeverity: 'SUGGESTION',
  ignore: [],
};

const SEVERITIES: Severity[] = ['CRITICAL', 'WARNING', 'SUGGESTION'];

export function normalizeConfig(raw: unknown): ReviewConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('config must be a JSON object');
  }
  const r = raw as Record<string, unknown>;
  const maxFindings =
    typeof r.maxFindings === 'number' && Number.isInteger(r.maxFindings) && r.maxFindings > 0
      ? Math.min(r.maxFindings, 100)
      : DEFAULT_CONFIG.maxFindings;
  const sev = typeof r.minSeverity === 'string' ? r.minSeverity.toUpperCase() : '';
  const minSeverity = SEVERITIES.includes(sev as Severity) ? (sev as Severity) : DEFAULT_CONFIG.minSeverity;
  const ignore = Array.isArray(r.ignore)
    ? [...new Set(r.ignore.filter((p): p is string => typeof p === 'string' && p.trim() !== '').map((p) => p.trim()))]
    : [];
  return { maxFindings, minSeverity, ignore };
}
