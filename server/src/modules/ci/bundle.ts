import { createHash } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import type { CiFile } from '@devdigest/shared';
import type { AgentRow, SkillRow } from '../../db/rows.js';
import { renderSkillsForPrompt } from '../../platform/skill-prompt.js';
import {
  MEMORY_PATH,
  RUNNER_PACKAGE_PATH,
  RUNNER_PATH,
  WORKFLOW_PATH,
  manifestPath,
  skillPath,
} from './constants.js';
import { agentManifestYaml } from './manifest.js';
import { toSlug, uniqueSlug } from './slug.js';
import type { RunnerBundle } from './types.js';

export interface BundleFile {
  path: string;
  contents: string;
}

export interface MemoryEntry {
  kind: string;
  content: string;
  confidence: number | null;
}

/** The agent's own files: manifest, enabled skills (studio order and text), memory. */
export function agentFiles(
  slug: string,
  agent: AgentRow,
  skills: readonly SkillRow[],
  memory: readonly MemoryEntry[],
): BundleFile[] {
  const enabled = skills.filter((s) => s.enabled);
  const { texts } = renderSkillsForPrompt(enabled);
  const taken = new Set<string>();
  const skillFiles = enabled.map((skill, i) => {
    const own = uniqueSlug(toSlug(skill.name, 'skill'), taken);
    taken.add(own);
    return { fileSlug: `${slug}--${own}`, contents: texts[i]! };
  });
  const lines = memory.map((m) =>
    JSON.stringify({ kind: m.kind, content: m.content, confidence: m.confidence }),
  );
  return [
    {
      path: manifestPath(slug),
      contents: agentManifestYaml(agent, skillFiles.map((f) => f.fileSlug)),
    },
    ...skillFiles.map((f) => ({ path: skillPath(f.fileSlug), contents: f.contents })),
    { path: MEMORY_PATH, contents: `${lines.join('\n')}\n` },
  ];
}

/** Everything an export delivers, in the order the Preview lists it. */
export function bundleFiles(
  own: readonly BundleFile[],
  runner: RunnerBundle,
  workflow: string,
): BundleFile[] {
  return [
    ...own,
    { path: RUNNER_PATH, contents: runner.script },
    { path: RUNNER_PACKAGE_PATH, contents: runner.packageJson },
    { path: WORKFLOW_PATH, contents: workflow },
  ];
}

/** Response form: the runner by size only, the workflow as the one editable file. */
export function toCiFiles(files: readonly BundleFile[]): CiFile[] {
  return files.map((f) => ({
    path: f.path,
    contents: f.path === RUNNER_PATH ? null : f.contents,
    size: Buffer.byteLength(f.contents, 'utf8'),
    editable: f.path === WORKFLOW_PATH,
  }));
}

export function zipBase64(files: readonly BundleFile[]): string {
  const entries = Object.fromEntries(files.map((f) => [f.path, strToU8(f.contents)]));
  return Buffer.from(zipSync(entries)).toString('base64');
}

/** SHA-256 of a text with CRLF normalised, so a checkout's line endings are not a change. */
export function textHash(text: string): string {
  return createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
}

/** Hash over the paths and contents of the agent's own files ("Outdated", AC-095). */
export function filesHash(files: readonly BundleFile[]): string {
  return textHash(JSON.stringify(files.map((f) => [f.path, f.contents])));
}
