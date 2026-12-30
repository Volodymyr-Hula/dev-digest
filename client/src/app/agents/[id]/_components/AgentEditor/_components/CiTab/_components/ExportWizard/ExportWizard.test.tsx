/* ExportWizard (SPEC-06, AC-001 to AC-037 and NFR-06). `fetch` is the only API boundary mocked,
   so the real hooks, the real repo context and the real messages run. `next/navigation` stands in
   for the router: the URL's repository is the "currently selected" one. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent, CiInstallation, CiPreview, Repo } from "@devdigest/shared";
import { RepoProvider } from "@/lib/repo-context";
import { IntlWrapper } from "@/test/intl";
import { deferred, installFetch, jsonResponse, type FetchCall } from "@/test/project-context";
import { ExportWizard } from "./ExportWizard";

const router = vi.hoisted(() => ({ pathname: "/repos/r-web" }));
vi.mock("next/navigation", () => ({ usePathname: () => router.pathname }));

const WORKFLOW = ".github/workflows/devdigest-review.yml";
const MANIFEST = ".devdigest/agents/security-reviewer.yaml";
const SKILL = ".devdigest/skills/owasp.md";
const MEMORY = ".devdigest/memory.jsonl";
const RUNNER = ".devdigest/runner/index.js";
const EDITED = "name: my own workflow\non: pull_request\n";
const PR_URL = "https://github.com/acme/web/pull/7";

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "",
  provider: "openrouter",
  model: "openai/gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 3,
  skill_count: 1,
};

const repoRow = (id: string, name: string): Repo => ({
  id,
  workspace_id: "w1",
  owner: "acme",
  name,
  full_name: `acme/${name}`,
  default_branch: "main",
  clone_path: null,
  last_polled_at: null,
  created_by: null,
});
const REPOS = [repoRow("r-api", "api"), repoRow("r-web", "web")];

const installation = (over: Partial<CiInstallation> = {}): CiInstallation => ({
  id: "in1",
  agent_id: "ag1",
  repo: "acme/api",
  target_type: "gha",
  installed_at: "2026-12-20T10:00:00.000Z",
  state: "active",
  slug: "security-reviewer",
  agent_version: 3,
  workflow_version: 1,
  triggers: ["reopened"],
  post_as: "pr_comment",
  pr_url: null,
  outdated: false,
  last_run: null,
  ...over,
});

/** What the API would generate for a preview request, so a regeneration is visible in the text. */
const workflowFor = (input: { repo: string; post_as: string; triggers: string[] }) =>
  [
    `# ${input.repo} ${input.post_as}`,
    "on:",
    "  pull_request:",
    `    types: [${input.triggers.join(", ")}]`,
    "jobs:",
    "  review-security-reviewer:",
    "    runs-on: ubuntu-latest",
    "",
  ].join("\n");

const file = (path: string, contents: string | null, editable = false, size = contents?.length ?? 0) => ({
  path,
  contents,
  size,
  editable,
});

const previewFor = (body: any, over: Partial<CiPreview> = {}): CiPreview => ({
  slug: "security-reviewer",
  workflow_differs: false,
  files: [
    file(WORKFLOW, workflowFor(body), true),
    file(MANIFEST, "name: Security Reviewer\n"),
    file(SKILL, "# OWASP checks\n"),
    file(MEMORY, '{"note":"prefer zod"}\n'),
    file(RUNNER, null, false, 14_541),
  ],
  ...over,
});

interface Options {
  agent?: Agent;
  installations?: CiInstallation[];
  githubToken?: boolean;
  preview?: (call: FetchCall) => Response | Promise<Response>;
  exportCi?: (call: FetchCall) => Response | Promise<Response>;
}

const exported = (call: FetchCall, over: Record<string, unknown> = {}) =>
  jsonResponse({
    installation: installation({ repo: call.body.repo, state: "pending" }),
    files: [],
    pr_url: call.body.action === "open_pr" ? PR_URL : null,
    zip_base64: call.body.action === "files" ? btoa("PK-zip-bytes") : null,
    ...over,
  });

function setup(opts: Options = {}) {
  const calls = installFetch({
    "GET /repos": () => jsonResponse(REPOS),
    "GET /settings/secrets-status": () =>
      jsonResponse({ openai: false, anthropic: false, openrouter: true, github: opts.githubToken ?? true }),
    "POST /agents/ag1/ci/preview": opts.preview ?? ((call) => jsonResponse(previewFor(call.body))),
    "POST /agents/ag1/export-ci": opts.exportCi ?? ((call) => exported(call)),
  });
  const onClose = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const ui = () => (
    <QueryClientProvider client={qc}>
      <IntlWrapper>
        <RepoProvider>
          <ExportWizard agent={opts.agent ?? AGENT} installations={opts.installations ?? []} onClose={onClose} />
        </RepoProvider>
      </IntlWrapper>
    </QueryClientProvider>
  );
  const view = render(ui());
  return {
    onClose,
    rerender: () => view.rerender(ui()),
    previews: () => calls.filter((c) => c.path === "/agents/ag1/ci/preview").map((c) => c.body),
    exports: () => calls.filter((c) => c.path === "/agents/ag1/export-ci").map((c) => c.body),
  };
}

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const repoSelect = () => screen.getByRole("combobox");
const editor = () => screen.getByRole("textbox", { name: `Contents of ${WORKFLOW}` });
const checkbox = (event: string) => screen.getByRole("checkbox", { name: new RegExp(`^${event}`) });
const radio = (name: RegExp) => screen.getByRole("radio", { name });
const dialog = (name: string) => screen.getByRole("dialog", { name });
const stepText = (n: number) =>
  screen.getByText(`Step ${n} of 4: ${["Target", "Preview", "Configure", "Install"][n - 1]}`);

/** Waits until the repository is preselected and Continue can be used, then uses it. */
async function next(user: User) {
  await waitFor(() => expect(button("Continue")).toBeEnabled());
  await user.click(button("Continue"));
}

async function toPreview(user: User) {
  await next(user);
  await screen.findByRole("textbox", { name: `Contents of ${WORKFLOW}` });
}

async function replaceWorkflow(user: User, text: string) {
  await user.clear(editor());
  await user.paste(text);
}

beforeEach(() => {
  router.pathname = "/repos/r-web";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ExportWizard — happy path", () => {
  it("AC-001 AC-028 AC-029 AC-037: walks Target, Preview, Configure, Install and ends with the PR link, the secret to add and the setup docs", async () => {
    const user = userEvent.setup();
    const { exports, onClose } = setup();

    // The wizard opens at the first step.
    expect(stepText(1)).toBeInTheDocument();
    // The steps are listed in the order Target, Preview, Configure, Install.
    const labels = ["Target", "Preview", "Configure", "Install"].map((l) => screen.getByText(l));
    labels.slice(1).forEach((label, i) => {
      expect(labels[i]!.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    await toPreview(user);
    // Continue from Target leads to Preview.
    expect(stepText(2)).toBeInTheDocument();
    await next(user);
    // Then Configure.
    expect(stepText(3)).toBeInTheDocument();
    await next(user);
    // Then Install, the last step.
    expect(stepText(4)).toBeInTheDocument();
    // The setup instructions are linked from the Install step.
    expect(screen.getByRole("link", { name: "GitHub Action setup docs" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^https:\/\/github\.com\/.+\/docs\/export-to-ci\.md$/),
    );
    // With a GitHub token the PR delivery is offered and preselected.
    expect(radio(/Open a PR with these files/)).toBeChecked();

    await user.click(button("Install"));

    // An opened PR is linked from the Install step.
    expect(await screen.findByRole("link", { name: "View the pull request" })).toHaveAttribute("href", PR_URL);
    // The user is told which Actions secret to add, where, and in which repository.
    expect(
      screen.getByText(/Add OPENROUTER_API_KEY under Settings → Secrets and variables → Actions in acme\/web/),
    ).toBeInTheDocument();
    // The setup docs stay reachable after the install.
    expect(screen.getByRole("link", { name: "GitHub Action setup docs" })).toBeInTheDocument();
    // Unedited export: the chosen options only, no workflow text.
    expect(exports()).toEqual([
      {
        repo: "acme/web",
        post_as: "github_review",
        triggers: ["opened", "synchronize"],
        target: "gha",
        action: "open_pr",
      },
    ]);

    await user.click(button("Done"));
    // Done closes the wizard without a question.
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("ExportWizard — Target step", () => {
  it("AC-002 AC-003: offers GitHub Actions only, lists the imported repositories and preselects the current one", async () => {
    setup();

    // The currently selected repository (the second one, not merely the first) is preselected.
    await waitFor(() => expect(repoSelect()).toHaveValue("acme/web"));
    // Every imported repository is offered, and nothing else.
    expect(within(repoSelect()).getAllByRole("option").map((o) => o.textContent)).toEqual(["acme/api", "acme/web"]);
    // GitHub Actions is the target.
    expect(within(screen.getByRole("region", { name: "CI system" })).getByText("GitHub Actions")).toBeInTheDocument();
    // No other CI system is offered.
    expect(screen.queryByText(/CircleCI|Jenkins|Generic CLI/)).not.toBeInTheDocument();
    // There is no target choice to make.
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("AC-004: keeps Continue disabled until a target repository is selected", async () => {
    router.pathname = "/repos/not-imported";
    const user = userEvent.setup();
    setup();
    await screen.findByRole("option", { name: "acme/api" });

    // Nothing is preselected for a repository that is not imported.
    expect(repoSelect()).toHaveValue("");
    // Without a target there is no way forward.
    expect(button("Continue")).toBeDisabled();

    await user.selectOptions(repoSelect(), "acme/api");
    // Choosing one enables Continue.
    expect(button("Continue")).toBeEnabled();
  });

  it("AC-005: replaces Continue with an explanation and a Config tab link when the provider is not OpenRouter", async () => {
    const { previews } = setup({ agent: { ...AGENT, provider: "openai" } });
    await waitFor(() => expect(repoSelect()).toHaveValue("acme/web"));

    // Continue is replaced, not just disabled.
    expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
    // The reason names the agent's provider.
    expect(screen.getByRole("alert")).toHaveTextContent("this agent uses openai");
    // The way out is the agent's Config tab.
    expect(screen.getByRole("link", { name: "Open the Config tab" })).toHaveAttribute(
      "href",
      "/agents/ag1?tab=config",
    );
    // No bundle is generated for such an agent.
    expect(previews()).toEqual([]);
  });
});

describe("ExportWizard — Preview step", () => {
  it("AC-007 AC-008 AC-009 AC-010: lists every file, edits the workflow only, shows the runner by size and notes the unused memory file", async () => {
    const user = userEvent.setup();
    const { previews } = setup();
    await toPreview(user);

    // The preview is generated for the chosen repository with the default options.
    expect(previews()).toEqual([
      { repo: "acme/web", post_as: "github_review", triggers: ["opened", "synchronize"] },
    ]);
    // Every file of the bundle is listed by its path.
    for (const path of [WORKFLOW, MANIFEST, SKILL, MEMORY, RUNNER]) {
      expect(button(path)).toBeInTheDocument();
    }
    // The workflow is editable and holds the generated text.
    expect(editor()).toHaveValue(
      workflowFor({ repo: "acme/web", post_as: "github_review", triggers: ["opened", "synchronize"] }),
    );

    for (const path of [MANIFEST, SKILL, MEMORY, RUNNER]) {
      await user.click(button(path));
      // No other file offers an editor.
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      // Only the memory file carries the "not used yet" statement.
      expect(screen.queryAllByText("CI reviews do not use this file yet.")).toHaveLength(path === MEMORY ? 1 : 0);
    }

    // The runner (selected last) is shown by path (its button and heading) and size.
    expect(screen.getAllByText(RUNNER)).toHaveLength(2);
    // 14541 bytes read as 14.2 KB.
    expect(screen.getByText(/14\.2 KB/)).toBeInTheDocument();
  });

  it("AC-017: shows the parse error and keeps Continue disabled while the edited workflow is not valid YAML", async () => {
    const user = userEvent.setup();
    setup();
    await toPreview(user);

    await replaceWorkflow(user, "on: [pull_request");

    // The parser's reason is shown.
    expect(screen.getByRole("alert")).toHaveTextContent(/The workflow is not valid YAML: \S+/);
    // A broken workflow cannot go further.
    expect(button("Continue")).toBeDisabled();

    await replaceWorkflow(user, EDITED);
    // Fixing the YAML removes the error.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // And the way forward opens again.
    expect(button("Continue")).toBeEnabled();
  });

  it("AC-018: shows why the preview failed and generates it again on Retry", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const reason = "Runner bundle is not built. Run pnpm build in agent-runner/.";
    setup({
      preview: (call) =>
        ++attempts === 1
          ? jsonResponse({ error: { code: "runner_not_built", message: reason } }, 500)
          : jsonResponse(previewFor(call.body)),
    });
    await next(user);

    // The API's reason is shown as it came.
    expect(await screen.findByText(reason)).toBeInTheDocument();
    // Nothing to continue with.
    expect(button("Continue")).toBeDisabled();

    await user.click(button("Retry"));

    // The second attempt succeeds and shows the files.
    expect(await screen.findByRole("textbox", { name: `Contents of ${WORKFLOW}` })).toBeInTheDocument();
    // The error is gone.
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
  });

  it("AC-036: warns that the export replaces a workflow that differs from the last exported one", async () => {
    const user = userEvent.setup();
    setup({ preview: (call) => jsonResponse(previewFor(call.body, { workflow_differs: true })) });
    await toPreview(user);

    // The warning says the repository's workflow will be replaced.
    expect(screen.getByRole("alert")).toHaveTextContent("This export replaces it.");
  });

  it("AC-036: shows no replacement warning when the workflow does not differ", async () => {
    const user = userEvent.setup();
    setup();
    await toPreview(user);

    // Nothing to warn about.
    expect(screen.queryByText(/This export replaces it/)).not.toBeInTheDocument();
  });
});

describe("ExportWizard — Configure step", () => {
  async function toConfigure(user: User) {
    await toPreview(user);
    await next(user);
  }

  it("AC-011 AC-013 AC-014: offers the default events and publishing option and says what blocks a merge", async () => {
    const user = userEvent.setup();
    setup();
    await toConfigure(user);

    // opened and synchronize are preselected for a repository without an installation.
    expect(checkbox("opened")).toBeChecked();
    expect(checkbox("synchronize")).toBeChecked();
    // reopened is offered but not selected.
    expect(checkbox("reopened")).not.toBeChecked();
    // Exactly the three publishing options exist.
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    // GitHub review is the default.
    expect(radio(/^GitHub review/)).toBeChecked();
    // Blocking a merge needs the named check to be required in the repository.
    expect(
      screen.getByText(/check “DevDigest review \(security-reviewer\)” required in the repository's ruleset or branch protection/),
    ).toBeInTheDocument();

    await user.click(radio(/^PR comment/));
    // Choosing another option leaves exactly that one selected.
    expect(radio(/^PR comment/)).toBeChecked();
    expect(radio(/^GitHub review/)).not.toBeChecked();
    expect(radio(/^None \(exit code only\)/)).not.toBeChecked();
  });

  it("AC-011: uses the installation's stored events and publishing option for its repository, in the preview and the install", async () => {
    router.pathname = "/repos/r-api";
    const user = userEvent.setup();
    const { previews, exports } = setup({ installations: [installation()] });
    await toConfigure(user);

    // The stored event is the only one selected.
    expect(checkbox("reopened")).toBeChecked();
    expect(checkbox("opened")).not.toBeChecked();
    expect(checkbox("synchronize")).not.toBeChecked();
    // The stored publishing option is selected.
    expect(radio(/^PR comment/)).toBeChecked();
    // The preview was generated with the stored settings.
    expect(previews()).toEqual([{ repo: "acme/api", post_as: "pr_comment", triggers: ["reopened"] }]);

    await next(user);
    await user.click(button("Install"));
    await screen.findByRole("link", { name: "View the pull request" });
    // Installing without touching Configure keeps the stored settings.
    expect(exports()).toEqual([
      { repo: "acme/api", post_as: "pr_comment", triggers: ["reopened"], target: "gha", action: "open_pr" },
    ]);
  });

  it("AC-011: does not carry one repository's stored settings to a repository without an installation", async () => {
    router.pathname = "/repos/r-api";
    const user = userEvent.setup();
    const { previews } = setup({ installations: [installation()] });
    await waitFor(() => expect(repoSelect()).toHaveValue("acme/api"));
    await user.selectOptions(repoSelect(), "acme/web");
    await toConfigure(user);

    // acme/web has no installation, so it gets the defaults.
    expect(previews()).toEqual([
      { repo: "acme/web", post_as: "github_review", triggers: ["opened", "synchronize"] },
    ]);
    expect(checkbox("reopened")).not.toBeChecked();
  });

  it("AC-012: keeps Continue disabled while no event is selected", async () => {
    const user = userEvent.setup();
    const { previews } = setup();
    await toConfigure(user);

    await user.click(checkbox("opened"));
    await user.click(checkbox("synchronize"));

    // With no event there is no way forward.
    expect(button("Continue")).toBeDisabled();
    // The reason is stated.
    expect(screen.getByText("Choose at least one event.")).toBeInTheDocument();
    // The API is never asked for a workflow without events.
    expect(previews().every((body) => body.triggers.length > 0)).toBe(true);

    await user.click(checkbox("reopened"));
    // One event is enough.
    expect(button("Continue")).toBeEnabled();
  });

  it("AC-015: regenerates an unedited workflow with the changed option, without asking", async () => {
    const user = userEvent.setup();
    const { previews, exports } = setup();
    await toConfigure(user);

    await user.click(radio(/^None \(exit code only\)/));
    // No question for a workflow the user did not touch.
    expect(screen.queryByRole("dialog", { name: "Regenerate the workflow?" })).not.toBeInTheDocument();
    // A second preview is requested with the new option.
    await waitFor(() => expect(previews()).toHaveLength(2));
    expect(previews()[1]).toEqual({ repo: "acme/web", post_as: "none", triggers: ["opened", "synchronize"] });

    await user.click(button("Back"));
    // The Preview step shows the regenerated text.
    await waitFor(() =>
      expect(editor()).toHaveValue(
        workflowFor({ repo: "acme/web", post_as: "none", triggers: ["opened", "synchronize"] }),
      ),
    );

    await next(user);
    await next(user);
    await user.click(button("Install"));
    await screen.findByRole("link", { name: "View the pull request" });
    // The install carries the new option and no workflow text, since nothing was edited by hand.
    expect(exports()).toEqual([
      { repo: "acme/web", post_as: "none", triggers: ["opened", "synchronize"], target: "gha", action: "open_pr" },
    ]);
  });

  it("AC-016: asks on a changed option when the workflow was edited, and 'Keep my edits' drops the option", async () => {
    const user = userEvent.setup();
    const { previews, exports } = setup();
    await toPreview(user);
    await replaceWorkflow(user, EDITED);
    await next(user);

    await user.click(radio(/^PR comment/));
    // The user is asked before anything changes.
    expect(dialog("Regenerate the workflow?")).toBeInTheDocument();

    await user.click(button("Keep my edits"));
    // The question is answered and gone.
    expect(screen.queryByRole("dialog", { name: "Regenerate the workflow?" })).not.toBeInTheDocument();
    // The new option is not applied.
    expect(radio(/^GitHub review/)).toBeChecked();
    expect(radio(/^PR comment/)).not.toBeChecked();
    // Nothing was regenerated.
    expect(previews()).toHaveLength(1);

    await user.click(button("Back"));
    // The edited text is still there.
    expect(editor()).toHaveValue(EDITED);

    await next(user);
    await next(user);
    await user.click(button("Install"));
    await screen.findByRole("link", { name: "View the pull request" });
    // The edited workflow is sent with the old option.
    expect(exports()).toEqual([
      {
        repo: "acme/web",
        post_as: "github_review",
        triggers: ["opened", "synchronize"],
        target: "gha",
        action: "open_pr",
        workflow: EDITED,
      },
    ]);
  });

  it("AC-016: 'Regenerate the workflow' applies the changed event and discards the edits", async () => {
    const user = userEvent.setup();
    const { previews, exports } = setup();
    await toPreview(user);
    await replaceWorkflow(user, EDITED);
    await next(user);

    await user.click(checkbox("reopened"));
    // An event is a Configure option too, so the user is asked.
    const question = dialog("Regenerate the workflow?");
    await user.click(within(question).getByRole("button", { name: "Regenerate the workflow" }));

    // The option is applied.
    expect(checkbox("reopened")).toBeChecked();
    // The workflow is generated again with it.
    await waitFor(() => expect(previews()).toHaveLength(2));
    expect(previews()[1].triggers).toEqual(["opened", "synchronize", "reopened"]);

    await user.click(button("Back"));
    // The edits are gone: the generated text is shown.
    await waitFor(() =>
      expect(editor()).toHaveValue(
        workflowFor({ repo: "acme/web", post_as: "github_review", triggers: ["opened", "synchronize", "reopened"] }),
      ),
    );

    await next(user);
    await next(user);
    await user.click(button("Install"));
    await screen.findByRole("link", { name: "View the pull request" });
    // No discarded text reaches the API.
    expect(exports()).toEqual([
      {
        repo: "acme/web",
        post_as: "github_review",
        triggers: ["opened", "synchronize", "reopened"],
        target: "gha",
        action: "open_pr",
      },
    ]);
  });
});

describe("ExportWizard — an edited workflow stays with its repository", () => {
  async function editThenPickOtherRepo(user: User) {
    await toPreview(user);
    await replaceWorkflow(user, EDITED);
    await user.click(button("Back"));
    await user.selectOptions(repoSelect(), "acme/api");
  }

  async function install(user: User) {
    await toPreview(user);
    await next(user);
    await next(user);
    await user.click(button("Install"));
    await screen.findByRole("link", { name: "View the pull request" });
  }

  it("AC-016: keeping the edits after picking another repository leaves the repository as it was", async () => {
    const user = userEvent.setup();
    const { previews, exports } = setup();
    await editThenPickOtherRepo(user);

    await user.click(button("Keep my edits"));
    // The target is still the repository the text was written for.
    expect(repoSelect()).toHaveValue("acme/web");

    await install(user);
    // The edited text goes to that repository only.
    expect(exports()).toHaveLength(1);
    expect(exports()[0]).toMatchObject({ repo: "acme/web", workflow: EDITED });
    // The other repository was never even previewed.
    expect(previews().map((b) => b.repo)).not.toContain("acme/api");
  });

  it("AC-016: moving to another repository discards the edited workflow", async () => {
    const user = userEvent.setup();
    const { exports } = setup();
    await editThenPickOtherRepo(user);

    await user.click(
      within(dialog("Regenerate the workflow?")).getByRole("button", { name: "Regenerate the workflow" }),
    );
    // The new repository is selected.
    expect(repoSelect()).toHaveValue("acme/api");

    await install(user);
    // The install for the new repository carries no edited text.
    expect(exports()).toEqual([
      {
        repo: "acme/api",
        post_as: "github_review",
        triggers: ["opened", "synchronize"],
        target: "gha",
        action: "open_pr",
      },
    ]);
  });

  it("AC-016: the edit stays with its repository when the studio's current repository changes meanwhile", async () => {
    const user = userEvent.setup();
    const { exports, rerender } = setup();
    await toPreview(user);
    await replaceWorkflow(user, EDITED);

    router.pathname = "/repos/r-api";
    rerender();
    await next(user);
    await next(user);
    await user.click(button("Install"));
    await screen.findByRole("link", { name: "View the pull request" });

    // The preselection must not move the edited text to the newly current repository.
    expect(exports()).toHaveLength(1);
    expect(exports()[0]).toMatchObject({ repo: "acme/web", workflow: EDITED });
  });
});

describe("ExportWizard — closing", () => {
  it("AC-020: asks before discarding an edited workflow, on the close button and on Escape", async () => {
    const user = userEvent.setup();
    const { onClose } = setup();
    await toPreview(user);
    await replaceWorkflow(user, EDITED);

    await user.click(button("Close"));
    // The close button asks first.
    expect(dialog("Discard your workflow edits?")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(button("Keep editing"));
    // Staying keeps the text.
    expect(editor()).toHaveValue(EDITED);

    await user.keyboard("{Escape}");
    // Escape asks the same question.
    expect(dialog("Discard your workflow edits?")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    // Escape on the question only dismisses the question.
    expect(screen.queryByRole("dialog", { name: "Discard your workflow edits?" })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await user.keyboard("{Escape}");
    await user.click(button("Discard and close"));
    // Confirming closes the wizard.
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("AC-020 NFR-06: closes on Escape without a question when nothing was edited", async () => {
    const user = userEvent.setup();
    const { onClose } = setup();
    await toPreview(user);

    await user.keyboard("{Escape}");

    // Nothing would be lost, so the wizard just closes.
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Discard your workflow edits?" })).not.toBeInTheDocument();
  });

  it("NFR-06: is a named dialog that takes the focus, keeps Tab inside and states the step as text", async () => {
    const user = userEvent.setup();
    render(<button>Behind the wizard</button>);
    setup();
    await waitFor(() => expect(repoSelect()).toHaveValue("acme/web"));
    const wizard = dialog("Export to CI");

    // Focus is inside the dialog on open.
    expect(wizard).toContainElement(document.activeElement as HTMLElement);
    // More tabs than the step has controls never leave the dialog.
    for (let i = 0; i < 8; i++) {
      await user.tab();
      expect(wizard).toContainElement(document.activeElement as HTMLElement);
    }
    // The position is readable as text, not only as colour.
    expect(stepText(1)).toBeInTheDocument();
  });
});

describe("ExportWizard — Install step", () => {
  async function toInstall(user: User) {
    await toPreview(user);
    await next(user);
    await next(user);
  }

  it("AC-030: asks for no secret on any step", async () => {
    const user = userEvent.setup();
    setup();
    await waitFor(() => expect(repoSelect()).toHaveValue("acme/web"));
    /** Every free-text control on screen; password inputs have no ARIA role, so the DOM is read. */
    const textEntries = () =>
      [...document.querySelectorAll("input, textarea")]
        .filter((el) => !["radio", "checkbox"].includes(el.getAttribute("type") ?? ""))
        .map((el) => el.getAttribute("aria-label"));

    // Target takes no typed input.
    expect(textEntries()).toEqual([]);
    await toPreview(user);
    // Preview has the workflow editor only.
    expect(textEntries()).toEqual([`Contents of ${WORKFLOW}`]);
    await next(user);
    // Configure takes no typed input.
    expect(textEntries()).toEqual([]);
    await next(user);
    // Install takes no typed input.
    expect(textEntries()).toEqual([]);
    await user.click(button("Install"));
    await screen.findByRole("button", { name: "Done" });
    // Nor does the result, which only names the secret.
    expect(textEntries()).toEqual([]);
  });

  it("AC-035: keeps Install disabled while the install is in progress", async () => {
    const user = userEvent.setup();
    const gate = deferred<Response>();
    const { exports } = setup({ exportCi: () => gate.promise });
    await toInstall(user);

    await user.click(button("Install"));
    // The busy button cannot be used again.
    const busy = await screen.findByRole("button", { name: /Installing/ });
    expect(busy).toBeDisabled();
    await user.click(busy);
    // One install request only.
    expect(exports()).toHaveLength(1);

    gate.resolve(exported({ body: exports()[0] } as FetchCall));
    // The install finishes and the wizard shows the result.
    expect(await screen.findByRole("button", { name: "Done" })).toBeEnabled();
  });

  it("AC-031: 'Copy files as a zip' downloads the zip the API returned", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const blobs: Blob[] = [];
    const downloads: { name: string; href: string }[] = [];
    // jsdom has no object URLs; the two static methods are added and removed around the test.
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    const revoke = vi.fn();
    URL.createObjectURL = (blob) => {
      blobs.push(blob as Blob);
      return "blob:zip";
    };
    URL.revokeObjectURL = revoke;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      if (this.download) downloads.push({ name: this.download, href: this.href });
    });
    try {
      const { exports } = setup();
      await toInstall(user);
      await user.click(radio(/Copy files as a zip/));
      await user.click(button("Install"));
      await screen.findByRole("button", { name: "Done" });

      // The zip delivery is requested.
      expect(exports()).toEqual([
        {
          repo: "acme/web",
          post_as: "github_review",
          triggers: ["opened", "synchronize"],
          target: "gha",
          action: "files",
        },
      ]);
      // One .zip file is downloaded.
      expect(downloads).toEqual([{ name: expect.stringMatching(/\.zip$/), href: "blob:zip" }]);
      // Its bytes are exactly the ones the API sent.
      const bytes = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.readAsText(blobs[0]!);
      });
      expect(bytes).toBe("PK-zip-bytes");
      // There is no PR to link to.
      expect(screen.queryByRole("link", { name: "View the pull request" })).not.toBeInTheDocument();
      await vi.advanceTimersByTimeAsync(10_000);
      // The temporary object URL is released.
      expect(revoke).toHaveBeenCalledWith("blob:zip");
    } finally {
      URL.createObjectURL = original.create;
      URL.revokeObjectURL = original.revoke;
    }
  });

  it("AC-034: disables the PR option with a Settings link when no GitHub token is configured", async () => {
    const user = userEvent.setup();
    setup({ githubToken: false });
    await toInstall(user);

    // The PR option cannot be chosen.
    expect(radio(/Open a PR with these files/)).toBeDisabled();
    // The zip is what will be used.
    expect(radio(/Copy files as a zip/)).toBeChecked();
    // Settings is where the token is added.
    expect(screen.getByRole("link", { name: "Add one in Settings" })).toHaveAttribute("href", "/settings/api-keys");
  });

  it("AC-033: shows GitHub's reason when the install is rejected and keeps the wizard open for another try", async () => {
    const user = userEvent.setup();
    const reason = "GitHub rejected the commit: Resource not accessible by personal access token";
    const { onClose } = setup({
      exportCi: () => jsonResponse({ error: { code: "github_error", message: reason } }, 502),
    });
    await toInstall(user);

    await user.click(button("Install"));

    // The reason is shown to the user.
    expect(await screen.findByRole("alert")).toHaveTextContent(reason);
    // Nothing is reported as done, and Install can be used again.
    expect(screen.queryByRole("button", { name: "Done" })).not.toBeInTheDocument();
    expect(button("Install")).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("AC-028: does not render a PR address that is not on github.com as a link", async () => {
    const user = userEvent.setup();
    setup({ exportCi: (call) => exported(call, { pr_url: "https://github.com.evil.example/pull/7" }) });
    await toInstall(user);

    await user.click(button("Install"));
    await screen.findByRole("button", { name: "Done" });

    // Links go to https://github.com only (spec, Untrusted inputs).
    expect(screen.queryByRole("link", { name: "View the pull request" })).not.toBeInTheDocument();
  });
});
