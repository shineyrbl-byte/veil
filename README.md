# 🎭 Veil

**Ask the cloud without telling it who you are.**

> ✅ **Submitted to #BuildHybridAI 2026** (Web / Chrome) on 28 Nov 2026.

**▶ Live: https://veil-hybrid-3b8d.web.app** · **🎬 Demo video: https://youtu.be/KuJKYFPznso** (Chrome; Gemini Nano is used when available) · #BuildHybridAI 2026 · Web (Chrome)

People paste doctor's letters, legal notices, HR complaints and bank disputes into cloud AI every day, because the cloud models are the smart ones. Veil splits the work by sensitivity using **Firebase AI Logic hybrid inference**:

1. **On device** (`InferenceMode.ONLY_ON_DEVICE`, Gemini Nano): find names, dates, addresses, IDs, phones and emails, and swap them for placeholders like `[PERSON_1]`. Deterministic rules always run as well, so obvious identifiers are caught even without a local model.
2. **You review** exactly what will leave your device, side by side, and can veil or unveil anything with a click.
3. **In the cloud** (`InferenceMode.ONLY_IN_CLOUD`, Gemini Flash-Lite via AI Logic): the hard thinking, on veiled text only.
4. **Back on device:** placeholders are swapped back into the real values. The vault of real values never leaves the browser.

Short tasks can run **fully on device** (`PREFER_ON_DEVICE`; if the SDK would fall back to the cloud, Veil stops rather than send raw text). Offline, it's local-only.

![Review what leaves your device](docs/gallery/2-review.png)

| Answer with your details restored on device | What the cloud actually saw | Privacy receipt |
|---|---|---|
| <img src="docs/3-answer-restored.jpg" width="300"> | <img src="docs/4-what-the-cloud-wrote.jpg" width="300"> | <img src="docs/5-receipt.jpg" width="300"> |

## Firebase products
- **AI Logic** hybrid inference: three modes, each chosen on purpose (`src/ai.ts`); `inferenceSource` is shown to the user.
- **App Check**: required by AI Logic (debug token for this hackathon, reCAPTCHA v3 supported).
- **Authentication** (anonymous) + **Firestore**: a "privacy receipt" per request, storing veiled text only (`firestore.rules` restricts each user to their own receipts).
- **Remote Config**: cloud model name and on-device routing limit, with a model fallback chain.
- **Hosting**.

## Meeting the main technology requirement
- **Firebase AI Logic is imported and called at runtime** in [`src/ai.ts`](src/ai.ts): `getAI` + `getGenerativeModel` with three `InferenceMode`s (`ONLY_ON_DEVICE`, `PREFER_ON_DEVICE`, `ONLY_IN_CLOUD`).
- **Gemini Nano on Chrome** handles detection and short answers. **Gemini in the cloud** works on veiled text only.
- **App Check** is enforced (debug token for judging, reCAPTCHA v3 supported). **Auth**, **Firestore**, **Remote Config** and **Hosting** are used as described above.

## Demo
[![Watch the demo](https://img.youtube.com/vi/KuJKYFPznso/hqdefault.jpg)](https://youtu.be/KuJKYFPznso)

The video was produced from real screen captures of the live app, with a synthesized English voiceover and burned-in captions (pipeline in [`video/`](video/)).

## Run it
```bash
npm install
cp .env.example .env.local   # set VITE_APPCHECK_DEBUG_TOKEN (registered in App Check) or VITE_RECAPTCHA_SITE_KEY
npm run dev
npm test                     # veiling core: rules, placeholders, unveil, leak check
npm run deploy
```
Gemini Nano needs desktop Chrome with built-in AI enabled; Veil shows a one-click download when the model is downloadable.

Built with Claude Code as a coding assistant. Apache-2.0.
