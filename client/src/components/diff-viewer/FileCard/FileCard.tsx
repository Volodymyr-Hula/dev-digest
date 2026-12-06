/* FileCard — one collapsible file in the diff: header (path, finding dot, +/- stat,
   comment count) and, when open, its parsed lines plus any outdated comments and
   findings whose line isn't shown. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES } from "../constants";
import { parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { findingKey, partitionFindings, type DiffFindingApi } from "../findings";
import { s, chevronFor, findingDot } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";
import { UnanchoredFindings } from "../_components/UnanchoredFindings";
import { TargetNotice } from "./_components/TargetNotice";

/** Marks the navigation-target line (a RIGHT-side line of the new file). */
const TARGET_LINE_STYLE: React.CSSProperties = {
  background: "var(--accent-bg)",
  boxShadow: "inset 3px 0 0 var(--accent)",
};

/** True for the rendered RIGHT line numbered `line` (context or added; deleted lines have no new number). */
function isTargetLine(ln: Line, line: number): boolean {
  return (ln.kind === "add" || ln.kind === "ctx") && ln.newNo === line;
}

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

/** Findings anchored to a given parsed line (new side only). */
function findingsForLine(ln: Line, matched: Map<string, FindingRecord[]>): FindingRecord[] {
  if (matched.size === 0 || ln.newNo == null || ln.kind === "del" || ln.kind === "hunk") return [];
  return matched.get(findingKey({ start_line: ln.newNo })) ?? [];
}

/** Red dot: the file has findings. Its own component so the message namespace is read only then. */
function FindingDot() {
  const t = useTranslations("prReview.smartDiff");
  return (
    <span
      role="img"
      data-testid="file-finding-dot"
      aria-label={t("fileHasFindings")}
      title={t("fileHasFindings")}
      style={findingDot}
    />
  );
}

export function FileCard({
  file,
  commenting,
  findings,
  target,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  /** This card is the navigation target: it opens, then scrolls to `line` (highlighted) or, when that
   *  line isn't rendered or is null, to its header. */
  target?: { line: number | null };
}) {
  const t = useTranslations("shell");
  const targeted = !!target;
  const targetLine = target?.line ?? null;
  const [open, setOpen] = React.useState(
    (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES || targeted
  );
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);

  // Target handling: open (also when the target arrives after mount), then scroll once per target.
  const headerRef = React.useRef<HTMLDivElement | null>(null);
  const targetLineRef = React.useRef<HTMLDivElement | null>(null);
  const scrolledFor = React.useRef<string | null>(null);
  const targetRendered = targetLine != null && lines.some((ln) => isTargetLine(ln, targetLine));
  React.useEffect(() => {
    if (targeted) setOpen(true);
  }, [targeted, targetLine]);
  React.useEffect(() => {
    if (!targeted || !open) return;
    const scrollKey = String(targetLine);
    if (scrolledFor.current === scrollKey) return;
    scrolledFor.current = scrollKey;
    if (targetRendered) targetLineRef.current?.scrollIntoView({ block: "center" });
    else headerRef.current?.scrollIntoView({ block: "start" });
  }, [targeted, targetLine, targetRendered, open]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  // Same split for this file's findings: a rendered RIGHT line key, or unanchored.
  const allFindings = findings?.findings;
  const fileFindings = React.useMemo(
    () => (allFindings ?? []).filter((f) => f.file === file.path),
    [allFindings, file.path],
  );
  const { matchedFindings, unanchored } = React.useMemo(() => {
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    const { matched, unanchored } = partitionFindings(fileFindings, renderedKeys);
    return { matchedFindings: matched, unanchored };
  }, [fileFindings, lines]);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div style={s.fileCard}>
      <div ref={headerRef} onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        {fileFindings.length > 0 && <FindingDot />}
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {targeted && targetLine != null && !targetRendered && <TargetNotice line={targetLine} />}
      {open && (
        <div style={s.fileBody}>
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => {
              const row = (
                <CodeLine
                  key={i}
                  ln={ln}
                  path={file.path}
                  threads={threadsForLine(ln, matched)}
                  commenting={commenting}
                  findings={findingsForLine(ln, matchedFindings)}
                  findingApi={findings}
                />
              );
              return targeted && targetLine != null && isTargetLine(ln, targetLine) ? (
                <div key={i} ref={targetLineRef} data-target-line={targetLine} style={TARGET_LINE_STYLE}>
                  {row}
                </div>
              ) : (
                row
              );
            })
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {findings && findings.showFindings && <UnanchoredFindings findings={unanchored} api={findings} />}
        </div>
      )}
    </div>
  );
}
