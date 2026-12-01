// Shared helpers for the web UI. Runs in the browser; talks to the GitHub REST API with the owner's token.
// The token lives only in this browser's localStorage. It is never written to the repo.
export const KEYS = {
  "AI providers": [
    ["OPENAI_API_KEY", "OpenAI"], ["NVIDIA_API_KEY", "NVIDIA NIM"], ["OPENROUTER_API_KEY", "OpenRouter"],
    ["GOOGLE_API_KEY", "Google AI Studio"], ["XAI_API_KEY", "Grok (xAI)"],
  ],
  "Search": [["BRAVE_SEARCH_KEY", "Brave Search (fact-check)"]],
  "YouTube": [
    ["YOUTUBE_API_KEY", "YouTube Data API key (research, analytics)"], ["YT_CLIENT_ID", "YouTube OAuth client ID"],
    ["YT_CLIENT_SECRET", "YouTube OAuth client secret"], ["YT_REFRESH_TOKEN", "YouTube refresh token (upload)"],
  ],
  "Instagram": [["IG_ACCESS_TOKEN", "Instagram Graph access token"], ["IG_USER_ID", "Instagram user ID"]],
  "Telegram": [["TELEGRAM_BOT_TOKEN", "Telegram bot token"], ["TELEGRAM_CHAT_ID", "Telegram chat ID (tumhara)"]],
};
export const TASKS = ["hooks", "strategy", "script", "factcheck", "caption", "reply", "lesson"];
export const PROVIDERS = ["openai", "nvidia", "openrouter", "google", "grok"];

const saved = () => JSON.parse(localStorage.getItem("vca") || "{}");
export const setConn = (c) => localStorage.setItem("vca", JSON.stringify({ ...saved(), ...c }));
export const getConn = () => saved();

export async function gh(path, { method = "GET", body } = {}) {
  const c = getConn();
  if (!c.token || !c.repo) throw new Error("GitHub connection set karo (Step 1)");
  const res = await fetch(`https://api.github.com/repos/${c.repo}${path ? "/" + path : ""}`, {
    method,
    headers: { Authorization: "Bearer " + c.token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status}: ${j.message || "GitHub error"}`);
  return j;
}

const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
const unb64 = (s) => decodeURIComponent(escape(atob(s.replace(/\n/g, ""))));
export const readRepoFile = async (path) => { const f = await gh("contents/" + path); return { sha: f.sha, text: unb64(f.content) }; };
export const writeRepoFile = (path, text, sha, message) =>
  gh("contents/" + path, { method: "PUT", body: { message, content: b64(text), sha } });

let sodiumReady;
async function sodium() {
  if (!sodiumReady) {
    sodiumReady = import("https://cdn.jsdelivr.net/npm/libsodium-wrappers@0.7.15/+esm").then(async (m) => { await m.default.ready; return m.default; });
  }
  return sodiumReady;
}

// GitHub Actions secrets must be encrypted with the repo's public key (libsodium sealed box).
export async function saveSecret(name, value) {
  const { key_id, key } = await gh("actions/secrets/public-key");
  const s = await sodium();
  const sealed = s.crypto_box_seal(value, s.from_base64(key, s.base64_variants.ORIGINAL));
  await gh(`actions/secrets/${name}`, { method: "PUT", body: { encrypted_value: s.to_base64(sealed, s.base64_variants.ORIGINAL), key_id } });
}

export const listSecretNames = async () => (await gh("actions/secrets?per_page=100")).secrets.map((x) => x.name);
export const deleteSecret = (name) => gh(`actions/secrets/${name}`, { method: "DELETE" });
export const runAgent = (command) => gh("actions/workflows/agent.yml/dispatches", { method: "POST", body: { ref: "main", inputs: { command } } });
