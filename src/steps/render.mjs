// 7-8. RENDER: one 9:16 card per script line, voice from espeak-ng (free, offline), joined with ffmpeg.
// This is a basic text-card renderer. A richer motion-graphics engine can replace this file later.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, copyFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cfg, DATA } from "../lib/config.mjs";

const sh = (cmd, args) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
const hasBin = (b) => { try { sh("which", [b]); return true; } catch { return false; } };

function wrap(text, max = 20) {
  const words = text.split(/\s+/), out = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > max) { out.push(line); line = w; }
    else line = (line + " " + w).trim();
  }
  if (line) out.push(line);
  return out.join("\n");
}

const durationOf = (file) => +sh("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim();

export async function render(s) {
  const v = cfg().video, st = s.style;
  const tmp = join(DATA, "tmp", s.episode);
  mkdirSync(tmp, { recursive: true });
  const font = existsSync(v.fontFile) ? `:fontfile=${v.fontFile}` : "";
  const hasTTS = v.tts === "espeak" && hasBin("espeak-ng");
  const clips = [];

  for (let i = 0; i < s.script.lines.length; i++) {
    const line = s.script.lines[i].replace(/\[([^|\]]+)\|[^\]]+\]/g, "$1"); // [spoken|SHOWN] -> spoken
    const txt = join(tmp, `l${i}.txt`), card = join(tmp, `c${i}.png`), wav = join(tmp, `a${i}.wav`), clip = join(tmp, `k${i}.mp4`);
    writeFileSync(txt, wrap(line));
    sh("ffmpeg", ["-y", "-f", "lavfi", "-i", `color=c=${st.bg}:s=${v.width}x${v.height}`, "-vf",
      `drawtext=textfile=${txt}${font}:fontsize=76:fontcolor=${st.fg}:x=(w-text_w)/2:y=(h-text_h)/2:line_spacing=18,` +
      `drawbox=x=(iw-160)/2:y=1500:w=160:h=8:color=${st.accent}:t=fill`, "-frames:v", "1", card]);
    if (hasTTS) sh("espeak-ng", ["-v", v.ttsVoice, "-s", "150", "-w", wav, line]);
    const dur = hasTTS ? Math.max(2.5, durationOf(wav) + 0.4) : Math.max(2.5, line.split(/\s+/).length / 2.6);
    const audioIn = hasTTS ? ["-i", wav] : ["-f", "lavfi", "-i", "anullsrc=r=22050:cl=mono"];
    sh("ffmpeg", ["-y", "-loop", "1", "-t", String(dur), "-i", card, ...audioIn, "-vf", "fade=t=in:st=0:d=0.3,fade=t=out:st=" + (dur - 0.3) + ":d=0.3",
      "-shortest", "-c:v", "libx264", "-tune", "stillimage", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "22050", "-ac", "1", clip]);
    clips.push(clip);
    if (i === 0) copyFileSync(card, join(tmp, "cover.png"));
  }

  const list = join(tmp, "list.txt");
  writeFileSync(list, clips.map((c) => `file '${c}'`).join("\n"));
  const out = join(DATA, "videos", s.episode + ".mp4");
  mkdirSync(join(DATA, "videos"), { recursive: true });
  sh("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", out]);
  sh("ffmpeg", ["-y", "-i", join(tmp, "cover.png"), "-q:v", "3", join(DATA, "videos", s.episode + "-cover.jpg")]);
  s.videoFile = out;
  s.coverFile = join(DATA, "videos", s.episode + "-cover.jpg");
  s.note(`render: ${s.episode}.mp4 (${(statSync(out).size / 1e6).toFixed(1)} MB, TTS ${hasTTS ? "on" : "off"})`);
}
