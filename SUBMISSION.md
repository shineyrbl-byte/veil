# Devpost submission: #BuildHybridAI 2026

> ✅ Submitted 28 Nov 2026 (platform: Web / Chrome).

Paste-ready, in first person. Platform: **Web (Chrome)**.

## Project name
Veil: ask the cloud without telling it who you are

## Tagline
Paste a private document. Gemini Nano veils the names and IDs on your device, Gemini in the cloud does the thinking on placeholders, and your details come back locally.

## Links
- Live app: https://veil-hybrid-3b8d.web.app
- Code: https://github.com/shineyrbl-byte/veil
- Video: https://youtu.be/KuJKYFPznso

## Description (Markdown)

```markdown
## The problem
Every day people paste their most sensitive documents into cloud AI: hospital discharge summaries, legal notices, HR complaints, bank disputes. They do it because the cloud models are the ones that can actually explain and draft. Samsung banned ChatGPT for staff in 2023 after engineers pasted confidential code into it. Today the choice is a private but weaker local model, or a capable cloud model that sees your name, ID numbers, address and medical history.

## What Veil does
Veil uses Firebase AI Logic hybrid inference to **split the work by sensitivity**, rather than just using on-device as a fallback:

1. **On device, Gemini Nano finds the private details** (names, dates of birth, addresses, ID, account and record numbers, phones, emails) and swaps them for placeholders like `[PERSON_1]` and `[ID_2]`. Deterministic rules always run too, so obvious identifiers are caught even on devices without a local model.
2. **You see exactly what will leave your device**, side by side with your original. Click a highlight to send it as-is, or select any words to veil them.
3. **In the cloud, Gemini does the hard thinking** (explaining, advising, drafting) on the veiled text only.
4. **Back on your device, the placeholders become your real details again**, so the answer reads naturally. Toggle "What the cloud wrote" to see exactly what the model saw.
5. **Short tasks can stay entirely on device** ("Answer on this device only"), and when you're offline Veil works local-only.
6. **Every request gets a privacy receipt** (characters sent, details veiled, where each step ran, real values sent: 0), saved so you can audit everything that ever left your browser.

## How I used Firebase AI Logic
Veil uses three inference modes, each chosen on purpose (`src/ai.ts`):

- **`ONLY_ON_DEVICE`: detecting private details.** This step reads raw sensitive text, so it must never fall back to the cloud. Gemini Nano's output is constrained with a JSON Schema (`responseConstraint`).
- **`PREFER_ON_DEVICE`: short local answers on raw text.** I watch `inferenceSource` on every streamed chunk. If the SDK would answer from the cloud, Veil stops before any raw text is sent.
- **`ONLY_IN_CLOUD`: the heavy lifting**, with a system instruction to keep placeholders verbatim, on veiled text only.

`inferenceSource` is shown to the user as "on device" / "in cloud" badges, and recorded in the receipt.

Other Firebase products:
- **App Check** protects the AI Logic endpoints (debug token for judging, reCAPTCHA v3 supported).
- **Anonymous Authentication + Firestore** store privacy receipts per user. Security rules let each user write only their own receipts with an allow-listed shape, and receipts contain veiled text only. The vault of real values never leaves memory.
- **Remote Config** controls the cloud model and the on-device routing limit, so models can change without a release.
- **Hosting** serves the app.

## Challenges
- **Gemini Nano over-veiled.** It marked medication lines as "private", which removed exactly what the cloud needed to explain the letter. A tighter prompt (identifiers only, never medicines, diagnoses or instructions) plus a post-filter (identifiers are short; dosage words aren't names) fixed it.
- **Models hallucinate entities.** Every detected value must appear verbatim in the text, or it's dropped.
- **One person, one placeholder.** "Ananya Rao" and later "Ananya" must map to the same `[PERSON_n]`, or the cloud thinks there are two people.
- **Cloud model availability.** Newer models were closed to new projects or hung on the free tier, so the cloud step walks a fallback list and Remote Config can switch models instantly.
- **Never leaking through the fallback.** Hybrid fallback is great for answers but dangerous for raw text, which is why detection is `ONLY_ON_DEVICE` and the local answer path aborts if the source turns out to be the cloud.

## Who it's for
Patients and carers reading discharge summaries, tenants facing notices, employees writing complaints, and anyone handling a bank dispute: people who need a capable model's help with documents they shouldn't hand over whole.

## What's next
- A Chrome extension that veils text right inside any chatbot's input box.
- Android with Gemini Nano through the same SDK, for photos of letters.
- Custom "always veil" lists (your family's names, your employer).
```

## Built with
firebase, firebase-ai-logic, gemini-nano, gemini, chrome-built-in-ai, prompt-api, firebase-app-check, firebase-authentication, cloud-firestore, firebase-remote-config, firebase-hosting, typescript, vite, html, css

## AI tools used
I built Veil with Claude Code as a coding assistant. It helped write and test the code, set up the Firebase project, and debug the cloud model issues. I reviewed and tested every part myself.

---

## Demo video script (about 2:30, record in Chrome with Gemini Nano)

| Time | Screen | Voiceover |
|---|---|---|
| 0:00–0:15 | Landing page, Gemini Nano pill | "People paste their most private documents into AI chatbots every day. Veil lets you use a powerful cloud model without telling it who you are." |
| 0:15–0:35 | Click **Hospital discharge**, then **Veil it** | "Here's a real-looking discharge summary. When I click Veil it, Gemini Nano runs on my device, in ONLY_ON_DEVICE mode, and finds the names, IDs, dates and address." |
| 0:35–1:00 | Review panes; click a highlight, select a word | "On the left is my text. It never leaves. On the right is exactly what the cloud will see: placeholders, but the medicines and instructions are still there. I can unveil anything, or select more to hide." |
| 1:00–1:30 | **Send veiled text to Gemini**, answer streams | "Now Gemini in the cloud explains it, using only placeholders. Back on my device, Veil puts my real details back. The highlighted dates and names were restored locally." |
| 1:30–1:45 | Toggle **What the cloud wrote** | "This is what the cloud actually saw. No names, no IDs." |
| 1:45–2:00 | Scroll to **Privacy receipt** and **Your receipts** | "Every request gets a privacy receipt in Firestore: characters sent, details veiled, real values sent: zero." |
| 2:00–2:20 | **Bank dispute**, then **Answer on this device only** | "For short tasks I can stay fully on device with PREFER_ON_DEVICE. Sent to the cloud: nothing." |
| 2:20–2:30 | Architecture strip at the top | "Three inference modes, one SDK: Firebase AI Logic. Veil: ask the cloud without telling it who you are." |

YouTube title: **Veil: ask the cloud without telling it who you are (Firebase AI Logic hybrid inference)**

## Main technology requirement (as submitted)
Veil's AI runs entirely on Firebase AI Logic hybrid inference (`firebase/ai`, Gemini Developer API backend), imported and called at runtime in `src/ai.ts`:
1. `ONLY_ON_DEVICE` (Gemini Nano in Chrome) detects private details in raw text, with JSON-Schema-constrained output. It never falls back to the cloud.
2. `PREFER_ON_DEVICE` answers short tasks locally. `inferenceSource` is checked on every chunk, and the request aborts if it would come from the cloud.
3. `ONLY_IN_CLOUD` (Gemini Flash-Lite) works on veiled text only, keeping placeholders verbatim; the real values are restored locally.

Supporting products: App Check, anonymous Auth + Firestore (privacy receipts, owner-only rules), Remote Config (model and routing limit), Hosting.
