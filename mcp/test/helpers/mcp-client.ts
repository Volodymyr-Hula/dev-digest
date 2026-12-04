import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { RequestOptions } from '@modelcontextprotocol/sdk/shared/protocol.js';
import { DevDigestApi } from '../../src/api.js';
import { createServer } from '../../src/server.js';
import type { ToolOptions } from '../../src/tools.js';
import { FAKE_BASE_URL, type FakeApi } from './fake-api.js';

export interface ToolResult {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content: { type: string; text: string }[];
}

/** Wires the real MCP server to an in-memory MCP client over a fake API. No real waiting by default. */
export async function connect(fake: FakeApi, opts: ToolOptions = {}) {
  const api = new DevDigestApi(FAKE_BASE_URL, fake.fetch);
  const server = createServer(api, { sleep: async () => {}, ...opts });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return {
    client,
    api,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

export async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
  options?: RequestOptions,
): Promise<ToolResult> {
  return (await client.callTool({ name, arguments: args }, undefined, options)) as unknown as ToolResult;
}

/** A clock that advances `stepMs` on every read. */
export function steppingClock(stepMs: number): () => number {
  let t = 0;
  return () => {
    const v = t;
    t += stepMs;
    return v;
  };
}

export const text = (r: ToolResult): string => r.content.map((c) => c.text).join('\n');
