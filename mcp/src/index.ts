import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DevDigestApi, resolveApiUrl } from './api.js';
import { createServer } from './server.js';

// stdout is the MCP channel: log only to stderr.
let apiUrl: string;
try {
  apiUrl = resolveApiUrl(process.env.DEVDIGEST_API_URL);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
const api = new DevDigestApi(apiUrl);
const runTimeoutMs = Number(process.env.DEVDIGEST_RUN_TIMEOUT_MS) || undefined;
await createServer(api, runTimeoutMs ? { runTimeoutMs } : {}).connect(new StdioServerTransport());
console.error(`devdigest MCP server ready (API ${api.baseUrl})`);
