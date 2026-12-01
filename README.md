# Vypo Reel

Vypo ke liye Hinglish reels/Shorts apne aap banata hai, tumhe Telegram pe approval deta hai, aur approve hone ke baad Instagram + YouTube pe schedule karta hai.
Koi VPS nahi chahiye. Sab GitHub Actions (cron) pe chalta hai, dashboard GitHub Pages pe, aur API keys ek Settings page se daali jaati hain.

```
Daily 06:00 IST  ->  research -> hooks -> strategy -> script -> fact-check -> caption -> render -> Telegram approval
Har 30 min       ->  Telegram tap padhna -> approved ho to publish -> replies -> 3 din baad analytics
```

**Har risky kaam se pehle approval:** post sirf tumhare Telegram tap ke baad jaata hai. Reject ya bina jawab ke kuch nahi hota.

---

## Setup (sab phone se, ~30 min)

### 1. Repo banao
- GitHub pe **New repository** banao, naam `vypo-reel`, **Public** rakho (Instagram ke liye zaroori, neeche dekho).
- Is zip ki files upload karo (ya fork/clone karke push karo). Phone browser mein "Add file → Upload files" se folder ke andar ki files daal sakte ho.
- Settings → Pages → Source: **Deploy from a branch**, branch `main`, folder `/docs`. Save.
- Settings → Actions → General → Workflow permissions: **Read and write permissions**. Save.

### 2. Telegram bot (approval ke liye)
1. Telegram mein `@BotFather` ko `/newbot` bhejo, token copy karo.
2. Apne bot ko koi bhi message bhejo.
3. Chat ID ke liye browser mein kholo: `https://api.telegram.org/bot<TOKEN>/getUpdates`, usme `"chat":{"id": 123...}` wala number lo.

### 3. Settings page se keys daalo
Pages ka URL: `https://<username>.github.io/vypo-reel/settings.html`

1. **GitHub connection:** repo `username/vypo-reel`, aur ek **fine-grained token** banao (GitHub → Settings → Developer settings → Fine-grained tokens). Is repo ke liye permissions: *Actions: write, Secrets: write, Contents: write, Metadata: read*. Token Save karo, Test karo.
2. **API keys:** jo keys tumhare paas hain bas wahi daalo. Baaki khali chhod do. Har key ka Save alag se hai, aur purani key ko naya value daal kar overwrite kar sakte ho.
3. **Models:** har kaam ke liye provider chuno (OpenAI, NVIDIA NIM, OpenRouter, Google AI Studio, Grok). Model naam bhi likho. Vypo facts box mein wo lines daalo jo AI sach maan kar bol sakta hai.

### 4. Pehla test
Settings page se **Plan** dabao. 1-2 min baad `index.html` (dashboard) par script dikhega. Phir **Daily run** dabao, aur Telegram pe video aayega.

---

## Keys kaha se milengi

| Key | Kahan se | Zaroori? |
|---|---|---|
| AI (OpenAI / NVIDIA / OpenRouter / Google / Grok) | Har provider ki console | Kam se kam 1 |
| BRAVE_SEARCH_KEY | api.search.brave.com (free tier, quota dekho) | Fact-check ke liye |
| YOUTUBE_API_KEY | Google Cloud, YouTube Data API v3 enable karke | Research aur analytics ke liye |
| YT_CLIENT_ID / SECRET / REFRESH_TOKEN | Google Cloud OAuth (Desktop/Web), phir OAuth Playground se refresh token | YouTube upload ke liye |
| IG_ACCESS_TOKEN / IG_USER_ID | Meta app + Instagram Business/Creator account | Instagram Reels ke liye |
| TELEGRAM_BOT_TOKEN / CHAT_ID | Step 2 upar | Approval ke liye, haan |

### Zaroori notes
- **NVIDIA NIM aur free tiers:** NIM ka free access prototyping ke liye hai, production ke liye nahi. Rate limits chhote hote hain. Grok ka koi permanent free tier nahi hai. Ye sab providers ki current pricing khud check karna.
- **YouTube:** Unverified Google project se upload **private** hota hai, jab tak API audit pass na ho. Tab tak Studio mein public/scheduled karna padega.
- **Instagram:** video ka **public URL** chahiye. Hum `raw.githubusercontent.com` se video serve karte hain, isliye repo **Public** hona chahiye. Private repo chahiye to video ko kisi aur public host par dalna padega (ye code abhi nahi karta).
- **Video render:** Basic text cards + espeak-ng (free, offline, robotic voice). Achhi motion graphics ke liye `src/steps/render.mjs` ko baad mein alag engine se replace karna hoga.

---

## Commands (Settings page ke buttons, ya Actions tab mein "Run workflow")

| Command | Kya karta hai |
|---|---|
| `plan` | Research se fact-checked script tak. Sasta test. |
| `run` | Poora pipeline, render tak, aur Telegram approval |
| `tick` | Telegram taps padhna, approved ko publish, replies, analytics |
| `approve <date>` | Telegram ke bina approve karna (`data/approvals/<date>.json` ko edit karke) |
| `status` | `docs/status.json` ko dashboard ke liye update karna |

Schedule: `run` daily 06:00 IST, `tick` har 30 min. GitHub cron kabhi-kabhi thoda late chalta hai.

---

## Structure

```
config.json            brand, research, models (provider + model per task), publish, analytics
prompts/*.md           har AI kaam ka prompt, edit karke behaviour badal sakte ho
src/agent.mjs          commands (run, tick, plan, approve, status)
src/steps/             research, plan (hooks + strategy), script (+ fact-check loop), content (style + caption),
                       render (ffmpeg), publish (approval, publish, replies, analytics)
src/lib/               llm (5 providers, ek client), search, telegram, youtube, instagram, store, config
docs/                  index.html (dashboard), settings.html (keys/models), shared.js (GitHub API + encryption)
data/                  state: runs, approvals, videos (mp4), content map, hook bank, lessons, posted
.github/workflows/     agent.yml (cron + manual)
tests/mock-run.mjs     offline test: fake AI/Telegram, real pipeline (`node tests/mock-run.mjs run`)
```

## Security
- Keys sirf GitHub Secrets mein jaati hain, encrypted (libsodium sealed box). Repo ya browser mein plain text nahi rehte.
- Fine-grained token sirf tumhare browser ke localStorage mein. Ise kisi ko mat do.
- Telegram approval sirf tumhare chat ID se accept hota hai (buttons aur text dono).
- Agar keys kahin share ho gayi hon, to provider console se rotate karo, phir Settings se naya daalo.
