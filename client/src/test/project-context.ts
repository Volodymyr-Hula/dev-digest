/* Shared fixtures + an in-memory `fetch` for the project-context UI tests
   (picker, agent / skill Context tabs). `fetch` is the only boundary mocked, so
   the real query hooks, optimistic updates and rollbacks run. */
import { vi } from "vitest";
import type { ProjectDoc, ProjectDocList } from "@devdigest/shared";

export function makeDoc(path: string, tokens = 100, type: ProjectDoc["type"] = "docs"): ProjectDoc {
  return { path, type, tokens };
}

export function makeDocList(docs: ProjectDoc[], over: Partial<ProjectDocList> = {}): ProjectDocList {
  return { docs, globs: ["**/{specs,docs,insights}/**/*.md"], truncated: false, ...over };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export function apiError(status = 500): Response {
  return jsonResponse({ error: { code: "internal", message: "boom" } }, status);
}

export interface FetchCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
}

export type Handler = (call: FetchCall) => Response | Promise<Response>;

/** Routes are keyed `"<METHOD> <pathname>"`; anything else answers 404. Returns the call log. */
export function installFetch(routes: Record<string, Handler>): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const call: FetchCall = {
        method: init?.method ?? "GET",
        path: url.pathname,
        query: url.searchParams,
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      const handler = routes[`${call.method} ${call.path}`];
      return handler ? handler(call) : jsonResponse({ error: { code: "not_found", message: call.path } }, 404);
    }),
  );
  return calls;
}

/** A promise settled from the test, to hold a request in flight. */
export function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
