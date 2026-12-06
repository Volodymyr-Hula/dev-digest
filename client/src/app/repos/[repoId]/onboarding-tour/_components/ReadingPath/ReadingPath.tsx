/* ReadingPath — the Guided reading path: an ordered list, each step with its
   1-based number, the file path (GitHub link) and a one-line reason. */
import React from "react";
import type { OnboardingFileItem } from "@devdigest/shared";
import { fileUrl } from "@/app/repos/[repoId]/onboarding-tour/helpers";
import { PathLink } from "../PathLink";
import { s } from "./styles";

export function ReadingPath({
  items,
  repoFullName,
  sha,
}: {
  items: OnboardingFileItem[];
  /** `owner/name`, null while unknown (no links then). */
  repoFullName: string | null;
  /** Indexed commit the tour was built from, null when unknown (no links then). */
  sha: string | null;
}) {
  return (
    <ol style={s.list}>
      {items.map((item, i) => (
        <li key={`${i}:${item.path}`} style={s.row}>
          <span className="tnum" style={s.num} aria-hidden="true">
            {i + 1}
          </span>
          <div style={s.text}>
            <PathLink path={item.path} href={fileUrl(repoFullName, sha, item.path)} />
            <div style={s.reason}>{item.reason}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}
