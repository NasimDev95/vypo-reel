// YouTube Data API v3. Public reads use YOUTUBE_API_KEY. Upload/comment writes use an OAuth refresh token.
import { readFileSync, statSync } from "node:fs";
import { env, has } from "./config.mjs";

const API = "https://www.googleapis.com/youtube/v3";
export const hasKey = () => has("YOUTUBE_API_KEY");
export const hasOAuth = () => has("YT_CLIENT_ID") && has("YT_CLIENT_SECRET") && has("YT_REFRESH_TOKEN");

async function get(path, params) {
  const u = new URL(API + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("key", env("YOUTUBE_API_KEY"));
  const res = await fetch(u);
  const j = await res.json();
  if (!res.ok) throw new Error(`YouTube ${path}: ${j.error?.message || res.status}`);
  return j;
}

const secs = (iso) => {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || [];
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
};

export async function videoStats(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const j = await get("/videos", { part: "snippet,statistics,contentDetails", id: ids.slice(i, i + 50).join(",") });
    for (const v of j.items) out.push({
      id: v.id, title: v.snippet.title, channel: v.snippet.channelTitle, published: v.snippet.publishedAt,
      seconds: secs(v.contentDetails.duration), views: +v.statistics.viewCount || 0,
    });
  }
  return out;
}

// Shorts-style search results for a query, with stats attached.
export async function searchShorts(query, max = 25) {
  const j = await get("/search", { part: "id", q: query + " shorts", type: "video", videoDuration: "short", maxResults: Math.min(max, 50), order: "viewCount" });
  return videoStats(j.items.map((i) => i.id.videoId).filter(Boolean));
}

// Public comments on one video (API key is enough for reading).
export async function topComments(videoId, max = 20) {
  const j = await get("/commentThreads", { part: "snippet", videoId, maxResults: Math.min(max, 100), order: "relevance" });
  return j.items.map((t) => ({ id: t.id, author: t.snippet.topLevelComment.snippet.authorDisplayName, text: t.snippet.topLevelComment.snippet.textOriginal }));
}

// ---- OAuth (writes). The refresh token is created once, outside this repo (see README). ----
let cachedToken = null;
async function accessToken() {
  if (cachedToken && cachedToken.exp > Date.now() + 60e3) return cachedToken.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env("YT_CLIENT_ID"), client_secret: env("YT_CLIENT_SECRET"), refresh_token: env("YT_REFRESH_TOKEN"), grant_type: "refresh_token" }),
  });
  const j = await res.json();
  if (!j.access_token) throw new Error("YouTube token refresh failed: " + JSON.stringify(j));
  cachedToken = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

// Resumable upload. publishAt schedules it. Unverified API projects force private, so check Studio.
export async function upload(file, { title, description, tags, publishAt, madeForKids = false }) {
  const meta = {
    snippet: { title, description, tags, categoryId: "28" },
    status: { privacyStatus: "private", publishAt, selfDeclaredMadeForKids: madeForKids },
  };
  const size = statSync(file).size;
  const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: { Authorization: "Bearer " + (await accessToken()), "Content-Type": "application/json", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": String(size) },
    body: JSON.stringify(meta),
  });
  if (!init.ok) throw new Error("YouTube upload init: " + (await init.text()));
  const put = await fetch(init.headers.get("location"), { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: readFileSync(file) });
  const j = await put.json();
  if (!put.ok) throw new Error("YouTube upload: " + JSON.stringify(j.error || j));
  return j.id;
}

export async function postComment(parentId, text) {
  const res = await fetch(API + "/comments?part=snippet", {
    method: "POST",
    headers: { Authorization: "Bearer " + (await accessToken()), "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { parentId, textOriginal: text } }),
  });
  if (!res.ok) throw new Error("YouTube reply: " + (await res.text()));
}
