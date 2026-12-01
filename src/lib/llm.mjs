// One client for every provider. Picks provider + model per task from config.models.
import { cfg, PROVIDERS, env } from "./config.mjs";

let spentUsd = 0; // only known for providers that return usage cost; kept for logging
export const costSoFar = () => spentUsd;

function renderPrompt(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? ""));
}

// Pull the first JSON object out of a model reply (models sometimes wrap it in prose or ```json fences).
export function extractJSON(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{"), end = body.lastIndexOf("}");
  if (start < 0 || end < 0) throw new Error("model did not return JSON: " + text.slice(0, 200));
  return JSON.parse(body.slice(start, end + 1));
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
