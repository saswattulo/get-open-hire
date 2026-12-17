import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { createServer } from "../src/server.js";

const config = { apiUrl: "https://api.test", apiKey: "goh_live_secret" };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

async function connect(fetchMock: typeof fetch) {
  const server = createServer(config, fetchMock);
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const text = (r: any) => r.content[0].text as string;
const job = (n: number) => ({ title: `Job ${n}`, company_name: "Acme", apply_url: "https://acme.ai/j" + n });

describe("config", () => {
  it("requires both env vars and strips trailing slash", () => {
    expect(() => loadConfig({})).toThrow(/OPENHIRE_API_URL, OPENHIRE_API_KEY/);
    expect(loadConfig({ OPENHIRE_API_URL: "https://x.dev/", OPENHIRE_API_KEY: "k" }).apiUrl).toBe("https://x.dev");
    expect(() => loadConfig({ OPENHIRE_API_URL: "nope", OPENHIRE_API_KEY: "k" })).toThrow(/valid URL/);
  });
});

describe("tool list", () => {
  it("exposes the four tools", async () => {
    const client = await connect(vi.fn() as any);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["check_duplicate", "mark_job_expired", "push_jobs", "search_jobs"]);
  });
});

describe("push_jobs", () => {
  it("sends bearer auth and returns per-row results", async () => {
    const fetchMock = vi.fn(async () =>
      json({
        results: [
          { index: 0, status: "created", job_id: "1", slug: "a" },
          { index: 1, status: "duplicate", job_id: "2", slug: "b" },
          { index: 2, status: "rejected", errors: [{ field: "apply_url", message: "must be https url" }] },
        ],
      }),
    );
    const client = await connect(fetchMock as any);
    const res = await client.callTool({ name: "push_jobs", arguments: { jobs: [job(0), job(1), job(2)] } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/jobs");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer goh_live_secret");
    expect(res.isError).toBeFalsy();
    expect(text(res)).toContain("1 created, 1 duplicate, 1 rejected, 0 not sent");
    expect(text(res)).toContain("must be https url");
  });

  it("splits batches over 100 and keeps global row indexes", async () => {
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      const jobs = JSON.parse(init.body as string).jobs as unknown[];
      return json({ results: jobs.map((_, index) => ({ index, status: "created", job_id: String(index) })) });
    });
    const client = await connect(fetchMock as any);
    const jobs = Array.from({ length: 250 }, (_, i) => job(i));
    const res = await client.callTool({ name: "push_jobs", arguments: { jobs } });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const parsed = JSON.parse(text(res).split("\n").slice(1).join("\n"));
    expect(parsed.results).toHaveLength(250);
    expect(parsed.results[249].index).toBe(249);
  });

  it("marks only the failed chunk as not sent", async () => {
    let call = 0;
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      const jobs = JSON.parse(init.body as string).jobs as unknown[];
      if (++call === 2) return json({ error: "boom" }, 429, { "Retry-After": "30" });
      return json({ results: jobs.map((_, index) => ({ index, status: "created", job_id: "x" })) });
    });
    const client = await connect(fetchMock as any);
    const res = await client.callTool({ name: "push_jobs", arguments: { jobs: Array.from({ length: 150 }, (_, i) => job(i)) } });
    expect(res.isError).toBeFalsy();
    expect(text(res)).toContain("100 created, 0 duplicate, 0 rejected, 50 not sent");
    expect(text(res)).toContain("Retry after 30s");
  });

  it("is an error when every request fails, and never leaks the key", async () => {
    const fetchMock = vi.fn(async () => json({ error: "bad key" }, 401));
    const client = await connect(fetchMock as any);
    const res = await client.callTool({ name: "push_jobs", arguments: { jobs: [job(0)] } });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain("Missing or bad API key");
    expect(text(res)).not.toContain("goh_live_secret");
  });

  it("rejects a job missing required fields before calling the API", async () => {
    const fetchMock = vi.fn();
    const client = await connect(fetchMock as any);
    const res = await client.callTool({ name: "push_jobs", arguments: { jobs: [{ title: "x" }] } });
    expect(res.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("check_duplicate", () => {
  it("posts to /v1/jobs/check and passes the response through", async () => {
    const body = { results: [{ index: 0, duplicate: true }] };
    const fetchMock = vi.fn(async () => json(body));
    const client = await connect(fetchMock as any);
    const res = await client.callTool({ name: "check_duplicate", arguments: { jobs: [{ title: "A", company_name: "B", city: "C" }] } });
    expect((fetchMock.mock.calls[0] as any)[0]).toBe("https://api.test/v1/jobs/check");
    expect(JSON.parse(text(res))).toEqual(body);
  });

  it("reports network failure as a tool error", async () => {
    const client = await connect((async () => { throw new Error("ECONNREFUSED"); }) as any);
    const res = await client.callTool({ name: "check_duplicate", arguments: { jobs: [{ title: "A", company_name: "B" }] } });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain("ECONNREFUSED");
  });
});

describe("search_jobs", () => {
  it("builds the query string and applies limit", async () => {
    const fetchMock = vi.fn(async () => json({ results: [{ slug: "a" }, { slug: "b" }, { slug: "c" }] }));
    const client = await connect(fetchMock as any);
    const res = await client.callTool({ name: "search_jobs", arguments: { q: "ai engineer", location: "Bengaluru", remote: true, limit: 2 } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("GET");
    const u = new URL(url);
    expect(u.pathname).toBe("/v1/search");
    expect(u.searchParams.get("q")).toBe("ai engineer");
    expect(u.searchParams.get("location")).toBe("Bengaluru");
    expect(u.searchParams.get("remote")).toBe("true");
    expect(JSON.parse(text(res)).results).toHaveLength(2);
  });
});

describe("mark_job_expired", () => {
  it("posts to the expire endpoint with an encoded id and reason", async () => {
    const fetchMock = vi.fn(async () => json({ status: "expired" }));
    const client = await connect(fetchMock as any);
    const res = await client.callTool({ name: "mark_job_expired", arguments: { job_id: "a/b", reason: "404" } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/v1/jobs/a%2Fb/expire");
    expect(JSON.parse(init.body as string)).toEqual({ reason: "404" });
    expect(res.isError).toBeFalsy();
  });

  it("surfaces 403 scope errors", async () => {
    const client = await connect((async () => json({ error: "read key" }, 403)) as any);
    const res = await client.callTool({ name: "mark_job_expired", arguments: { job_id: "1" } });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain("lacks the required scope");
  });
});
