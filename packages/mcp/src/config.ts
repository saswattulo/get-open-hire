export interface Config {
  apiUrl: string;
  apiKey: string;
}

/** Read config from env. Throws a plain message that does not include the key. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiUrl = env.OPENHIRE_API_URL?.trim();
  const apiKey = env.OPENHIRE_API_KEY?.trim();
  const missing = [!apiUrl && "OPENHIRE_API_URL", !apiKey && "OPENHIRE_API_KEY"].filter(Boolean);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variable(s): ${missing.join(", ")}`);
  }
  try {
    new URL(apiUrl!);
  } catch {
    throw new Error("OPENHIRE_API_URL is not a valid URL");
  }
  return { apiUrl: apiUrl!.replace(/\/+$/, ""), apiKey: apiKey! };
}
