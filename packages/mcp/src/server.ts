import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { OpenHireClient } from "./client.js";
import type { Config } from "./config.js";
import { registerTools } from "./tools.js";

export function createServer(config: Config, fetchImpl?: typeof fetch): McpServer {
  const server = new McpServer({ name: "@getopenhire/mcp", version: "0.1.0" });
  registerTools(server, new OpenHireClient(config, fetchImpl));
  return server;
}
