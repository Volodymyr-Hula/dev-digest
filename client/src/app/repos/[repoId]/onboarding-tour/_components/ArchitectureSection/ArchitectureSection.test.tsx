import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

// mermaid does not run in jsdom: stub the library (the boundary), keep the real MermaidDiagram.
const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  parse: vi.fn(),
  render: vi.fn(),
}));
vi.mock("mermaid", () => ({ default: mermaid }));

import { ArchitectureSection } from "./ArchitectureSection";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const SUMMARY = "The API is a **Fastify** app; start it with `pnpm dev`.";
const DIAGRAM = "flowchart TD\n  A[Client] --> B[API]";

describe("ArchitectureSection", () => {
  it("renders the summary as Markdown with a code chip, then the validated diagram below it (AC-040, AC-041)", async () => {
    mermaid.parse.mockResolvedValue(true);
    mermaid.render.mockResolvedValue({ svg: '<svg data-testid="diagram"><title>x</title></svg>' });
    render(<ArchitectureSection summary={SUMMARY} diagram={DIAGRAM} />);

    expect(screen.getByText("pnpm dev").tagName).toBe("CODE");
    const svg = await screen.findByTestId("diagram");
    expect(mermaid.parse).toHaveBeenCalledWith(DIAGRAM, { suppressErrors: true });
    // the diagram comes after the summary in the document
    const summary = screen.getByText("Fastify");
    expect(summary.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // the diagram is an image whose text alternative is the summary
    expect(screen.getByRole("img")).toHaveAccessibleName(/start it with/);
  });

  it("renders just the summary, no diagram area, when there is no diagram (AC-042)", () => {
    render(<ArchitectureSection summary={SUMMARY} diagram={null} />);
    expect(screen.getByText("pnpm dev")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
    expect(mermaid.parse).not.toHaveBeenCalled();
  });

  it("renders no diagram area when the Mermaid validator rejects the diagram (AC-042, EC-07)", async () => {
    mermaid.parse.mockResolvedValue(false);
    render(<ArchitectureSection summary={SUMMARY} diagram={DIAGRAM} />);

    await waitFor(() => expect(mermaid.parse).toHaveBeenCalled());
    expect(mermaid.render).not.toHaveBeenCalled();
    expect(screen.getByText("pnpm dev")).toBeInTheDocument();
    // an empty role=img left behind would announce a picture that is not there
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("renders no diagram area when the text is not a diagram at all (AC-042)", async () => {
    render(<ArchitectureSection summary={SUMMARY} diagram={"not a diagram, just prose"} />);
    await waitFor(() => expect(screen.queryByRole("img")).toBeNull());
    expect(mermaid.parse).not.toHaveBeenCalled();
  });
});
