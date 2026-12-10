import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { TourMarkdown } from "./TourMarkdown";

afterEach(cleanup);

/** The summary is LLM output built from untrusted repo text: AC-040, AC-101, AC-102. */
describe("TourMarkdown", () => {
  it("renders inline code as a code chip and prose as text (AC-040)", () => {
    render(<TourMarkdown>{"Start the API with `pnpm dev` and open **the studio**."}</TourMarkdown>);
    const chip = screen.getByText("pnpm dev");
    expect(chip.tagName).toBe("CODE");
    expect(screen.getByText("the studio").tagName).toBe("STRONG");
  });

  it("never renders raw HTML: <img onerror> and <script> produce no elements (AC-101)", () => {
    const { container } = render(
      <TourMarkdown>{'Hello <img src=x onerror="alert(1)"> world\n\n<script>alert(2)</script>\n\n<b onclick="x()">bold</b>'}</TourMarkdown>,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("[onerror]")).toBeNull();
    expect(container.querySelector("[onclick]")).toBeNull();
    expect(screen.getByText(/Hello/)).toBeInTheDocument();
  });

  it("does not load a Markdown image either: only its alt text stays", () => {
    const { container } = render(<TourMarkdown>{"![architecture sketch](https://evil.tld/leak?q=1)"}</TourMarkdown>);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("architecture sketch")).toBeInTheDocument();
  });

  it("keeps http(s) links as links that open in a new tab without opener", () => {
    render(<TourMarkdown>{"See [the docs](https://example.com/docs) and [plain](http://example.com)."}</TourMarkdown>);
    const link = screen.getByRole("link", { name: "the docs" });
    expect(link).toHaveAttribute("href", "https://example.com/docs");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByRole("link", { name: "plain" })).toHaveAttribute("href", "http://example.com");
  });

  it("renders a link with any other scheme as plain text, no anchor (AC-102)", () => {
    const { container } = render(
      <TourMarkdown>{"[click me](javascript:alert(1)) [data](data:text/html,x) [mail](mailto:a@b.c) [ftp](ftp://h/f)"}</TourMarkdown>,
    );
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toContain("click me");
    expect(container.textContent).toContain("data");
    expect(container.textContent).toContain("mail");
    expect(container.textContent).toContain("ftp");
  });
});
