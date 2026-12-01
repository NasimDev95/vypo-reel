// Instagram Reels via the Graph API. Needs a Business/Creator account, a Meta app, and a PUBLIC video URL.
// We serve the video from raw.githubusercontent.com, which only works if the repo is public (see README).
import { env, has } from "./config.mjs";

export const hasInstagram = () => has("IG_ACCESS_TOKEN") && has("IG_USER_ID");
const G = "https://graph.facebook.com/v21.0";

async function graph(path, params, method = "POST") {
  const all = { ...params, access_token: env("IG_ACCESS_TOKEN") };
  let res;
  if (method === "GET") {
    const u = new URL(`${G}/${path}`);
    for (const [k, v] of Object.entries(all)) u.searchParams.set(k, v);
    res = await fetch(u);
  } else {
    res = await fetch(`${G}/${path}`, { method, body: new URLSearchParams(all) });
  }
  const j = await res.json();
  if (!res.ok || j.error) throw new Error("Instagram " + path + ": " + (j.error?.message || res.status));
  return j;
}

export async function publishReel(videoUrl, caption) {
  const container = await graph(`${env("IG_USER_ID")}/media`, { media_type: "REELS", video_url: videoUrl, caption });
  for (let i = 0; i < 30; i++) { // wait until Meta finishes processing
    const s = await graph(container.id, { fields: "status_code" }, "GET");
    if (s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR") throw new Error("Instagram processing failed");
    await new Promise((r) => setTimeout(r, 10000));
  }
  const pub = await graph(`${env("IG_USER_ID")}/media_publish`, { creation_id: container.id });
  return pub.id;
}
