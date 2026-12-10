/* PathLink — a repo-relative file path in monospace, truncated with an ellipsis
   when the row is narrower; the full path is its tooltip and accessible name.
   A link to the file on GitHub (new tab) when `href` is known, plain text else. */
import React from "react";
import { s } from "./styles";

export function PathLink({ path, href }: { path: string; href: string | null }) {
  if (!href) {
    return (
      <span className="mono" title={path} style={s.path}>
        {path}
      </span>
    );
  }
  return (
    <a
      className="mono"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={path}
      aria-label={path}
      style={{ ...s.path, ...s.link }}
    >
      {path}
    </a>
  );
}
