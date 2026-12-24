import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { agentSlugFromPath, loadManifest, findManifestPath, loadAgentManifest } from './manifest.js';
import { RunnerError } from './errors.js';

const VALID_MANIFEST_YAML = `
name: "Security Reviewer"
provider: "openrouter"
model: "deepseek/deepseek-v4-flash"
system_prompt: "Review this PR for security issues."
skills: ["security-basics"]
strategy: "auto"
ci_fail_on: "critical"
`;

describe('manifest loading + validation (AC-20)', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'devdigest-runner-manifest-'));
    mkdirSync(path.join(dir, 'agents'), { recursive: true });
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('loads and validates a well-formed manifest against the AgentManifest schema', () => {
    writeFileSync(path.join(dir, 'agents', 'security-reviewer.yaml'), VALID_MANIFEST_YAML);

    const manifest = loadManifest(dir);

    expect(manifest.name).toBe('Security Reviewer');
    expect(manifest.model).toBe('deepseek/deepseek-v4-flash');
    expect(manifest.skills).toEqual(['security-basics']);
    expect(manifest.ci_fail_on).toBe('critical');
  });

  it('fails clearly when the manifest fails schema validation (bad ci_fail_on)', () => {
    writeFileSync(
      path.join(dir, 'agents', 'bad.yaml'),
      `
name: "Bad Agent"
model: "gpt-4.1"
system_prompt: "review"
ci_fail_on: "sometimes"
`,
    );

    expect(() => loadManifest(dir)).toThrow(RunnerError);
    expect(() => loadManifest(dir)).toThrow(/failed validation/i);
  });

  it('fails clearly when the manifest is missing required fields', () => {
    writeFileSync(path.join(dir, 'agents', 'incomplete.yaml'), 'name: "No model or prompt"\n');
    expect(() => loadManifest(dir)).toThrow(RunnerError);
  });

  it('fails clearly when no manifest file exists', () => {
    rmSync(path.join(dir, 'agents', ), { recursive: true, force: true });
    expect(() => findManifestPath(dir)).toThrow(/not found/i);
  });

  it('fails clearly when more than one manifest file exists', () => {
    writeFileSync(path.join(dir, 'agents', 'a.yaml'), VALID_MANIFEST_YAML);
    writeFileSync(path.join(dir, 'agents', 'b.yaml'), VALID_MANIFEST_YAML);
    expect(() => findManifestPath(dir)).toThrow(/exactly one/i);
  });

  it('fails clearly on malformed YAML', () => {
    writeFileSync(path.join(dir, 'agents', 'broken.yaml'), 'name: "unterminated\n  bad: [1, 2\n');
    const manifestPath = path.join(dir, 'agents', 'broken.yaml');
    expect(() => loadAgentManifest(manifestPath)).toThrow(RunnerError);
  });

  const writeAgent = (slug: string, name: string) =>
    writeFileSync(
      path.join(dir, 'agents', `${slug}.yaml`),
      VALID_MANIFEST_YAML.replace('Security Reviewer', name),
    );

  it('AC-050: with two manifests, the slug picks the one to load', () => {
    writeAgent('security-reviewer', 'Security Reviewer');
    writeAgent('style-reviewer', 'Style Reviewer');

    // Each job of a two-agent repository gets its own agent, never the other one.
    expect(loadManifest(dir, {}, 'security-reviewer').name).toBe('Security Reviewer');
    expect(loadManifest(dir, {}, 'style-reviewer').name).toBe('Style Reviewer');
  });

  it('AC-050: a slug with no manifest fails instead of falling back to another agent', () => {
    writeAgent('security-reviewer', 'Security Reviewer');

    // The only manifest present belongs to a different agent, so it must not be used.
    expect(() => loadManifest(dir, {}, 'style-reviewer')).toThrow(RunnerError);
    // The message names the file that is missing.
    expect(() => loadManifest(dir, {}, 'style-reviewer')).toThrow('style-reviewer.yaml');
  });

  it.each([
    ['../x'],
    ['..\\x'],
    ['a/b'],
    ['Security-Reviewer'],
    [''],
    ['a b'],
    ['a'.repeat(65)],
  ])('AC-050: the slug %j is refused', (slug) => {
    // A valid manifest where "../x" would land: a refusal cannot be a mere "file not found".
    writeFileSync(path.join(dir, 'x.yaml'), VALID_MANIFEST_YAML);

    // Only [a-z0-9-]{1,64} can name a manifest (the bound of CiResultArtifact.agent_slug).
    expect(() => findManifestPath(dir, {}, slug)).toThrow(RunnerError);
    expect(() => findManifestPath(dir, {}, slug)).toThrow(/not a valid agent slug/);
  });

  it('AC-050: the slug of the only manifest is its file name without the extension', () => {
    writeAgent('security-reviewer', 'Security Reviewer');

    // Without a named slug, the file name is what identifies the agent in the result.
    expect(agentSlugFromPath(findManifestPath(dir))).toBe('security-reviewer');
  });

  it('AC-050: a manifest file name that is not a valid slug is refused', () => {
    // A hand-added file could not be matched to an installation by the studio.
    expect(() => agentSlugFromPath(path.join(dir, 'agents', 'My Agent.yaml'))).toThrow(RunnerError);
  });
});
