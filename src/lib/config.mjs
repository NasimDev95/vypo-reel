// Loads config.json and .env (local dev). In GitHub Actions, secrets arrive as env vars.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const DATA = join(ROOT, "data");
export const DOCS = join(ROOT, "docs");
mkdirSync(join(DATA, "runs"), { recursive: true });

const envFile = join(ROOT, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

let _cfg;
export function cfg() {
  if (!_cfg) _cfg = JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8"));
  return _cfg;
}

// Each provider speaks the OpenAI chat-completions format, so one client covers all five.
// keyEnv = the GitHub Secret / env var that holds the key.
export const PROVIDERS = {
  openai:     { base: "https://api.openai.com/v1", keyEnv: "OPENAI_API_KEY" },
  nvidia:     { base: "https://integrate.api.nvidia.com/v1", keyEnv: "NVIDIA_API_KEY" },
  openrouter: { base: "https://openrouter.ai/api/v1", keyEnv: "OPENROUTER_API_KEY" },
  google:     { base: "https://generativelanguage.googleapis.com/v1beta/openai", keyEnv: "GOOGLE_API_KEY" },
  grok:       { base: "https://api.x.ai/v1", keyEnv: "XAI_API_KEY" },
};

export const has = (name) => !!process.env[name];
export const env = (name) => process.env[name] || "";

// Small file helpers used by every step.
export function readJSON(path, fallback) {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback;
}
export function writeJSON(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2));
}
