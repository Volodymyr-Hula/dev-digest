/* ArchitectureSection — body of the Architecture overview card: the summary as
   Markdown and, when the tour holds one, the Mermaid diagram below it. The
   diagram renders nothing when it fails Mermaid validation (MermaidDiagram), and
   the summary is its text alternative. */
import React from "react";
import { MermaidDiagram } from "@/components/mermaid-diagram";
import { TourMarkdown } from "../TourMarkdown";

const SUMMARY_ID = "architecture-summary";

export function ArchitectureSection({ summary, diagram }: { summary: string; diagram: string | null }) {
  return (
    <div>
      <div id={SUMMARY_ID}>
        <TourMarkdown>{summary}</TourMarkdown>
      </div>
      {diagram && <MermaidDiagram chart={diagram} labelledBy={SUMMARY_ID} />}
    </div>
  );
}
