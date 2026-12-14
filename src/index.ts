import { readFileSync } from "node:fs";
import { devWarnings, loadConfig, productionProblems } from "./config.js";
import { loadEnvFile } from "./env.js";
import { StreamingLlm } from "./llm.js";
import { createServer } from "./server.js";

loadEnvFile();
const config = loadConfig();

if (process.env.NODE_ENV === "production") {
  const problems = productionProblems(config);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`[yai] ${problem}`);
    process.exit(1);
  }
}

for (const warning of devWarnings(config)) console.warn(`[yai] ${warning}`);

const llm = new StreamingLlm({
  apiKey: config.nvidiaApiKey,
  model: config.nvidiaModel,
  baseUrl: config.nvidiaBaseUrl,
  temperature: config.temperature,
  maxTokens: config.maxTokens,
  reasoningEffort: config.reasoningEffort,
});

// Only the release builder writes this file. Development builds have no revision.
let revision: string | undefined;
try {
  const candidate = readFileSync(new URL("./REVISION", import.meta.url), "utf8").trim();
  if (/^[a-f0-9]{40}$/.test(candidate)) revision = candidate;
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}
const { server } = createServer({ config, llm, revision });

server.listen(config.port, config.host, () => {
  console.log(`[yai] listening on ${config.host}:${config.port}`);
  console.log(`[yai] model ${config.nvidiaModel}`);
  console.log("[yai] voice webhook POST /voice  websocket /ws  health GET /health");
});
