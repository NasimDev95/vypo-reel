// 6. STYLE (rotate looks for A/B), 9. CAPTION (titles, description, cover line).
import { cfg } from "../lib/config.mjs";
import { ask } from "../lib/llm.mjs";
import { prompt } from "../lib/prompt.mjs";
import { posted } from "../lib/store.mjs";

export function style(s) {
  const styles = cfg().styles;
  const used = posted.get().slice(-styles.length).map((p) => p.style);
  s.style = styles.find((x) => !used.includes(x.name)) || styles[0];
  s.note(`style: ${s.style.name}`);
}

export async function caption(s) {
  const meta = await ask("caption", {
    user: prompt("caption", {
      channel: cfg().brand.name,
      script: s.script.lines.map((l, i) => `${i}: ${l}`).join("\n"),
      pastTitles: posted.get().slice(-6).map((p) => p.title).join(" / ") || "(none)",
    }),
  });
  s.meta = meta;
  s.note(`caption: "${meta.title}"`);
}
