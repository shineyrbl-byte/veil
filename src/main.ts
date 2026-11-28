import "./style.css";
import { SAMPLES } from "./samples";
import { KIND_LABEL, leaks, mergeEntities, nameGuesses, ruleEntities, unveil, veil, type Entity, type Kind, type VeilResult } from "./veil";
import { askCloud, askLocal, downloadLocal, findPrivate, localAvailability, type Availability } from "./ai";
import { appCheckOn, loadSettings, recentReceipts, saveReceipt, settings, whenSignedIn, type Receipt } from "./firebase";

// ---------- state ----------
const state = {
  text: "",
  task: "",
  local: "unsupported" as Availability,
  downloading: -1,
  online: navigator.onLine,
  uid: null as string | null,
  // detection
  phase: "edit" as "edit" | "detecting" | "review" | "answering" | "done",
  modelEntities: [] as Entity[],
  ruleList: [] as Entity[],
  yours: [] as Entity[],
  allowed: new Set<string>(), // values you chose not to veil
  detectSource: "",
  detectNote: "",
  result: null as VeilResult | null,
  // answer
  route: "" as "" | "local" | "veiled-cloud",
  answerRaw: "",
  answerSource: "",
  showRaw: false,
  error: "",
  receipts: [] as (Receipt & { id: string })[],
};

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
const KIND_CLASS: Record<Kind, string> = {
  PERSON: "k-person", DATE: "k-date", ADDRESS: "k-address", ID: "k-id", PHONE: "k-phone", EMAIL: "k-email", ORG: "k-org", MONEY: "k-money", OTHER: "k-other",
};

// ---------- veiling ----------
function currentEntities(): Entity[] {
  return mergeEntities(state.text, [state.yours, state.modelEntities, state.ruleList]).filter((e) => !state.allowed.has(e.text.toLowerCase()));
}
function recompute() {
  state.result = veil(state.text, currentEntities());
}

async function detect() {
  state.text = ($("#doc") as HTMLTextAreaElement).value;
  state.task = ($("#task") as HTMLInputElement).value.trim() || "Explain this in plain words.";
  if (!state.text.trim()) return;
  state.phase = "detecting";
  state.error = "";
  state.allowed.clear();
  state.yours = [];
  state.answerRaw = "";
  state.route = "";
  render();
  state.ruleList = [...ruleEntities(state.text), ...nameGuesses(state.text)];
  state.modelEntities = [];
  state.detectSource = "rules";
  state.detectNote = "";
  if (state.local === "available") {
    try {
      const r = await findPrivate(state.text);
      state.modelEntities = r.entities;
      state.detectSource = r.source === "on_device" ? "on_device" : "rules";
    } catch (e) {
      state.detectNote = `Gemini Nano couldn't read this one (${(e as Error).message.slice(0, 80)}), so built-in rules did the veiling.`;
    }
  } else {
    state.detectNote = "No on-device model here, so built-in rules veiled the obvious details. Select any other word to veil it yourself.";
  }
  recompute();
  state.phase = "review";
  render();
  $("#review")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function toggleValue(value: string) {
  const key = value.toLowerCase();
  if (state.allowed.has(key)) state.allowed.delete(key);
  else if (state.result?.entities.some((e) => e.text.toLowerCase() === key)) state.allowed.add(key);
  recompute();
  render();
}

function veilSelection(value: string) {
  const v = value.trim();
  if (v.length < 2 || !state.text.includes(v)) return;
  state.allowed.delete(v.toLowerCase());
  state.yours.push({ text: v, kind: "OTHER", source: "you" });
  recompute();
  render();
}

// ---------- answering ----------
async function answerLocal() {
  state.phase = "answering";
  state.route = "local";
  state.answerSource = "";
  state.answerRaw = "";
  state.error = "";
  render();
  try {
    const r = await askLocal(state.task, state.text, (s) => { state.answerRaw = s; paintAnswer(); });
    if (!r) {
      state.error = "Gemini Nano wasn't available after all, so nothing was sent. Use the veiled cloud route instead.";
      state.phase = "review";
    } else {
      state.answerSource = r.source;
      state.phase = "done";
      await record();
    }
  } catch (e) {
    state.error = `On-device answer failed: ${(e as Error).message}`;
    state.phase = "review";
  }
  render();
}

async function answerCloud() {
  if (!state.result) return;
  const leftover = leaks(state.result.veiled);
  if (leftover.length) {
    state.error = `Still looks identifying: ${leftover.map((l) => l.text).join(", ")}. Veil it or tap it again before sending.`;
    render();
    return;
  }
  state.phase = "answering";
  state.route = "veiled-cloud";
  state.answerSource = "";
  state.answerRaw = "";
  state.error = "";
  render();
  try {
    const r = await askCloud(state.task, state.result.veiled, (s) => { state.answerRaw = s; paintAnswer(); });
    state.answerSource = r.source;
    state.phase = "done";
    await record();
  } catch (e) {
    state.error = `The cloud model couldn't answer: ${(e as Error).message}`;
    state.phase = "review";
  }
  render();
}

async function record() {
  if (!state.uid || !state.result) return;
  const kinds: Record<string, number> = {};
  for (const e of state.result.entities) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  const receipt: Receipt = {
    task: state.task.slice(0, 200),
    route: state.route as Receipt["route"],
    sentText: state.route === "veiled-cloud" ? state.result.veiled : null,
    veiledCount: state.result.entities.length,
    kinds,
    detectSource: state.detectSource,
    answerSource: state.answerSource,
  };
  await saveReceipt(state.uid, receipt);
  state.receipts = await recentReceipts(state.uid);
}

// ---------- rendering helpers ----------
/** Original text with veiled values highlighted. Click a highlight to un-veil it. */
function highlightOriginal(): string {
  const ents = state.result?.entities ?? [];
  const allowedHere = mergeEntities(state.text, [state.yours, state.modelEntities, state.ruleList]).filter((e) => state.allowed.has(e.text.toLowerCase()));
  const spans: { start: number; end: number; cls: string; title: string; text: string }[] = [];
  const taken = new Uint8Array(state.text.length);
  const mark = (text: string, cls: string, title: string) => {
    let i = state.text.indexOf(text);
    while (i >= 0) {
      if (!taken.slice(i, i + text.length).some(Boolean)) {
        taken.fill(1, i, i + text.length);
        spans.push({ start: i, end: i + text.length, cls, title, text });
      }
      i = state.text.indexOf(text, i + text.length);
    }
  };
  for (const e of [...ents].sort((a, b) => b.text.length - a.text.length)) mark(e.text, `veiled ${KIND_CLASS[e.kind]}`, `${KIND_LABEL[e.kind]} → ${e.placeholder}. Click to send as-is.`);
  for (const e of allowedHere) mark(e.text, "allowed", "You chose to send this as-is. Click to veil it again.");
  spans.sort((a, b) => a.start - b.start);
  let html = "", at = 0;
  for (const s of spans) {
    html += esc(state.text.slice(at, s.start));
    html += `<mark class="${s.cls}" data-v="${esc(s.text)}" title="${esc(s.title)}" tabindex="0">${esc(s.text)}</mark>`;
    at = s.end;
  }
  return html + esc(state.text.slice(at));
}

/** The veiled text with placeholders as chips. */
function highlightVeiled(veiled: string): string {
  return esc(veiled).replace(/\[([A-Z]+)_(\d+)\]/g, (_, kind: Kind, n: string) => `<span class="ph ${KIND_CLASS[kind] ?? ""}">${kind}_${n}</span>`);
}

/** Minimal, safe Markdown: paragraphs, bullets, numbered lists, bold, italics. */
function md(src: string): string {
  const lines = esc(src).split("\n");
  let html = "", list: "" | "ul" | "ol" = "";
  const close = () => { if (list) { html += `</${list}>`; list = ""; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const b = line.match(/^\s*[-*•]\s+(.*)/), n = line.match(/^\s*\d+[.)]\s+(.*)/), h = line.match(/^#{1,4}\s+(.*)/);
    if (b || n) {
      const want = b ? "ul" : "ol";
      if (list !== want) { close(); html += `<${want}>`; list = want; }
      html += `<li>${(b ?? n)![1]}</li>`;
    } else if (h) { close(); html += `<h4>${h[1]}</h4>`; }
    else if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { close(); html += "<hr>"; }
    else if (!line.trim()) { close(); }
    else { close(); html += `<p>${line}</p>`; }
  }
  close();
  return html
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<em>$2</em>");
}

/** The cloud's answer with real values restored and highlighted. */
function answerHtml(): string {
  if (state.route === "local" || !state.result) return md(state.answerRaw);
  if (state.showRaw) return md(state.answerRaw).replace(/\[([A-Z]+)_(\d+)\]/g, (_, k: Kind, n) => `<span class="ph ${KIND_CLASS[k] ?? ""}">${k}_${n}</span>`);
  // Swap placeholders for markers first, render Markdown, then put the real values in
  const vault = state.result.vault;
  let text = state.answerRaw;
  const keys = [...vault.keys()];
  keys.forEach((ph, i) => {
    const inner = ph.slice(1, -1);
    text = text.replace(new RegExp(`\\[\\s*${inner}\\s*\\]|\\b${inner}\\b`, "gi"), `\u0001${i}\u0002`);
  });
  return md(text).replace(/\u0001(\d+)\u0002/g, (_, i) => {
    const ph = keys[+i];
    const kind = ph.slice(1, ph.lastIndexOf("_")) as Kind;
    return `<mark class="restored ${KIND_CLASS[kind] ?? ""}" title="The cloud saw ${esc(ph)}">${esc(vault.get(ph)!)}</mark>`;
  });
}

function paintAnswer() {
  const el = document.getElementById("answer-body");
  if (el) el.innerHTML = answerHtml() + (state.phase === "answering" ? '<span class="caret"></span>' : "");
}

function statusPill(): string {
  switch (state.local) {
    case "available": return `<span class="pill ok">● Gemini Nano ready on this device</span>`;
    case "downloadable": return `<button class="pill warn" data-act="download">⬇ Get Gemini Nano (one-time download)</button>`;
    case "downloading": return `<span class="pill warn">⬇ Downloading Gemini Nano${state.downloading >= 0 ? ` ${Math.round(state.downloading * 100)}%` : "…"}</span>`;
    default: return `<span class="pill off" title="Chrome's built-in AI isn't available in this browser. Veil falls back to built-in rules for detection.">○ No on-device model here</span>`;
  }
}

function sourceBadge(src: string): string {
  if (src === "on_device") return `<span class="src dev">on device</span>`;
  if (src === "in_cloud") return `<span class="src cloud">in cloud</span>`;
  return `<span class="src rules">built-in rules</span>`;
}

// ---------- render ----------
function render() {
  const r = state.result;
  const canLocal = state.local === "available";
  const short = words(state.text) <= settings.localWordLimit;
  const leftovers = r ? leaks(r.veiled) : [];
  const counts: Partial<Record<Kind, number>> = {};
  r?.entities.forEach((e) => (counts[e.kind] = (counts[e.kind] ?? 0) + 1));
  const sentChars = r ? r.veiled.length : 0;

  $("#app").innerHTML = `
  <header class="top">
    <div class="brand"><span class="logo">🎭</span><div><h1>Veil</h1><p>Ask the cloud without telling it who you are.</p></div></div>
    <div class="status">
      ${statusPill()}
      <span class="pill ${state.online ? "cloud" : "off"}">${state.online ? `☁ ${esc(settings.cloudModel)}` : "☁ Offline: on-device only"}</span>
      ${appCheckOn ? `<span class="pill ok" title="Firebase App Check protects the AI endpoints">🛡 App Check</span>` : ""}
    </div>
  </header>

  <section class="how">
    <div class="step"><b>1</b><span><strong>On your device</strong>, Gemini Nano finds names, IDs, dates and addresses.</span></div>
    <div class="arrow">→</div>
    <div class="step"><b>2</b><span>They become <span class="ph k-person">PERSON_1</span> placeholders. <strong>You see exactly what leaves.</strong></span></div>
    <div class="arrow">→</div>
    <div class="step"><b>3</b><span><strong>In the cloud</strong>, Gemini does the hard thinking on the veiled text.</span></div>
    <div class="arrow">→</div>
    <div class="step"><b>4</b><span><strong>Back on your device</strong>, your real details are put back.</span></div>
  </section>

  <main>
    <section class="card input">
      <div class="card-head"><h2>Paste something private</h2><span class="muted">It stays on this device until you say so.</span></div>
      <div class="samples">${SAMPLES.map((s) => `<button class="chip" data-sample="${s.id}">${s.emoji} ${esc(s.label)}</button>`).join("")}</div>
      <textarea id="doc" rows="11" placeholder="A medical report, a legal notice, a complaint, a bank statement…" ${state.phase === "detecting" || state.phase === "answering" ? "disabled" : ""}>${esc(state.text)}</textarea>
      <label class="label" for="task">What do you want help with?</label>
      <div class="row">
        <input id="task" value="${esc(state.task)}" placeholder="e.g. Explain this in plain words and tell me what to do next" />
        <button class="btn primary" data-act="veil" ${state.phase === "detecting" || state.phase === "answering" ? "disabled" : ""}>${state.phase === "detecting" ? "Veiling on device…" : "🎭 Veil it"}</button>
      </div>
    </section>

    ${r && state.phase !== "edit" && state.phase !== "detecting" ? `
    <section class="card review" id="review">
      <div class="card-head">
        <h2>Review what leaves your device</h2>
        <span class="muted">Found by ${sourceBadge(state.detectSource)} · ${r.entities.length} detail${r.entities.length === 1 ? "" : "s"} veiled</span>
      </div>
      ${state.detectNote ? `<p class="note">${esc(state.detectNote)}</p>` : ""}
      <div class="panes">
        <div class="pane">
          <div class="pane-head">🔒 Your text <span class="muted">· never sent</span></div>
          <pre id="orig" class="doc">${highlightOriginal()}</pre>
          <p class="hint">Click a highlight to send it as-is. Select any other words to veil them.</p>
        </div>
        <div class="pane cloudside">
          <div class="pane-head">☁ What the cloud will see <span class="muted">· ${sentChars.toLocaleString()} characters</span></div>
          <pre class="doc">${highlightVeiled(r.veiled)}</pre>
          <div class="kinds">${Object.entries(counts).map(([k, n]) => `<span class="ph ${KIND_CLASS[k as Kind]}">${n} × ${esc(KIND_LABEL[k as Kind])}</span>`).join("")}</div>
        </div>
      </div>
      ${leftovers.length ? `<p class="warn-box">⚠ Still looks identifying: ${leftovers.map((l) => `<b>${esc(l.text)}</b>`).join(", ")}</p>` : ""}
      ${state.error ? `<p class="warn-box">${esc(state.error)}</p>` : ""}
      <div class="routes">
        <button class="btn primary" data-act="cloud" ${!state.online || state.phase === "answering" ? "disabled" : ""}>
          ☁ Send veiled text to Gemini <small>${state.online ? "best for long or tricky tasks" : "you're offline"}</small>
        </button>
        <button class="btn ${canLocal && short ? "primary-alt" : ""}" data-act="local" ${!canLocal || state.phase === "answering" ? "disabled" : ""}>
          🔒 Answer on this device only <small>${canLocal ? (short ? "nothing is sent at all" : "slower and simpler for long text") : "needs Gemini Nano"}</small>
        </button>
      </div>
      ${canLocal && short ? `<p class="hint center">This is short, so Gemini Nano can handle it alone. Nothing would leave your device.</p>` : ""}
    </section>` : ""}

    ${state.route ? `
    <section class="card answer" id="answer">
      <div class="card-head">
        <h2>${state.phase === "answering" ? "Thinking…" : "Your answer"}</h2>
        <span class="muted">${state.route === "local" ? `Answered ${sourceBadge(state.answerSource || "on_device")}, nothing sent` : `Answered ${sourceBadge("in_cloud")} on veiled text · details restored ${sourceBadge("on_device")}`}</span>
      </div>
      ${state.route === "veiled-cloud" && state.phase === "done" ? `<div class="toggle"><button class="${state.showRaw ? "" : "on"}" data-raw="0">With my details</button><button class="${state.showRaw ? "on" : ""}" data-raw="1">What the cloud wrote</button></div>` : ""}
      <div id="answer-body" class="answer-body"></div>
      ${state.phase === "done" ? `
      <div class="receipt">
        <h3>🧾 Privacy receipt</h3>
        <ul>
          <li><span>Sent to the cloud</span><b>${state.route === "local" ? "nothing" : `${sentChars.toLocaleString()} characters, veiled`}</b></li>
          <li><span>Details veiled</span><b>${r?.entities.length ?? 0}</b></li>
          <li><span>Real values sent</span><b class="good">0</b></li>
          <li><span>Detection</span><b>${sourceBadge(state.detectSource)}</b></li>
          <li><span>Answer</span><b>${sourceBadge(state.answerSource || (state.route === "local" ? "on_device" : "in_cloud"))}</b></li>
        </ul>
        <p class="muted small">Saved to your receipts (veiled text only; the real values were never stored anywhere).</p>
        <div class="row"><button class="btn" data-act="copy">📋 Copy answer</button><button class="btn ghost" data-act="new">Start again</button></div>
      </div>` : ""}
    </section>` : ""}

    ${state.receipts.length ? `
    <section class="card receipts">
      <div class="card-head"><h2>🧾 Your receipts</h2><span class="muted">Everything that ever left this browser through Veil</span></div>
      <ul class="rlist">${state.receipts.map((rc) => `
        <li>
          <div><b>${esc(rc.task)}</b><span class="muted small"> · ${rc.veiledCount} veiled · ${rc.route === "local" ? "nothing sent" : "veiled text sent"}</span></div>
          ${rc.sentText ? `<details><summary>See exactly what was sent</summary><pre class="doc small">${highlightVeiled(rc.sentText)}</pre></details>` : ""}
        </li>`).join("")}</ul>
    </section>` : ""}
  </main>

  <footer class="foot">
    <p>Built with Firebase AI Logic hybrid inference (Gemini Nano on device, Gemini in the cloud), App Check, Auth, Firestore and Remote Config.</p>
    <p class="muted small">Veil catches common identifiers, but always check the right-hand pane before sending. Not for emergencies or legal and medical decisions on its own. <a href="https://github.com/shineyrbl-byte/veil" target="_blank" rel="noreferrer">Source on GitHub</a></p>
  </footer>
  <button id="veil-sel" class="floating" hidden>🎭 Veil this</button>`;

  paintAnswer();
}

// ---------- events ----------
document.addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  const sample = t.closest<HTMLElement>("[data-sample]")?.dataset.sample;
  if (sample) {
    const s = SAMPLES.find((x) => x.id === sample)!;
    state.text = s.text;
    state.task = s.task;
    state.phase = "edit";
    state.result = null;
    state.route = "";
    render();
    return;
  }
  const mark = t.closest<HTMLElement>("#orig mark");
  if (mark?.dataset.v) { toggleValue(mark.dataset.v); return; }
  const raw = t.closest<HTMLElement>("[data-raw]")?.dataset.raw;
  if (raw) { state.showRaw = raw === "1"; render(); return; }
  if (t.id === "veil-sel") { veilSelection(t.dataset.v ?? ""); return; }
  const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
  if (act === "veil") await detect();
  else if (act === "cloud") await answerCloud();
  else if (act === "local") await answerLocal();
  else if (act === "copy") {
    const text = state.route === "veiled-cloud" && state.result ? unveil(state.answerRaw, state.result.vault) : state.answerRaw;
    await navigator.clipboard?.writeText(text).catch(() => {});
    t.textContent = "✓ Copied";
  } else if (act === "new") {
    Object.assign(state, { text: "", task: "", phase: "edit", result: null, route: "", answerRaw: "", error: "" });
    render();
    scrollTo({ top: 0, behavior: "smooth" });
  } else if (act === "download") {
    state.local = "downloading";
    render();
    const ok = await downloadLocal((p) => { state.downloading = p; render(); });
    state.local = ok ? await localAvailability() : "downloadable";
    render();
  }
});

// Keep typed text in state so re-renders don't lose it
document.addEventListener("input", (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "doc") state.text = (t as HTMLTextAreaElement).value;
  if (t.id === "task") state.task = (t as HTMLInputElement).value;
});

// Select words in your text to veil them
document.addEventListener("mouseup", () => {
  const btn = document.getElementById("veil-sel") as HTMLButtonElement | null;
  if (!btn) return;
  const sel = getSelection();
  const orig = document.getElementById("orig");
  const text = sel?.toString().trim() ?? "";
  if (!sel || !orig || !text || text.length > 80 || !orig.contains(sel.anchorNode)) { btn.hidden = true; return; }
  const rect = sel.getRangeAt(0).getBoundingClientRect();
  btn.dataset.v = text;
  btn.style.left = `${rect.left + rect.width / 2 + scrollX}px`;
  btn.style.top = `${rect.top + scrollY - 44}px`;
  btn.hidden = false;
});

addEventListener("online", () => { state.online = true; render(); });
addEventListener("offline", () => { state.online = false; render(); });

// ---------- start ----------
render();
(async () => {
  await loadSettings();
  state.local = await localAvailability();
  render();
  const user = await whenSignedIn();
  state.uid = user?.uid ?? null;
  if (state.uid) { state.receipts = await recentReceipts(state.uid); render(); }
})();
