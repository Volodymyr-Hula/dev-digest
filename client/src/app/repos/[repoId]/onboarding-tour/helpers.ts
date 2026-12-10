import { githubBlobUrl } from "@/lib/github-urls";

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/** "2 hours ago", "yesterday", "now" — `iso` relative to `now` (ms); "—" when unparseable. */
export function relativeAgo(iso: string, now: number = Date.now()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "—";
  const seconds = Math.round((then - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return rtf.format(0, "second");
}

/** First 7 characters of a commit sha. */
export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

/** GitHub blob URL of `path` at the tour's indexed sha; null when the repo or the sha is unknown. */
export function fileUrl(repoFullName: string | null, sha: string | null, path: string): string | null {
  if (!repoFullName || !sha) return null;
  return githubBlobUrl(repoFullName, sha, path);
}
