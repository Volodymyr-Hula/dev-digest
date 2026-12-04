import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { DevDigestApi } from './api.js';
import { registerTools, type ToolOptions } from './tools.js';

/** Shown to the model at connect time; with tool search it is the main routing signal. */
export const INSTRUCTIONS =
  'DevDigest is the user\'s local AI pull-request reviewer: use these tools to run a DevDigest reviewer agent on a PR, ' +
  'read its grounded findings and verdict, get a repo\'s accepted coding conventions, ' +
  'or map a PR\'s blast radius (changed symbols, their callers, affected endpoints and crons). ' +
  'Report what DevDigest returned; never substitute your own guesses for its findings.';

export function createServer(api: DevDigestApi, opts?: ToolOptions): McpServer {
  const server = new McpServer({ name: 'devdigest', version: '0.1.0' }, { instructions: INSTRUCTIONS });
  registerTools(server, api, opts);
  return server;
}
