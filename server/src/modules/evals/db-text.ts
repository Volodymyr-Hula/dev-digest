const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Text PostgreSQL accepts in `text` and `jsonb`: no NUL, and half a surrogate pair (a model can
 * return one, a cut can make one) becomes the replacement character.
 */
export const dbText = (s: string): string =>
  s.replaceAll('\u0000', '').replace(LONE_SURROGATE, '\uFFFD');
