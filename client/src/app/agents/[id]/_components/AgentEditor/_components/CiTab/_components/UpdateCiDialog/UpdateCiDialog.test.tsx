import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CiInstallation } from "@devdigest/shared";
import { IntlWrapper } from "@/test/intl";
import { ciAgent, ciInstallation } from "@/test/ci-fixtures";
import { deferred, installFetch, jsonResponse, type FetchCall, type Handler } from "@/test/project-context";
import { UpdateCiDialog } from "./UpdateCiDialog";

/** "Update CI config" dialog. Only `fetch` is faked. */

const apiRepo = ciInstallation({
  id: "i1",
  repo: "acme/api",
  outdated: true,
  triggers: ["opened", "reopened"],
  post_as: "none",
});
const webRepo = ciInstallation({
  id: "i2",
  repo: "acme/web",
  outdated: true,
  triggers: ["synchronize"],
  post_as: "pr_comment",
});
const infraRepo = ciInstallation({ id: "i3", repo: "acme/infra", outdated: false });

const exported = (installation: CiInstallation, prUrl: string) =>
  jsonResponse({ installation, files: [], pr_url: prUrl, zip_base64: null });
const refused = (message: string) => jsonResponse({ error: { code: "conflict", message } }, 409);

function renderDialog(installations: CiInstallation[], exportHandler: Handler) {
  const calls = installFetch({
    "POST /agents/a1/export-ci": exportHandler,
    "GET /settings/secrets-status": () => jsonResponse({ github: true }),
  });
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <IntlWrapper>
        <UpdateCiDialog agent={ciAgent()} installations={installations} onClose={onClose} />
      </IntlWrapper>
    </QueryClientProvider>,
  );
  return { calls, onClose };
}

const exports = (calls: FetchCall[]) => calls.filter((c) => c.method === "POST");
const box = (repo: string) => screen.getByRole("checkbox", { name: repo });
const itemOf = (repo: string) => screen.getByText(repo).closest("li") as HTMLElement;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("UpdateCiDialog", () => {
  it("AC-096: lists every installation with the outdated ones preselected, and nothing selected cannot be confirmed", async () => {
    const user = userEvent.setup();
    const { calls } = renderDialog([apiRepo, webRepo, infraRepo], () => refused("unused"));

    // Outdated ones are checked, the up-to-date one is not.
    expect(box("acme/api")).toBeChecked();
    expect(box("acme/web")).toBeChecked();
    expect(box("acme/infra")).not.toBeChecked();
    // The difference is written out.
    expect(within(itemOf("acme/api")).getByText("Outdated")).toBeInTheDocument();
    expect(within(itemOf("acme/infra")).getByText("Up to date")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update 2 repositories" })).toBeEnabled();

    // With nothing selected the update cannot be started.
    await user.click(box("acme/api"));
    await user.click(box("acme/web"));
    expect(screen.getByRole("button", { name: "Update 0 repositories" })).toBeDisabled();
    expect(exports(calls)).toHaveLength(0);
  });

  it("AC-097: sends each selected repository its stored events and publishing option, and nothing for the others", async () => {
    const user = userEvent.setup();
    const { calls } = renderDialog([apiRepo, webRepo, infraRepo], ({ body }) =>
      exported(apiRepo, `https://github.com/${body.repo}/pull/1`),
    );

    await user.click(screen.getByRole("button", { name: "Update 2 repositories" }));
    await waitFor(() => expect(screen.getAllByText("Updated")).toHaveLength(2));

    // One request per selected repository, each with its own stored settings and no edited workflow.
    expect(exports(calls).map((c) => c.body)).toEqual([
      { repo: "acme/api", triggers: ["opened", "reopened"], post_as: "none", action: "open_pr" },
      { repo: "acme/web", triggers: ["synchronize"], post_as: "pr_comment", action: "open_pr" },
    ]);
  });

  it("AC-097: an up-to-date repository the user adds is updated, and an unchecked one is not", async () => {
    const user = userEvent.setup();
    const { calls } = renderDialog([apiRepo, infraRepo], () => exported(infraRepo, "https://github.com/acme/infra/pull/2"));

    await user.click(box("acme/api"));
    await user.click(box("acme/infra"));
    await user.click(screen.getByRole("button", { name: "Update 1 repository" }));
    await screen.findByText("Updated");

    // Only the chosen one.
    expect(exports(calls).map((c) => c.body.repo)).toEqual(["acme/infra"]);
  });

  it("AC-098: when one of two fails, each repository shows its own outcome and the other is still updated", async () => {
    const user = userEvent.setup();
    const held = deferred<Response>();
    const { calls, onClose } = renderDialog([apiRepo, webRepo], ({ body }) =>
      body.repo === "acme/api" ? held.promise : exported(webRepo, "https://github.com/acme/web/pull/9"),
    );

    await user.click(screen.getByRole("button", { name: "Update 2 repositories" }));
    // While it runs, the dialog cannot be dismissed.
    expect(await within(itemOf("acme/web")).findByText("Waiting")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    held.resolve(refused("Branch is protected"));

    // The failure sits with its repository, the success with the other, with its PR link.
    expect(await within(itemOf("acme/api")).findByText("Failed: Branch is protected")).toBeInTheDocument();
    expect(await within(itemOf("acme/web")).findByText("Updated")).toBeInTheDocument();
    expect(within(itemOf("acme/web")).getByRole("link", { name: "View the pull request" })).toHaveAttribute(
      "href",
      "https://github.com/acme/web/pull/9",
    );
    expect(within(itemOf("acme/api")).queryByRole("link")).not.toBeInTheDocument();
    expect(exports(calls)).toHaveLength(2);
  });

  it("EC-14: a refused update after a provider change shows the reason for each repository", async () => {
    const user = userEvent.setup();
    renderDialog([apiRepo, webRepo], () => refused("CI reviews need an OpenRouter agent"));

    await user.click(screen.getByRole("button", { name: "Update 2 repositories" }));

    // Both are refused and say why; none claims to be updated and no PR is offered.
    await waitFor(() =>
      expect(screen.getAllByText("Failed: CI reviews need an OpenRouter agent")).toHaveLength(2),
    );
    expect(screen.queryByText("Updated")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View the pull request" })).not.toBeInTheDocument();
  });

  it("AC-098: a pull request URL outside https://github.com is not rendered as a link", async () => {
    const user = userEvent.setup();
    renderDialog([apiRepo, webRepo], ({ body }) =>
      exported(apiRepo, body.repo === "acme/api" ? "javascript:alert(1)" : "https://github.com.evil.example/pull/1"),
    );

    await user.click(screen.getByRole("button", { name: "Update 2 repositories" }));
    await waitFor(() => expect(screen.getAllByText("Updated")).toHaveLength(2));

    // The outcome is reported without any link.
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
