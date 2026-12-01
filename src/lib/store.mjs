// State in data/: one file per daily run (so a failed run resumes), plus shared collections.
import { join } from "node:path";
import { DATA, readJSON, writeJSON } from "./config.mjs";

export const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // IST date

export function runState(date = today()) {
  const path = join(DATA, "runs", date + ".json");
  const s = readJSON(path, { date, done: [], log: [], failed: null });
  s.save = () => {
    const { save, mark, note, ...plain } = s;
    writeJSON(path, plain);
  };
  s.mark = (step) => { if (!s.done.includes(step)) s.done.push(step); s.save(); };
  s.note = (msg) => { s.log.push(`${new Date().toISOString().slice(11, 16)} ${msg}`); console.log("  " + msg); s.save(); };
  return s;
}

const col = (name, fallback) => ({
  path: join(DATA, name + ".json"),
  get() { return readJSON(this.path, fallback); },
  set(v) { writeJSON(this.path, v); },
});
export const hookBank = col("hook-bank", []);
export const contentMap = col("content-map", []);   // [{topic, status: idea|proven|made|today|remix, proof, episode}]
export const lessons = col("lessons", []);
export const posted = col("posted", []);            // [{episode, title, topic, hook, hookType, style, ytId, igId, postAt, checked, result}]
export const replyDrafts = col("reply-drafts", []);
export const tgState = col("telegram-state", { offset: 0 });
