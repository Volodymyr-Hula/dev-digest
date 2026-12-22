/** What may be logged or stored about a failed query. */
export interface SafeDbError {
  name: string;
  message: string;
  code?: string;
  constraint?: string;
  stack?: string;
}

/**
 * Drizzle's query error holds the SQL and every bound parameter in its message, so a failed write
 * of a diff or a prompt would put that text in the log. Returns the driver's reason only, or null
 * when `err` is not a query error. Matched by shape: the class may come from another copy.
 */
export function safeDbError(err: unknown): SafeDbError | null {
  if (!(err instanceof Error) || !('query' in err) || !('params' in err)) return null;
  const cause = err.cause as
    | { message?: string; code?: string; constraint_name?: string; stack?: string }
    | undefined;
  return {
    name: 'DatabaseError',
    message: cause?.message ?? 'Database query failed',
    code: cause?.code,
    constraint: cause?.constraint_name,
    stack: cause?.stack,
  };
}
