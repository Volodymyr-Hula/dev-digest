import { describe, it, expect } from "vitest";
import { makeCaller, makeImpact } from "@/test/blast";
import { edgePath, hasCallerNodes, layoutGraph, truncateLabel } from "./helpers";

describe("layoutGraph", () => {
  const downstream = [
    makeImpact({
      symbol: "verifyJwt",
      file: "src/auth/jwt.ts",
      callers: [
        makeCaller({ name: "login", file: "src/routes/login.ts", line: 10 }),
        makeCaller({ name: "refresh", file: "src/routes/refresh.ts", line: 20 }),
      ],
      endpoints_affected: ["POST /login"],
      crons_affected: ["0 * * * *"],
    }),
  ];

  it("places symbols, callers and endpoint/cron targets in three left-to-right columns", () => {
    const layout = layoutGraph(downstream);
    const columnOf = (kind: string) => [...new Set(layout.nodes.filter((n) => n.kind === kind).map((n) => n.column))];
    expect(columnOf("symbol")).toEqual([0]);
    expect(columnOf("caller")).toEqual([1]);
    expect(columnOf("endpoint")).toEqual([2]);
    expect(columnOf("cron")).toEqual([2]);

    const x = (kind: string) => layout.nodes.find((n) => n.kind === kind)!.x;
    expect(x("symbol")).toBeLessThan(x("caller"));
    expect(x("caller")).toBeLessThan(x("endpoint"));
    expect(x("endpoint")).toBe(x("cron"));
    // Nodes of one column are stacked, never overlapping.
    const callers = layout.nodes.filter((n) => n.kind === "caller");
    expect(callers[1]!.y).toBeGreaterThanOrEqual(callers[0]!.y + callers[0]!.height);
  });

  it("draws symbol->caller and caller->target edges as cubic beziers (M ... C ...)", () => {
    const layout = layoutGraph(downstream);
    // 2 symbol->caller + (2 callers x 2 targets) caller->endpoint/cron.
    expect(layout.edges).toHaveLength(6);
    for (const e of layout.edges) {
      expect(e.d.startsWith("M")).toBe(true);
      expect(e.d).toContain("C");
    }
  });

  it("dedupes a shared caller, endpoint and symbol across downstream entries (no duplicate nodes or edges)", () => {
    const shared = makeCaller({ name: "login", file: "src/routes/login.ts", line: 10 });
    const layout = layoutGraph([
      makeImpact({ symbol: "a", file: "src/a.ts", callers: [shared], endpoints_affected: ["GET /x"] }),
      makeImpact({ symbol: "b", file: "src/b.ts", callers: [shared], endpoints_affected: ["GET /x"] }),
      // Same symbol twice: still one node.
      makeImpact({ symbol: "a", file: "src/a.ts", callers: [shared], endpoints_affected: ["GET /x"] }),
    ]);
    expect(layout.nodes.filter((n) => n.kind === "caller")).toHaveLength(1);
    expect(layout.nodes.filter((n) => n.kind === "endpoint")).toHaveLength(1);
    expect(layout.nodes.filter((n) => n.kind === "symbol")).toHaveLength(2);
    // a->login, b->login, login->GET /x
    expect(layout.edges).toHaveLength(3);
    expect(new Set(layout.edges.map((e) => e.id)).size).toBe(layout.edges.length);
  });

  it("keeps same-named symbols from two files as separate nodes", () => {
    const layout = layoutGraph([
      makeImpact({ symbol: "init", file: "src/a.ts", callers: [] }),
      makeImpact({ symbol: "init", file: "src/b.ts", callers: [] }),
    ]);
    expect(layout.nodes.filter((n) => n.kind === "symbol")).toHaveLength(2);
  });

  it("truncates a long label but keeps the full text in fullLabel", () => {
    const longName = "createReallyLongNamedFactoryForSessionTokensAndRefreshCookies";
    const layout = layoutGraph([makeImpact({ callers: [makeCaller({ name: longName })] })]);
    const node = layout.nodes.find((n) => n.kind === "caller")!;
    expect(node.fullLabel).toBe(longName);
    expect(node.label.endsWith("…")).toBe(true);
    expect(node.label.length).toBeLessThan(longName.length);
  });

  it("links a symbol without callers directly to its endpoints so they are not orphaned", () => {
    const layout = layoutGraph([makeImpact({ callers: [], endpoints_affected: ["GET /health"] })]);
    expect(layout.edges).toHaveLength(1);
    expect(layout.edges[0]!.from.startsWith("symbol:")).toBe(true);
    expect(layout.edges[0]!.to).toBe("endpoint:GET /health");
    expect(hasCallerNodes(layout)).toBe(false);
  });

  it("an empty downstream has no nodes, no edges and no caller nodes", () => {
    const layout = layoutGraph([]);
    expect(layout.nodes).toEqual([]);
    expect(layout.edges).toEqual([]);
    expect(hasCallerNodes(layout)).toBe(false);
  });

  it("hasCallerNodes is true once any caller exists", () => {
    expect(hasCallerNodes(layoutGraph(downstream))).toBe(true);
  });
});

describe("layoutGraph edge attribution", () => {
  const SYMBOL = "symbol:src/auth/jwt.ts|verifyJwt";
  const login = "caller:src/routes/login.ts|login";
  const refresh = "caller:src/routes/refresh.ts|refresh";
  const loginCaller = { name: "login", file: "src/routes/login.ts", line: 10 };
  const refreshCaller = { name: "refresh", file: "src/routes/refresh.ts", line: 20 };

  /** `from>to` ids of the edges that end in an endpoint/cron node, sorted. */
  const targetEdges = (layout: ReturnType<typeof layoutGraph>) =>
    layout.edges
      .filter((e) => e.to.startsWith("endpoint:") || e.to.startsWith("cron:"))
      .map((e) => `${e.from}>${e.to}`)
      .sort();

  it("links each endpoint only from the caller that carries it (one caller->endpoint edge per caller)", () => {
    const layout = layoutGraph([
      makeImpact({
        callers: [
          makeCaller({ ...loginCaller, endpoints: ["POST /login"] }),
          makeCaller({ ...refreshCaller, endpoints: ["POST /refresh"] }),
        ],
        endpoints_affected: ["POST /login", "POST /refresh"],
      }),
    ]);

    expect(targetEdges(layout)).toEqual([`${login}>endpoint:POST /login`, `${refresh}>endpoint:POST /refresh`]);
    // symbol->caller edges are unchanged: 2 + 2 caller->endpoint.
    expect(layout.edges).toHaveLength(4);
  });

  it("links a label carried by several callers from each of them, and attributes crons per caller too", () => {
    const layout = layoutGraph([
      makeImpact({
        callers: [
          makeCaller({ ...loginCaller, endpoints: ["GET /shared"], crons: ["job:nightly"] }),
          makeCaller({ ...refreshCaller, endpoints: ["GET /shared"] }),
        ],
        endpoints_affected: ["GET /shared"],
        crons_affected: ["job:nightly"],
      }),
    ]);

    expect(targetEdges(layout)).toEqual([
      `${login}>cron:job:nightly`,
      `${login}>endpoint:GET /shared`,
      `${refresh}>endpoint:GET /shared`,
    ]);
  });

  it("a caller that carries nothing gets no target edge once another caller of the symbol carries facts", () => {
    const layout = layoutGraph([
      makeImpact({
        callers: [makeCaller({ ...loginCaller, endpoints: ["POST /login"] }), makeCaller(refreshCaller)],
        endpoints_affected: ["POST /login"],
      }),
    ]);

    expect(targetEdges(layout)).toEqual([`${login}>endpoint:POST /login`]);
  });

  it("links a symbol-level label that no caller carries from the symbol, so it is not orphaned", () => {
    const layout = layoutGraph([
      makeImpact({
        callers: [makeCaller({ ...loginCaller, endpoints: ["POST /login"] }), makeCaller(refreshCaller)],
        endpoints_affected: ["POST /login", "GET /unclaimed"],
        crons_affected: ["job:unclaimed"],
      }),
    ]);

    expect(targetEdges(layout)).toEqual(
      [
        `${SYMBOL}>cron:job:unclaimed`,
        `${SYMBOL}>endpoint:GET /unclaimed`,
        `${login}>endpoint:POST /login`,
      ].sort(),
    );
    // every endpoint/cron node has at least one incoming edge
    for (const n of layout.nodes.filter((n) => n.kind === "endpoint" || n.kind === "cron")) {
      expect(layout.edges.some((e) => e.to === n.id)).toBe(true);
    }
  });

  it("legacy payload (no caller carries endpoints/crons): every caller links to every endpoint and cron", () => {
    const layout = layoutGraph([
      makeImpact({
        callers: [makeCaller(loginCaller), makeCaller(refreshCaller)],
        endpoints_affected: ["POST /login", "POST /refresh"],
        crons_affected: ["job:nightly"],
      }),
    ]);

    expect(targetEdges(layout)).toEqual([
      `${login}>cron:job:nightly`,
      `${login}>endpoint:POST /login`,
      `${login}>endpoint:POST /refresh`,
      `${refresh}>cron:job:nightly`,
      `${refresh}>endpoint:POST /login`,
      `${refresh}>endpoint:POST /refresh`,
    ]);
    expect(layout.edges.some((e) => e.from === SYMBOL && !e.to.startsWith("caller:"))).toBe(false);
  });

  it("decides per symbol: a legacy symbol fans out while a per-caller symbol next to it does not", () => {
    const layout = layoutGraph([
      makeImpact({
        symbol: "legacySym",
        file: "src/legacy.ts",
        callers: [makeCaller(loginCaller), makeCaller(refreshCaller)],
        endpoints_affected: ["GET /legacy"],
      }),
      makeImpact({
        symbol: "preciseSym",
        file: "src/precise.ts",
        callers: [
          makeCaller({ name: "a", file: "src/a.ts", endpoints: ["GET /precise"] }),
          makeCaller({ name: "b", file: "src/b.ts", endpoints: [] }),
        ],
        endpoints_affected: ["GET /precise"],
      }),
    ]);

    expect(targetEdges(layout)).toEqual(
      [
        `${login}>endpoint:GET /legacy`,
        `${refresh}>endpoint:GET /legacy`,
        "caller:src/a.ts|a>endpoint:GET /precise",
      ].sort(),
    );
  });
});

describe("truncateLabel", () => {
  it("returns the text unchanged when it fits", () => {
    expect(truncateLabel("abc", 3)).toBe("abc");
    expect(truncateLabel("abc", 10)).toBe("abc");
  });

  it("cuts to exactly maxChars characters ending with an ellipsis", () => {
    const out = truncateLabel("abcdefghij", 5);
    expect(out).toBe("abcd…");
    expect(out).toHaveLength(5);
  });

  it("handles degenerate widths", () => {
    expect(truncateLabel("abc", 0)).toBe("");
    expect(truncateLabel("abc", 1)).toBe("…");
  });
});

describe("edgePath", () => {
  it("starts at the source point and ends at the target point with one cubic segment", () => {
    const d = edgePath(10, 20, 110, 80);
    expect(d.startsWith("M 10 20")).toBe(true);
    expect(d).toContain(" C ");
    expect(d.endsWith("110 80")).toBe(true);
  });
});
