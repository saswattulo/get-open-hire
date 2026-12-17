import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiError, type OpenHireClient } from "./client.js";
import type { PushResponse, PushRowResult } from "./types.js";

export const MAX_BATCH = 100;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    const retry = err.retryAfter ? ` Retry after ${err.retryAfter}s.` : "";
    return `${err.message}.${retry}`.replace(/\.\./g, ".");
  }
  return err instanceof Error ? err.message : String(err);
}

const jobSchema = z.object({
  title: z.string().describe("Job title. Required."),
  company_name: z.string().describe("Employer name. Required."),
  apply_url: z.string().describe("https URL where the candidate applies. Required."),
  description: z.string().optional(),
  location_text: z.string().optional(),
  country_code: z.string().optional().describe("ISO 3166-1 alpha-2, e.g. IN"),
  city: z.string().optional(),
  remote_type: z.string().optional().describe("onsite, hybrid or remote"),
  employment_type: z.string().optional().describe("e.g. full_time"),
  seniority: z.string().optional(),
  skills: z.array(z.string()).optional(),
  salary_min: z.number().optional(),
  salary_max: z.number().optional(),
  salary_currency: z.string().optional(),
  salary_period: z.string().optional(),
  posted_at: z.string().optional().describe("ISO 8601"),
  valid_through: z.string().optional().describe("ISO 8601"),
  source_url: z.string().optional().describe("Where you found the job"),
  raw: z.record(z.string(), z.unknown()).optional(),
});

const checkSchema = z.object({
  title: z.string(),
  company_name: z.string(),
  city: z.string().optional(),
});

/** Push in chunks of MAX_BATCH. A failed chunk marks only its own rows as errors. */
export async function pushJobs(client: OpenHireClient, jobs: unknown[]): Promise<ToolResult> {
  const results: (PushRowResult | { index: number; status: "error"; message: string })[] = [];
  let anyChunkOk = false;
  for (let start = 0; start < jobs.length; start += MAX_BATCH) {
    const chunk = jobs.slice(start, start + MAX_BATCH);
    try {
      const res = await client.request<PushResponse>("POST", "/v1/jobs", { jobs: chunk });
      anyChunkOk = true;
      for (const r of res.results) results.push({ ...r, index: r.index + start });
    } catch (err) {
      const message = errorText(err);
      for (let i = 0; i < chunk.length; i++) results.push({ index: start + i, status: "error", message });
    }
  }
  const count = (s: string) => results.filter((r) => r.status === s).length;
  const summary =
    `${jobs.length} job(s): ${count("created")} created, ${count("duplicate")} duplicate, ` +
    `${count("rejected")} rejected, ${count("error")} not sent (request failed). ` +
    `Rejected rows list the fields to fix. Do not retry rows that are created or duplicate.`;
  const text = `${summary}\n${JSON.stringify({ results }, null, 2)}`;
  return anyChunkOk ? ok(text) : fail(text);
}

export function registerTools(server: McpServer, client: OpenHireClient): void {
  server.registerTool(
    "push_jobs",
    {
      description:
        "Submit job postings to Get Open Hire. Required per job: title, company_name, apply_url. " +
        "Never invent fields you do not have; omit them. For large batches call check_duplicate first. " +
        "Returns a per-row status: created, duplicate or rejected (with errors).",
      inputSchema: { jobs: z.array(jobSchema).min(1).describe("Jobs to submit. Batches over 100 are split automatically.") },
    },
    async ({ jobs }) => pushJobs(client, jobs),
  );

  server.registerTool(
    "check_duplicate",
    {
      description:
        "Check which jobs already exist, without writing anything. Call this before push_jobs for large batches. " +
        "Needs title and company_name per job; city is optional.",
      inputSchema: { jobs: z.array(checkSchema).min(1).max(MAX_BATCH) },
    },
    async ({ jobs }) => {
      try {
        const res = await client.request<unknown>("POST", "/v1/jobs/check", { jobs });
        return ok(JSON.stringify(res, null, 2));
      } catch (err) {
        return fail(errorText(err));
      }
    },
  );

  server.registerTool(
    "search_jobs",
    {
      description: "Search jobs already in Get Open Hire, so you do not push ones that exist. Read only.",
      inputSchema: {
        q: z.string().describe("Search text, e.g. 'ai engineer'"),
        location: z.string().optional(),
        remote: z.boolean().optional().describe("true for remote jobs only"),
        limit: z.number().int().min(1).max(100).optional().describe("Max results to return"),
      },
    },
    async ({ q, location, remote, limit }) => {
      const params = new URLSearchParams({ q });
      if (location) params.set("location", location);
      if (remote !== undefined) params.set("remote", String(remote));
      try {
        const res = await client.request<unknown>("GET", `/v1/search?${params}`);
        return ok(JSON.stringify(limitResults(res, limit), null, 2));
      } catch (err) {
        return fail(errorText(err));
      }
    },
  );

  server.registerTool(
    "mark_job_expired",
    {
      description:
        "Mark a job as expired (it is hidden or demoted, never deleted). Use only when you know the posting is closed. " +
        "Needs the job_id returned by push_jobs or search_jobs.",
      inputSchema: {
        job_id: z.string().min(1),
        reason: z.string().optional().describe("Short reason, e.g. 'apply page returns 404'"),
      },
    },
    async ({ job_id, reason }) => {
      try {
        const res = await client.request<unknown>(
          "POST",
          `/v1/jobs/${encodeURIComponent(job_id)}/expire`,
          reason ? { reason } : {},
        );
        return ok(JSON.stringify(res ?? { ok: true }, null, 2));
      } catch (err) {
        return fail(errorText(err));
      }
    },
  );
}

/** The search endpoint has no limit param in the contract, so trim client side when a list is returned. */
function limitResults(res: unknown, limit?: number): unknown {
  if (!limit || typeof res !== "object" || res === null) return res;
  const obj = res as Record<string, unknown>;
  for (const key of ["results", "jobs"]) {
    const list = obj[key];
    if (Array.isArray(list)) return { ...obj, [key]: list.slice(0, limit) };
  }
  return res;
}
