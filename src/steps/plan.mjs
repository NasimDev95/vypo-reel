// 2-3. HOOKS -> STRATEGY: store hooks, then choose today's topic from the content map.
import { cfg } from "../lib/config.mjs";
import { ask } from "../lib/llm.mjs";
import { prompt } from "../lib/prompt.mjs";
import { hookBank, contentMap, lessons, posted } from "../lib/store.mjs";

export async function hooks(s) {
  if (!s.outliers?.length) return s.note("hooks: no outliers, bank unchanged");
  const bank = hookBank.get();
  const r = await ask("hooks", {
    user: prompt("hooks", {
      niche: cfg().brand.niche,
      outliers: s.outliers.map((o) => `- "${o.title}" (${o.views} views, ${o.multiple}x)`).join("\n"),
      bank: bank.slice(-40).map((b) => "- " + b.hook).join("\n") || "(empty)",
    }),
  });
  const add = (r.hooks || []).map((h) => {
    const o = s.outliers.find((x) => x.title === h.sourceTitle) || {};
    return { ...h, views: o.views, multiple: o.multiple, added: s.date };
  });
  hookBank.set([...bank, ...add]);
  const map = contentMap.get();
  for (const h of add) if (!map.some((m) => m.topic.toLowerCase() === (h.topic || "").toLowerCase()))
    map.push({ topic: h.topic, status: "proven", proof: `${h.sourceTitle} (${h.multiple}x)` });
  contentMap.set(map);
  s.note(`hooks: +${add.length} (bank: ${bank.length + add.length})`);
}

export async function strategy(s) {
  const map = contentMap.get();
  const lessonList = lessons.get().map((l) => "- " + l.lesson).join("\n") || "(none yet)";
  const topic = await ask("strategy", {
    user: prompt("strategy", {
      channel: cfg().brand.name, niche: cfg().brand.niche, audience: cfg().brand.audience,
      facts: cfg().brand.facts.join("; "),
      map: map.map((m) => `- [${m.status}] ${m.topic}${m.proof ? " | " + m.proof : ""}`).join("\n") || "(empty)",
      lessons: lessonList,
      outliers: (s.outliers || []).map((o) => `- ${o.title} (${o.multiple}x)`).join("\n") || "(no research today)",
    }),
  });
  s.topic = topic;
  const m = map.find((x) => (x.topic || "").toLowerCase() === topic.topic.toLowerCase());
  if (m) m.status = "today"; else map.push({ topic: topic.topic, status: "today" });
  contentMap.set(map);
  s.note(`strategy: "${topic.topic}"`);
}
