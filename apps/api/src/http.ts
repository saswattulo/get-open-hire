import type { Context } from 'hono';

export function errorBody(code: string, message: string, extra?: Record<string, unknown>) {
  return { error: { code, message, ...extra } };
}

export type ReadJson = { ok: true; body: unknown } | { ok: false; res: Response };

/** Read a JSON body with a byte cap. An empty body is returned as `undefined` when allowEmpty is set. */
export async function readJsonBody(
  c: Context,
  maxBytes: number,
  opts: { allowEmpty?: boolean } = {},
): Promise<ReadJson> {
  const text = await c.req.text();
  if (text.length > maxBytes) {
    return { ok: false, res: c.json(errorBody('payload_too_large', `body exceeds ${maxBytes} bytes`), 413) };
  }
  if (opts.allowEmpty && text.trim() === '') return { ok: true, body: undefined };
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, res: c.json(errorBody('invalid_json', 'body is not valid JSON'), 400) };
  }
}
