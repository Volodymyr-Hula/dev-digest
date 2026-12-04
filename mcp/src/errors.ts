import { DevDigestApiError } from './api.js';

/** A domain error whose message is already written for the model. */
export class ToolFailure extends Error {}

export function toolError(text: string) {
  return { isError: true as const, content: [{ type: 'text' as const, text }] };
}

/** `extraText` adds a hint block after the JSON one. */
export function toolOk<T extends Record<string, unknown>>(obj: T, extraText?: string) {
  return {
    structuredContent: obj,
    content: [
      { type: 'text' as const, text: JSON.stringify(obj) },
      ...(extraText ? [{ type: 'text' as const, text: extraText }] : []),
    ],
  };
}

export function mapError(err: unknown, apiUrl: string): string {
  if (err instanceof ToolFailure) return err.message;
  if (err instanceof DevDigestApiError) {
    switch (err.kind) {
      case 'unreachable':
        return `Cannot reach the DevDigest API at ${apiUrl} (${err.message}). Start the stack with ./scripts/dev.sh and retry.`;
      case 'bad_response':
        return `Unexpected response from ${err.route} (HTTP ${err.status ?? '?'}): ${err.message}`;
      case 'http':
        if (err.status === 429) {
          return "DevDigest's rate limit was hit (10 review starts per minute). Wait about a minute before retrying.";
        }
        return `DevDigest API ${err.route} failed with HTTP ${err.status}: ${err.message}`;
    }
  }
  return err instanceof Error ? err.message : String(err);
}
