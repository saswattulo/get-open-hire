import type { Config } from "./config.js";

/** Error from the Ingest API. Message never includes the API key. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly retryAfter?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type FetchLike = typeof fetch;

const TIMEOUT_MS = 30_000;

export class OpenHireClient {
  constructor(
    private readonly config: Config,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.config.apiKey}`,
      Accept: "application/json",
      "User-Agent": "getopenhire-mcp",
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.config.apiUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new ApiError(0, `Could not reach the Open Hire API: ${reason}`);
    }

    const text = await res.text();
    if (!res.ok) {
      throw new ApiError(res.status, describeFailure(res.status, text), res.headers.get("Retry-After") ?? undefined);
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ApiError(res.status, "The Open Hire API returned a non-JSON response");
    }
  }
}

function describeFailure(status: number, text: string): string {
  let detail = "";
  try {
    const parsed = JSON.parse(text) as { error?: unknown; message?: unknown };
    const msg = parsed.error ?? parsed.message;
    if (typeof msg === "string") detail = msg;
    else if (msg !== undefined) detail = JSON.stringify(msg);
  } catch {
    detail = text.slice(0, 200);
  }
  const meaning: Record<number, string> = {
    400: "Invalid JSON or schema",
    401: "Missing or bad API key (check OPENHIRE_API_KEY)",
    403: "Key lacks the required scope, or the source is inactive",
    404: "Not found",
    413: "Batch too large (max 100 jobs per request)",
    429: "Rate limited",
  };
  const base = meaning[status] ?? `Request failed with HTTP ${status}`;
  return detail ? `${base}: ${detail}` : base;
}
