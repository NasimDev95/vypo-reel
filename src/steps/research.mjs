// 1. RESEARCH: find Shorts with views >= N x the median of their own search group (uses YOUTUBE_API_KEY).
// Without a key, the step is skipped and strategy works from the content map alone.
import { cfg } from "../lib/config.mjs";
import * as yt from "../lib/youtube.mjs";

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

export async function research(s) {
  if (!yt.hasKey()) {
    s.outliers = [];
    return s.note("research: no YOUTUBE_API_KEY, skipped (strategy uses the content map)");
  }
  const c = cfg().research;
  const found = [];
  for (const q of c.searches) {
    try {
      const vids = (await yt.searchShorts(q, c.lastN)).filter((v) => v.seconds <= c.maxSeconds);
      const normal = median(vids.map((v) => v.views)) || 1;
      for (const v of vids) if (v.views >= normal * c.outlierMultiple) found.push({ ...v, group: q, multiple: +(v.views / normal).toFixed(1) });
    } catch (e) { s.note(`research: "${q}" failed: ${e.message}`); }
  }
  s.outliers = found.sort((a, b) => b.multiple - a.multiple).slice(0, 12);
  s.note(`research: ${s.outliers.length} outliers` + (s.outliers[0] ? `, top "${s.outliers[0].title}" ${s.outliers[0].multiple}x` : ""));
}
