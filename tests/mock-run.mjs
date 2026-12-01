// Offline test harness: fakes AI, search, Telegram and YouTube calls, then runs the REAL agent code.
// Usage:  node tests/mock-run.mjs run | plan | tick | approve-tick
// Every fake call is logged to stdout as "[mock] ..." so you can see what the agent asked for.
const cmd = process.argv[2] || "run";
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...headers } });
const chat = (obj) => json({ choices: [{ message: { content: JSON.stringify(obj) } }] });

const SCRIPT = {
  slug: "udhaar-hisaab", title: "Udhaar ka hisaab kaun rakhta hai?",
  lines: [
    "Aapki dukaan ka udhaar aaj bhi kaagaz pe hai?", "Ek galat entry, aur poore mahine ka hisaab gadbad ho jaata hai.",
    "Bahi khata chalta hai, par kitne log kab kitna udhaar le gaye, yaad nahi rehta.", "Ek customer ka 500 rupaye bhool gaye, aur wo kabhi wapas nahi aaya.",
    "Asli galti ye hai ki hisaab bina record ke chalta hai.", "Har udhaar ki ek entry, date aur naam ke saath, ye sabse pehla kadam hai.",
    "Phone mein ek app bhi ho sakta hai jo ye sab yaad rakhe.", "Vypo jaise tools ye kaam ek jagah karte hain, bina kagaz ke.",
    "Bas ek entry, aur aapka hisaab saaf.", "Aapki dukaan ka udhaar aaj bhi kaagaz pe hai?",
  ],
};
const DUMMY_VIDEOS = { D1: 9400, D2: 820, D3: 160, D4: 1500 }; // views for seeded older uploads (analytics test)
const ytVideo = (id) => ({ id, snippet: { title: "dummy " + id, channelTitle: "Vypo", publishedAt: "2026-11-20T00:00:00Z" },
  statistics: { viewCount: String(DUMMY_VIDEOS[id] ?? 300) }, contentDetails: { duration: "PT30S" } });

const calls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url), body = typeof init.body === "string" ? init.body : "";
  if (u.includes("chat/completions")) {
    const user = JSON.parse(body).messages.at(-1).content;
    const model = JSON.parse(body).model;
    let kind = "other", out = { lesson: "Question hooks dukaan walon pe zyada chalte hain." };
    if (user.includes("Outliers:")) { kind = "hooks"; out = { hooks: [] }; }
    else if (user.includes("Content map:")) { kind = "strategy"; out = { topic: "udhaar ka hisaab", angle: "bina record ke hisaab", twist: "yaad se sab nahi chalta", why: "dummy" }; }
    else if (user.includes("Write a Hinglish reel script")) { kind = "script"; out = SCRIPT; }
    else if (user.includes("strict fact checker")) { kind = "factcheck"; out = { pass: true, flags: [], sources: [] }; }
    else if (user.includes("metadata for this")) { kind = "caption"; out = { title: "Udhaar ka hisaab", description: "Dukaan ka hisaab, aasaan tarike se.", tags: ["vypo", "udhaar"], coverLine: 0, pinnedComment: "Aap udhaar kaise likhte ho?", caption: "Udhaar ka hisaab #vypo #reels" }; }
    else if (user.includes("comments on the reel")) { kind = "reply"; out = { replies: [{ id: "C1", skip: false, reply: "Shukriya! Aap kya use karte ho?" }] }; }
    calls.push(`${kind} -> ${u.split("/")[2]} (${model})`);
    console.log(`[mock] AI ${kind} via ${u.split("/")[2]} model=${model}`);
    return chat(out);
  }
  if (u.includes("api.search.brave.com")) return json({ web: { results: [] } });
  if (u.includes("api.telegram.org")) {
    const m = u.split("/").pop();
    console.log(`[mock] telegram ${m}`);
    return json({ ok: true, result: m === "getUpdates" ? [] : { message_id: 1 } });
  }
  if (u.includes("oauth2.googleapis.com/token")) return json({ access_token: "dummy-token", expires_in: 3600 });
  if (u.includes("upload/youtube/v3/videos") && init.method === "POST") {
    console.log("[mock] youtube upload init");
    return new Response("{}", { status: 200, headers: { Location: "https://upload.dummy/session/1" } });
  }
  if (u.startsWith("https://upload.dummy/")) { console.log("[mock] youtube upload bytes received"); return json({ id: "DUMMYYT" + Date.now().toString().slice(-4) }); }
  if (u.includes("googleapis.com/youtube/v3/videos")) {
    const ids = new URL(u).searchParams.get("id")?.split(",") || Object.keys(DUMMY_VIDEOS);
    return json({ items: ids.map(ytVideo) });
  }
  if (u.includes("youtube/v3/search")) return json({ items: Object.keys(DUMMY_VIDEOS).map((id) => ({ id: { videoId: id } })) });
  if (u.includes("commentThreads")) return json({ items: [{ id: "C1", snippet: { topLevelComment: { snippet: { authorDisplayName: "Ramesh", textOriginal: "Bahut accha! Kaunsa app?" } } } }] });
  if (u.includes("youtube/v3/comments")) { console.log("[mock] youtube comment posted"); return json({ id: "R1" }); }
  return new Response("{}", { status: 404 });
};

Object.assign(process.env, {
  NVIDIA_API_KEY: "dummy", OPENROUTER_API_KEY: "dummy", GOOGLE_API_KEY: "dummy", XAI_API_KEY: "dummy", OPENAI_API_KEY: "dummy",
  BRAVE_SEARCH_KEY: "dummy", YOUTUBE_API_KEY: "dummy", YT_CLIENT_ID: "dummy", YT_CLIENT_SECRET: "dummy", YT_REFRESH_TOKEN: "dummy",
  TELEGRAM_BOT_TOKEN: "dummy", TELEGRAM_CHAT_ID: "1", GITHUB_REPOSITORY: "demo/vypo-reel",
});

if (cmd === "approve-tick") {
  // Simulates the owner tapping Approve on Telegram: fake an "ok:" callback from the owner's chat.
  const { readdirSync } = await import("node:fs");
  const ep = readdirSync("data/approvals").filter((f) => f.endsWith(".json"))[0]?.replace(".json", "");
  globalThis.fetch.__tap = ep;
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("getUpdates")) {
      console.log(`[mock] telegram: owner tapped Approve on ${ep}`);
      return json({ ok: true, result: [{ update_id: 1, callback_query: { id: "q1", data: "ok:" + ep, from: { id: 1 } } }] });
    }
    return original(url, init);
  };
  process.argv = ["node", "agent.mjs", "tick"];
} else {
  process.argv = ["node", "agent.mjs", cmd];
}
await import("../src/agent.mjs");
