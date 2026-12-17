#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { createServer } from "./server.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const server = createServer(config);
  await server.connect(new StdioServerTransport());
  // stdout is the protocol channel; log only to stderr.
  console.error(`getopenhire-mcp ready (api: ${config.apiUrl})`);
}

main().catch((err) => {
  console.error(`getopenhire-mcp: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
