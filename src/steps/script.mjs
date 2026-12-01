// 4-5. SCRIPT -> FACT CHECK. A major flag sends the script back for a rewrite (max N times).
import { cfg } from "../lib/config.mjs";
import { ask } from "../lib/llm.mjs";
import { prompt } from "../lib/prompt.mjs";
import { webSearch, hasSearch } from "../lib/search.mjs";
import { hookBank, lessons } from "../lib/store.mjs";

const wordCount = (lines) => lines.join(" ").split(/\s+/).filter(Boolean).length;
const numbered = (lines) => lines.map((l, i) => `${i}: ${l}`).join("\n");

export async function script(s, feedback = "") {
  const bank = hookBank.get();
  const hook = feedback && s.script
    ? { hook: s.script.hook, type: s.script.hookType }
    : bank.length
      ? [...bank].sort((a, b) => (b.multiple || 0) - (a.multiple || 0))[Math.floor(Math.random() * Math.min(5, bank.length))]
      : { hook: "Aapki dukaan ka udhaar aaj bhi kaagaz pe hai?", type: "Question" };
  const c = cfg().script, b = cfg().brand;
  const r = await ask("script", {
    user: prompt("script", {
      channel: b.name, topic: s.topic.topic, angle: s.topic.angle, twist: s.topic.twist,
      hook: hook.hook, hookType: hook.type, cta: b.cta, forbidden: b.forbiddenClaims.join(", "),
      facts: b.facts.join("; "), minWords: c.minWords, maxWords: c.maxWords, targetSeconds: c.targetSeconds,
      lessons: lessons.get().map((l) => "- " + l.lesson).join("\n") ? "Lessons (obey):\n" + lessons.get().map((l) => "- " + l.lesson).join("\n") : "",
      feedback: feedback ? `REVISION. Last draft:\n${numbered(s.script.lines)}\nChange ONLY the flagged lines:\n${feedback}\nStay under ${c.maxWords} words.` : "",
    }),
  });
  s.script = { ...r, hook: hook.hook, hookType: hook.type };
  s.note(`script: "${r.title}", ${r.lines.length} lines, ${wordCount(r.lines)} words`);
}

export async function factcheck(s) {
  for (let round = 0; ; round++) {
    // Search each sentence that carries a number or a factual-sounding claim, plus the topic itself.
    const queries = [s.topic.topic, ...s.script.lines.filter((l) => /\d|hota|hai|karta|kaam/i.test(l)).slice(0, 3)];
    const results = [];
    if (hasSearch()) for (const q of queries) for (const r of await webSearch(q, 3).catch(() => [])) results.push(r);
    const verdict = await ask("factcheck", {
      system: "You are a meticulous fact checker. Judge only against the given sources and brand facts.",
      user: prompt("factcheck", {
        facts: cfg().brand.facts.join("; "),
        results: results.map((r) => `- ${r.title} (${r.url}): ${r.snippet}`).join("\n") || "(no search available: flag every number and claim as unsupported)",
        script: numbered(s.script.lines),
      }),
    });
    s.factcheck = verdict;
    const major = (verdict.flags || []).filter((f) => f.severity === "major");
    if (!major.length) return s.note(`factcheck: passed (${(verdict.sources || []).length} sources)`);
    s.note(`factcheck: ${major.length} major flag(s): ${major.map((f) => f.problem).join(" | ").slice(0, 200)}`);
    if (round >= cfg().script.maxRewrites) throw new Error("factcheck still failing after rewrites");
    await script(s, major.map((f) => `- "${f.line}": ${f.problem} -> use: ${f.fix}`).join("\n"));
  }
}
