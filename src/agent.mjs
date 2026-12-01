#!/usr/bin/env node
// Vypo content agent. Commands:
//   run      daily: research -> ... -> render -> ask for approval on Telegram
//   tick     every 30 min: read approvals, publish approved, replies, analytics
//   plan     research -> fact-checked script only (no render, cheap test)
//   approve  <episode>  approve without Telegram
//   status   write docs/status.json for the web dashboard
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { DATA, DOCS, cfg, readJSON, writeJSON } from "./lib/config.mjs";
import { runState, today, posted, contentMap, replyDrafts } from "./lib/store.mjs";
import { research } from "./steps/research.mjs";
import { hooks, strategy } from "./steps/plan.mjs";
import { script, factcheck } from "./steps/script.mjs";
import { style, caption } from "./steps/content.mjs";
import { render } from "./steps/render.mjs";
import { askForApproval, publishEpisode, replies, analytics } from "./steps/publish.mjs";
import * as tg from "./lib/telegram.mjs";
import { notify } from "./lib/telegram.mjs";

const STEPS = { research, hooks, strategy, script, factcheck, style, caption, render };
const RUN = ["research", "hooks", "strategy", "script", "factcheck", "style", "caption", "render", "approval"];
const PLAN = ["research", "hooks", "strategy", "script", "factcheck"];

const approvalPath = (ep) => join(DATA, "approvals", ep + ".json");

async function pipeline(steps, s) {
  console.log(`Run ${s.date}${s.done.length ? " (resuming after " + s.done.at(-1) + ")" : ""}`);
  for (const step of steps) {
    if (s.done.includes(step)) continue;
    s.failed = null; s.current = step; s.save();
    try {
      if (step === "approval") await askForApproval(s);
      else await STEPS[step](s);
      s.current = null; s.mark(step);
    } catch (e) {
      s.current = null; s.failed = step; s.note(`${step} FAILED: ${e.message}`);
      await notify(`Agent stopped at "${step}": ${e.message.slice(0, 300)}`).catch(() => {});
      process.exitCode = 1; s.save();
      return;
    }
  }
}

async function run(steps) {
  const s = runState();
  s.episode = s.date;
  await pipeline(steps, s);
  return s;
}

async function tick() {
  // 1. Taps and replies from Telegram.
  const decisions = await tg.pollDecisions().catch((e) => { console.log("  telegram poll failed: " + e.message); return {}; });
  for (const [ep, verdict] of Object.entries(decisions)) {
    const file = approvalPath(ep);
    const a = readJSON(file, null);
    if (!a) continue;
    if (verdict === "ok") {
      a.status = "approved"; writeJSON(file, a);
      await publishEpisode(ep, a.meta).then(() => { a.status = "published"; writeJSON(file, a); })
        .catch(async (e) => { a.status = "approved-failed"; writeJSON(file, a); await notify(`Publish fail ${ep}: ${e.message}`); });
    } else if (verdict === "no") {
      a.status = "rejected"; writeJSON(file, a); await notify(`Rejected: ${ep}. Next run naya topic lega.`);
      const map = contentMap.get(); const m = map.find((x) => x.status === "today"); if (m) { m.status = "idea"; contentMap.set(map); }
    } else if (verdict.startsWith("edit:") && verdict.length > 5) {
      a.status = "editing"; writeJSON(file, a);
      const s = runState(ep);
      await script(s, `- Owner note: ${verdict.slice(5)}`).catch((e) => notify("Edit failed: " + e.message));
      await render(s); a.meta.videoFile = s.videoFile; a.status = "pending"; writeJSON(file, a);
      s.episode = ep;
      await askForApproval(s);
    }
  }
  // 2. Pending approvals that Telegram already gave a verdict for via the local file (fallback without Telegram).
  for (const f of readdirSync(join(DATA, "approvals")).filter((x) => x.endsWith(".json"))) {
    const a = readJSON(join(DATA, "approvals", f), null);
    if (a?.status === "approved") {
      await publishEpisode(a.episode, a.meta)
        .then(() => { a.status = "published"; writeJSON(join(DATA, "approvals", f), a); })
        .catch(async (e) => { a.status = "approved-failed"; writeJSON(join(DATA, "approvals", f), a); await notify(`Publish fail ${a.episode}: ${e.message}. Keys check karo, phir "approve" dobara.`); });
    }
  }
  await replies().catch((e) => console.log("  reply: " + e.message));
  await analytics().catch((e) => console.log("  analytics: " + e.message));
}

function status() {
  const s = runState();
  const approvals = readdirSync(join(DATA, "approvals")).filter((x) => x.endsWith(".json")).map((f) => readJSON(join(DATA, "approvals", f), null)).filter(Boolean);
  const pending = approvals.find((a) => a.status === "pending");
  const published = approvals.some((a) => a.status === "published");
  const state = (id) => {
    if (s.failed === id) return "failed";
    if (s.current === id) return "running";
    if (id === "approval") return pending ? "waiting" : s.done.includes("approval") ? "done" : "pending";
    if (id === "publish") return published ? "done" : pending ? "pending" : "pending";
    if (id === "reply") return replyDrafts.get().length ? "done" : "pending";
    if (id === "analytics") return posted.get().some((p) => p.checked) ? "done" : "pending";
    return s.done.includes(id) ? "done" : "pending";
  };
  const stages = [...RUN.slice(0, 8), "approval", "publish", "reply", "analytics"].map((id) => ({
    id, label: id[0].toUpperCase() + id.slice(1), state: state(id),
    detail: s.log.filter((l) => l.includes(id + ":")).at(-1)?.slice(6) || "",
  }));
  const runStatus = s.failed ? "failed" : pending ? "waiting" : s.done.length ? "running" : "idle";
  writeJSON(join(DOCS, "status.json"), {
    updated: new Date().toISOString(),
    run: { date: s.date, episode: s.episode || s.date, topic: s.topic?.topic || "(abhi topic nahi chuna)", status: runStatus },
    stages,
    approval: pending ? `Aaj ka reel: ${pending.meta.title}. Telegram pe approve karo.` : "",
    log: s.log.slice(-12),
    posted: posted.get().slice(-10).map((p) => ({ title: p.title, date: (p.postAt || "").slice(0, 10), reach: p.multiple ? p.multiple + "x normal" : "abhi check hona baaki", state: p.postAt && new Date(p.postAt) > new Date() ? "sched" : "live" })),
    channels: { youtube: !!process.env.YT_REFRESH_TOKEN, instagram: !!process.env.IG_ACCESS_TOKEN, telegram: tg.hasTelegram() },
  });
  console.log("status.json written");
}

const [cmd, arg] = process.argv.slice(2);
switch (cmd) {
  case "run": await run(RUN); await status(); break;
  case "plan": { const s = await run(PLAN); console.log("\n" + (s.script?.title || "") + "\n" + (s.script?.lines || []).map((l, i) => `${i}: ${l}`).join("\n")); await status(); break; }
  case "tick": await tick(); await status(); break;
  case "approve": { const a = readJSON(approvalPath(arg), null); if (!a) { console.log("no such episode"); process.exitCode = 1; break; } a.status = "approved"; writeJSON(approvalPath(arg), a); console.log(`approved ${arg}, tick will publish it`); break; }
  case "status": status(); break;
  default: console.log("commands: run | plan | tick | approve <episode> | status");
}
