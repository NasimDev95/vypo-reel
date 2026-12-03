// One client for every provider. Picks provider + model per task from config.models.
import { cfg, PROVIDERS, env } from "./config.mjs";

let spentUsd = 0; // only known for providers that return usage cost; kept for logging
export const costSoFar = () => spentUsd;

function renderPrompt(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? ""));
}

// Balanced top-level {...} blocks in a string (quotes and escapes respected).
function topLevelObjects(s) {
  const out = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === "{") { if (depth === 0) start = i; depth++; }
    else if (ch === "}" && depth > 0) {
      depth--;
      if (depth === 0 && start >= 0) { out.push(s.slice(start, i + 1)); start = -1; }
    }
  }
  return out;
}

// Pull the JSON object out of a model reply. Handles <think> blocks (reasoning models),
// ```json fences, prose before/after, and replies with several {...} blocks: the last valid one wins
// (reasoning models put the final answer at the end).
export function extractJSON(text) {
  const raw = String(text ?? "");
  const s = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<think>[\s\S]*$/i, "");
  const fenced = [...s.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
  const objs = [];
  for (const block of [...fenced, s]) objs.push(...topLevelObjects(block));
  for (let i = objs.length - 1; i >= 0; i--) {
    try { return JSON.parse(objs[i]); } catch { /* try an earlier block */ }
  }
  throw new Error("model did not return valid JSON: " + raw.slice(0, 200));
}

// task: key in config.models ("script", "factcheck", ...). Returns parsed JSON when expectJSON, else text.
export async function ask(task, { system = "You are a sharp short-form video strategist. Be concrete.", user, expectJSON = true, retries = 2 }) {
  const m = cfg().models[task];
  if (!m) throw new Error(`no model configured for task "${task}"`);
  const p = PROVIDERS[m.provider];
  if (!p) throw new Error(`unknown provider "${m.provider}" for task "${task}"`);
  const key = env(p.keyEnv);
  if (!key) throw new Error(`${p.keyEnv} missing (add it in Settings)`);

  const body = {
    model: m.model,
    temperature: 0.7,
    messages: [
      { role: "system", content: system + (expectJSON ? "\nReply with ONLY one valid JSON object, no prose." : "") },
      { role: "user", content: user },
    ],
  };
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(p.base + "/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(`${m.provider} ${res.status}: ${j.error?.message || JSON.stringify(j).slice(0, 200)}`);
      const text = j.choices?.[0]?.message?.content ?? "";
      return expectJSON ? extractJSON(text) : text.trim();
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export { renderPrompt };
