// Web search for fact-checking. Brave Search API (free tier has a monthly quota; check the dashboard).
import { env, has } from "./config.mjs";

export const hasSearch = () => has("BRAVE_SEARCH_KEY");

export async function webSearch(query, count = 5) {
  if (!hasSearch()) return [];
  const url = new URL("https://api.search.brave.com/res/v1/web/search");
  url.searchParams.set("q", query);
  url.searchParams.set("count", String(count));
  const res = await fetch(url, { headers: { Accept: "application/json", "X-Subscription-Token": env("BRAVE_SEARCH_KEY") } });
  if (!res.ok) throw new Error("brave search " + res.status);
  const j = await res.json();
  return (j.web?.results || []).map((r) => ({ title: r.title, url: r.url, snippet: r.description || "" }));
}
