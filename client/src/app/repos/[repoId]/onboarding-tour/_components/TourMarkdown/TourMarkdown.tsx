/* TourMarkdown — renders LLM-produced Markdown (the architecture summary) as
   untrusted text: raw HTML is skipped, images never load (inert alt text), and
   only absolute http(s) links stay links — any other scheme renders its text. */
import React from "react";
import ReactMarkdown from "react-markdown";
import { s } from "./styles";

const WEB_LINK = /^https?:\/\//i;

export function TourMarkdown({ children }: { children: string }) {
  return (
    <div className="dd-md" style={s.root}>
      <ReactMarkdown
        skipHtml
        components={{
          // Inline vs fenced code is styled in vendor/ui/styles.css (`.dd-md :not(pre) > code` = chip).
          code: ({ children: text, className }) => (
            <code className={["mono", className].filter(Boolean).join(" ")}>{text}</code>
          ),
          a: ({ children: text, href }) =>
            href && WEB_LINK.test(href) ? (
              <a href={href} target="_blank" rel="noopener noreferrer nofollow" style={s.link}>
                {text}
              </a>
            ) : (
              <>{text}</>
            ),
          img: ({ alt }) => <>{alt ?? ""}</>,
          p: ({ children: text }) => <p style={s.paragraph}>{text}</p>,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
