/* BlastGraph — hand-rolled SVG of the blast radius: changed symbol → caller →
   endpoint / cron, joined by cubic bezier edges, with a legend below. Layout is
   computed by `layoutGraph` (helpers.ts) in a fixed coordinate space and scaled
   to the container through the viewBox. Caller nodes link to the PR head's
   file:line on GitHub when the repo and SHA are known. Long labels are
   truncated; the full text is in each node's `<title>`. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { DownstreamImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import {
  DEFAULT_LAYOUT_OPTIONS,
  hasCallerNodes,
  layoutGraph,
  type GraphNode,
  type GraphNodeKind,
} from "./helpers";
import { s } from "./styles";

const LEGEND_KINDS: readonly GraphNodeKind[] = ["symbol", "caller", "endpoint", "cron"];

function NodeShape({ node }: { node: GraphNode }) {
  return (
    <>
      <title>{node.fullLabel}</title>
      <rect
        x={node.x}
        y={node.y}
        width={node.width}
        height={node.height}
        rx={6}
        style={s.rect(node.kind)}
      />
      <text
        className="mono"
        x={node.x + DEFAULT_LAYOUT_OPTIONS.textInset}
        y={node.y + node.height / 2}
        dominantBaseline="central"
        style={s.text(node.kind)}
      >
        {node.label}
      </text>
    </>
  );
}

export function BlastGraph({
  downstream,
  repoFullName,
  headSha,
}: {
  /** Already ordered by the caller (rank desc). */
  downstream: DownstreamImpact[];
  /** "owner/repo"; null until the repo is loaded (caller nodes then have no link). */
  repoFullName: string | null;
  headSha: string | null | undefined;
}) {
  const t = useTranslations("blast");
  const layout = React.useMemo(() => layoutGraph(downstream), [downstream]);

  if (!hasCallerNodes(layout)) {
    return (
      <div data-testid="blast-graph-empty" style={s.empty}>
        {t("graph.empty")}
      </div>
    );
  }

  return (
    <div data-testid="blast-graph" style={s.wrap}>
      <div style={s.scroll}>
        <svg
          role="img"
          aria-label={t("graph.ariaLabel")}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          preserveAspectRatio="xMinYMin meet"
          style={s.svg(layout.width)}
        >
          <g>
            {layout.edges.map((e) => (
              <path key={e.id} data-testid="blast-edge" d={e.d} style={s.edge} />
            ))}
          </g>
          <g>
            {layout.nodes.map((n) => {
              const href =
                n.kind === "caller" && n.file && n.line != null && repoFullName && headSha
                  ? githubBlobUrl(repoFullName, headSha, n.file, n.line)
                  : null;
              const shape = <NodeShape node={n} />;
              return (
                <g key={n.id} data-testid="blast-graph-node" data-kind={n.kind}>
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" style={s.link}>
                      {shape}
                    </a>
                  ) : (
                    shape
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      </div>
      <ul data-testid="blast-graph-legend" style={s.legend}>
        {LEGEND_KINDS.map((kind) => (
          <li key={kind} style={s.legendItem}>
            <span aria-hidden="true" style={s.swatch(kind)} />
            {t(`graph.legend.${kind}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}
