// Approval over Telegram. Only the owner's chat id can approve, for both buttons and text.
import { readFileSync } from "node:fs";
import { env, has } from "./config.mjs";
import { tgState } from "./store.mjs";

export const hasTelegram = () => has("TELEGRAM_BOT_TOKEN") && has("TELEGRAM_CHAT_ID");

async function api(method, body, isForm = false) {
  const res = await fetch(`https://api.telegram.org/bot${env("TELEGRAM_BOT_TOKEN")}/${method}`, {
    method: "POST",
    headers: isForm ? undefined : { "Content-Type": "application/json" },
    body: isForm ? body : JSON.stringify(body),
  });
  const j = await res.json();
  if (!j.ok) throw new Error(`telegram ${method}: ${j.description}`);
  return j.result;
}

export async function notify(text) {
  if (!hasTelegram()) return console.log("  [notify] " + text);
  await api("sendMessage", { chat_id: env("TELEGRAM_CHAT_ID"), text });
}

export async function askApproval(episode, { text, videoPath }) {
  if (!hasTelegram()) return console.log(`  [approval] no Telegram set. Approve by editing data/approvals/${episode}.json (approved: true)`);
  const keyboard = { inline_keyboard: [[{ text: "✅ Approve", callback_data: `ok:${episode}` }, { text: "✏️ Edit", callback_data: `edit:${episode}` }, { text: "🛑 Reject", callback_data: `no:${episode}` }]] };
  const fd = new FormData();
  fd.set("chat_id", env("TELEGRAM_CHAT_ID"));
  fd.set("caption", text.slice(0, 1000));
  fd.set("reply_markup", JSON.stringify(keyboard));
  const buf = readFileSync(videoPath);
  if (buf.length < 49e6) {
    fd.set("video", new Blob([buf]), episode + ".mp4");
    await api("sendVideo", fd, true);
  } else {
    await api("sendMessage", { chat_id: env("TELEGRAM_CHAT_ID"), text: text + "\n(video 50MB se bada hai, repo mein dekho)", reply_markup: keyboard });
  }
}

// Reads new taps/messages since last check. Returns { [episode]: "ok" | "no" | "edit:<note>" }.
export async function pollDecisions() {
  if (!hasTelegram()) return {};
  const st = tgState.get();
  const updates = await api("getUpdates", { offset: st.offset, timeout: 0 });
  const owner = String(env("TELEGRAM_CHAT_ID"));
  const out = {};
  for (const u of updates) {
    st.offset = u.update_id + 1;
    const cq = u.callback_query;
    if (cq) {
      if (String(cq.from?.id) !== owner) continue; // ignore taps from anyone else
      const [action, ep] = (cq.data || "").split(":");
      if (ep) out[ep] = action === "ok" ? "ok" : action === "no" ? "no" : "edit:";
      await api("answerCallbackQuery", { callback_query_id: cq.id }).catch(() => {});
    } else if (u.message?.text && String(u.message.chat.id) === owner && !u.message.text.startsWith("/")) {
      const last = Object.keys(out).at(-1); // a plain text reply is an edit note for the latest pending episode
      if (last && out[last] === "edit:") out[last] = "edit:" + u.message.text;
    }
  }
  tgState.set(st);
  return out;
}
