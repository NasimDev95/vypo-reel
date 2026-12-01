// 10. APPROVAL, 11. PUBLISH, 12. REPLY, 13. ANALYTICS + LEARN.
import { cfg, env, DATA, writeJSON } from "../lib/config.mjs";
import { ask } from "../lib/llm.mjs";
import { prompt } from "../lib/prompt.mjs";
import * as tg from "../lib/telegram.mjs";
import * as yt from "../lib/youtube.mjs";
import * as ig from "../lib/instagram.mjs";
import { contentMap, lessons, posted, replyDrafts, hookBank } from "../lib/store.mjs";
import { join } from "node:path";

// ---- 10. approval: send to Telegram and mark the episode pending ----
export async function askForApproval(s) {
  const text = `Aaj ka reel ready hai: ${s.meta.title}\nPost: ${cfg().publish.postTime} IST\nHook: ${s.script.lines[0]}\nFact check: ${s.factcheck?.pass ? "pass" : "major flags nahi"}`;
  await tg.askApproval(s.episode, { text, videoPath: s.videoFile });
  writeJSON(join(DATA, "approvals", s.episode + ".json"), {
    episode: s.episode, status: "pending", asked: new Date().toISOString(),
    meta: { title: s.meta.title, description: s.meta.description, tags: s.meta.tags, caption: s.meta.caption, topic: s.topic.topic,
      hook: s.script.lines[0], hookType: s.script.hookType, style: s.style.name, videoFile: s.videoFile },
  });
  s.note("approval: sent, waiting for your tap");
}

// Next free day at postTime IST (UTC+5:30), never before publish.notBefore, one video per day.
export function nextPostAt() {
  const [h, m] = cfg().publish.postTime.split(":").map(Number);
  const hh = String(h).padStart(2, "0"), mm = String(m).padStart(2, "0");
  const nb = cfg().publish.notBefore;
  const startDay = nb && nb > new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) ? nb : new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  let d = new Date(`${startDay}T${hh}:${mm}:00+05:30`);
  while (d.getTime() < Date.now() + 30 * 60e3) d = new Date(d.getTime() + 864e5);
  const taken = new Set(posted.get().map((p) => p.postAt?.slice(0, 10)));
  while (taken.has(new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10))) d = new Date(d.getTime() + 864e5);
  return d.toISOString();
}

// ---- 11. publish an approved episode ----
export async function publishEpisode(ep, meta) {
  const dir = join(DATA, "videos"), file = join(dir, ep + ".mp4");
  const row = { episode: ep, title: meta.title, topic: meta.topic, hook: meta.hook, hookType: meta.hookType, style: meta.style, postAt: nextPostAt() };
  const errors = [];
  if (cfg().publish.platforms.includes("youtube") && yt.hasOAuth()) {
    try { row.ytId = await yt.upload(file, { title: meta.title, description: meta.description, tags: meta.tags, publishAt: row.postAt, madeForKids: cfg().publish.madeForKids }); }
    catch (e) { errors.push("youtube: " + e.message); }
  }
  if (cfg().publish.platforms.includes("instagram") && ig.hasInstagram()) {
    try {
      const repo = env("GITHUB_REPOSITORY"), ref = env("GITHUB_REF_NAME") || "main";
      const url = `https://raw.githubusercontent.com/${repo}/${ref}/data/videos/${ep}.mp4`;
      row.igId = await ig.publishReel(url, meta.caption);
    } catch (e) { errors.push("instagram: " + e.message); }
  }
  if (!row.ytId && !row.igId) throw new Error("nothing published: " + (errors.join(" | ") || "no platform keys set"));
  posted.set([...posted.get(), row]);
  const map = contentMap.get();
  const m = map.find((x) => x.status === "today" && (x.topic || "").toLowerCase() === (meta.topic || "").toLowerCase());
  if (m) { m.status = "made"; m.episode = ep; contentMap.set(map); }
  await tg.notify(`Scheduled: ${meta.title} (${row.postAt})` + (errors.length ? `\nKuch platform fail: ${errors.join(" | ")}` : ""));
  return row;
}

// ---- 12. replies: draft by default, post only if draftOnly is false ----
export async function replies() {
  if (!yt.hasKey()) return console.log("  reply: no YOUTUBE_API_KEY, skipped");
  const r = cfg().reply, drafts = replyDrafts.get();
  for (const p of posted.get().filter((x) => x.ytId).slice(-7)) {
    const comments = (await yt.topComments(p.ytId).catch(() => [])).filter((c) => !drafts.some((d) => d.id === c.id));
    if (!comments.length) continue;
    const out = await ask("reply", {
      user: prompt("reply", {
        channel: cfg().brand.name, voice: "friendly, short, Hinglish, max 2 sentences", title: p.title, facts: cfg().brand.facts.join("; "),
        keywordRule: r.guideLink ? `If a comment contains "${r.keyword}", thank them and share: ${r.guideLink}` : "",
        comments: comments.map((c) => `[${c.id}] ${c.author}: ${c.text}`).join("\n"),
      }),
    });
    for (const x of (out.replies || []).filter((y) => !y.skip)) {
      const c = comments.find((k) => k.id === x.id);
      if (!c) continue;
      if (!r.draftOnly && yt.hasOAuth()) await yt.postComment(x.id, x.reply).catch(() => {});
      drafts.push({ id: x.id, video: p.title, comment: c.text, reply: x.reply, posted: !r.draftOnly, at: new Date().toISOString() });
    }
  }
  replyDrafts.set(drafts);
}

// ---- 13 + 14. analytics after N days; hit = keep hook, flop = write one lesson ----
export async function analytics() {
  if (!yt.hasKey()) return console.log("  analytics: no YOUTUBE_API_KEY, skipped");
  const a = cfg().analytics, list = posted.get();
  const ours = list.filter((p) => p.ytId).slice(-30);
  if (!ours.length) return console.log("  analytics: no YouTube uploads yet");
  const stats = await yt.videoStats(ours.map((p) => p.ytId));
  const normal = median(stats.map((x) => x.views)) || 1; // our own median across recent uploads
  for (const p of ours) {
    const st = stats.find((x) => x.id === p.ytId);
    if (!st) continue;
    p.views = st.views;
    if (p.checked || Date.now() - new Date(p.postAt) < a.checkAfterDays * 864e5) continue;
    p.multiple = +(st.views / normal).toFixed(2); p.checked = new Date().toISOString();
    if (p.multiple >= a.hitMultiple) {
      p.result = "hit";
      hookBank.set([...hookBank.get(), { hook: p.hook, type: p.hookType, sourceTitle: "OUR HIT: " + p.title, multiple: p.multiple, added: new Date().toISOString().slice(0, 10) }]);
      await tg.notify(`HIT: ${p.title} = ${p.multiple}x. Hook bank mein gaya.`);
    } else if (p.multiple <= a.flopMultiple) {
      p.result = "flop";
      const r = await ask("lesson", {
        user: prompt("lesson", {
          multiple: p.multiple, flop: `${p.title} | hook: ${p.hook} (${p.hookType}) | style: ${p.style}`,
          others: ours.filter((x) => x.checked && x !== p).slice(-12).map((x) => `${x.title} | ${x.hookType} | ${x.multiple}x`).join("\n") || "(no history)",
          lessons: lessons.get().map((l) => "- " + l.lesson).join("\n") || "(none)",
        }),
      });
      lessons.set([...lessons.get(), { lesson: r.lesson, from: p.episode, date: new Date().toISOString().slice(0, 10) }]);
      await tg.notify(`Flop: ${p.title} = ${p.multiple}x. Lesson: ${r.lesson}`);
    } else p.result = "normal";
  }
  posted.set(list);
}

function median(a) { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; }
