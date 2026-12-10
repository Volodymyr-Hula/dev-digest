/* onboarding-markdown.ts — the Onboarding Tour as a Markdown document (copy /
   download from the tour page; spec SPEC-02 C-05) and the download file name.
   Pure: no DOM, no clipboard. */
import type { OnboardingTour } from "@devdigest/shared";

const EMPTY_SECTION = "_Nothing grounded for this section._";

/** Collapse whitespace so LLM text stays on one Markdown line. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Inline code span that survives backticks inside the text. */
function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** Fenced block (indented for a list item) whose fence is longer than any backtick run inside. */
function fencedBlock(text: string, indent: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const body = text.split(/\r?\n/).map((line) => `${indent}${line}`);
  return [`${indent}${fence}`, ...body, `${indent}${fence}`].join("\n");
}

function section(title: string, body: string[]): string {
  return `## ${title}\n\n${body.length > 0 ? body.join("\n") : EMPTY_SECTION}`;
}

/** The whole tour as Markdown: `# Onboarding for <repo>` then the five sections and a footer line. */
export function toOnboardingMarkdown(tour: OnboardingTour, repoName: string): string {
  const { architecture, meta } = tour;

  const arch: string[] = [];
  if (architecture.summary.trim()) arch.push(architecture.summary.trim());
  if (architecture.diagram?.trim()) {
    if (arch.length > 0) arch.push("");
    arch.push("```mermaid", architecture.diagram.trim(), "```");
  }

  const critical = tour.critical_paths.map((i) => `- ${codeSpan(i.path)} — ${oneLine(i.reason)}`);

  const run = tour.run_steps.flatMap((step, i) => {
    const lines = [`${i + 1}.`, fencedBlock(step.command, "   "), `   source: ${codeSpan(step.source_path)}`];
    return [lines.join("\n"), ""];
  });
  if (run.length > 0) run.pop();

  const reading = tour.reading_path.map((i, n) => `${n + 1}. ${codeSpan(i.path)} — ${oneLine(i.reason)}`);

  const tasks = tour.first_tasks.map(
    (t) => `- **${oneLine(t.title)}** — ${oneLine(t.why)} (${t.paths.map(codeSpan).join(", ")})`,
  );

  const sha = meta.indexed_sha ? meta.indexed_sha.slice(0, 7) : "unknown";
  const footer = `Generated from index ${sha} · ${meta.generated_at}`;

  return (
    [
      `# Onboarding for ${repoName}`,
      section("Architecture overview", arch),
      section("Critical paths", critical),
      section("How to run locally", run),
      section("Guided reading path", reading),
      section("First tasks", tasks),
      `---\n${footer}`,
    ].join("\n\n") + "\n"
  );
}

/** `ONBOARDING-<repo name>.md`, every character outside `[A-Za-z0-9._-]` replaced by `-`. */
export function onboardingFileName(repoName: string): string {
  return `ONBOARDING-${repoName.replace(/[^A-Za-z0-9._-]/gu, "-")}.md`;
}
