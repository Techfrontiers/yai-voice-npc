import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Apply KEY=value lines. Existing variables win, so a shell export or a
 * systemd EnvironmentFile is not overwritten by a local file.
 */
export function applyEnvText(text: string, env: NodeJS.ProcessEnv = process.env): void {
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2) {
      const quote = value[0];
      if ((quote === '"' || quote === "'") && value.endsWith(quote)) {
        value = value.slice(1, -1);
      }
    }
    if (env[key] === undefined) env[key] = value;
  }
}

/** Read `.env` from the working directory. A missing file is fine. */
export function loadEnvFile(file = resolve(process.cwd(), ".env")): void {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
  applyEnvText(text);
}
