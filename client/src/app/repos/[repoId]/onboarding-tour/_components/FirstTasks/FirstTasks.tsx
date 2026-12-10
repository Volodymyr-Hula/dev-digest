/* FirstTasks — suggested first tasks: title, one-line "why" and up to three file
   paths that link to GitHub at the tour's indexed sha. */
import React from "react";
import type { OnboardingFirstTask } from "@devdigest/shared";
import { fileUrl } from "@/app/repos/[repoId]/onboarding-tour/helpers";
import { PathLink } from "../PathLink";
import { s } from "./styles";

export function FirstTasks({
  tasks,
  repoFullName,
  sha,
}: {
  tasks: OnboardingFirstTask[];
  /** `owner/name`, null while unknown (no links then). */
  repoFullName: string | null;
  /** Indexed commit the tour was built from, null when unknown (no links then). */
  sha: string | null;
}) {
  return (
    <ul style={s.list}>
      {tasks.map((task, i) => (
        <li key={`${i}:${task.title}`} style={s.item}>
          <div style={s.title}>{task.title}</div>
          <div style={s.why}>{task.why}</div>
          <div style={s.paths}>
            {task.paths.map((p) => (
              <PathLink key={p} path={p} href={fileUrl(repoFullName, sha, p)} />
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}
