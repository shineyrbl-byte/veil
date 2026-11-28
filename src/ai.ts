// The hybrid part. Three different inference modes, each chosen for a reason:
//
//  1. findPrivate()  ONLY_ON_DEVICE   Reading raw sensitive text. It must never fall back to the cloud.
//  2. askLocal()     PREFER_ON_DEVICE Short, simple tasks on raw text. If there's no local model,
//                                     we don't fall back with raw text; the caller veils first.
//  3. askCloud()     ONLY_IN_CLOUD    The hard thinking, on veiled text only.
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, type GenerativeModel } from "firebase/ai";
import { app, settings } from "./firebase";
import type { Entity, Kind } from "./veil";

const ai = getAI(app, { backend: new GoogleAIBackend() });

// English text in and out: tells Chrome which on-device model capabilities we need
const TEXT_EN = {
  expectedInputs: [{ type: "text" as const, languages: ["en"] }],
  expectedOutputs: [{ type: "text" as const, languages: ["en"] }],
};

const KINDS: Kind[] = ["PERSON", "DATE", "ADDRESS", "ID", "PHONE", "EMAIL", "ORG", "MONEY", "OTHER"];

// JSON Schema that constrains Gemini Nano's output (Chrome Prompt API responseConstraint)
const findSchema = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: { text: { type: "string" }, kind: { type: "string", enum: KINDS } },
        required: ["text", "kind"],
      },
    },
  },
  required: ["items"],
};

let detector: GenerativeModel | null = null;
let local: GenerativeModel | null = null;

function detectorModel() {
  return (detector ??= getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: TEXT_EN,
      promptOptions: { responseConstraint: findSchema },
    },
  }));
}
function localModel() {
  return (local ??= getGenerativeModel(ai, {
    mode: InferenceMode.PREFER_ON_DEVICE,
    onDeviceParams: { createOptions: TEXT_EN },
    inCloudParams: { model: settings.cloudModel },
  }));
}
// If the configured model is slow or unavailable on this project's tier, fall back down this list.
const CLOUD_FALLBACKS = ["gemini-flash-lite-latest", "gemini-flash-latest"];
const cloudModels = new Map<string, GenerativeModel>();
function cloudModel(name = settings.cloudModel) {
  let m = cloudModels.get(name);
  if (!m) {
    m = getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: {
        model: name,
        systemInstruction:
          "You help people understand and act on personal documents. Some details have been replaced with placeholders like [PERSON_1], [DATE_2] or [ID_1]. " +
          "Use the placeholders exactly as written, brackets included, wherever you refer to those details. Never guess or invent the real values. " +
          "Write clearly and kindly, in plain language, with short paragraphs or bullet points.",
      },
    }, { timeout: 45_000 });
    cloudModels.set(name, m);
  }
  return m;
}

export type Availability = "available" | "downloadable" | "downloading" | "unavailable" | "unsupported";

/** Is Chrome's built-in model (Gemini Nano) ready on this device? */
export async function localAvailability(): Promise<Availability> {
  const LM = (globalThis as unknown as { LanguageModel?: { availability: (o?: object) => Promise<string> } }).LanguageModel;
  if (!LM) return "unsupported";
  try {
    return (await LM.availability({ expectedInputs: [{ type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }] })) as Availability;
  } catch {
    return "unavailable";
  }
}

/** Start downloading Gemini Nano (needs a click, as Chrome requires a user gesture). */
export async function downloadLocal(onProgress: (p: number) => void): Promise<boolean> {
  const LM = (globalThis as unknown as { LanguageModel?: { create: (o: object) => Promise<{ destroy(): void }> } }).LanguageModel;
  if (!LM) return false;
  try {
    const s = await LM.create({
      monitor(m: EventTarget) {
        m.addEventListener("downloadprogress", (e) => onProgress((e as unknown as { loaded: number }).loaded));
      },
    });
    s.destroy();
    return true;
  } catch {
    return false;
  }
}

/** On-device only: find names, IDs and other private details in raw text. */
export async function findPrivate(text: string): Promise<{ entities: Entity[]; source: string }> {
  const prompt =
    "Find the details in the text below that identify a specific real person or their accounts. Only these kinds:\n" +
    "PERSON: people's names. DATE: dates of birth and other dates tied to the person. ADDRESS: street addresses. " +
    "ID: ID, account, policy, record or reference numbers. PHONE. EMAIL. ORG: the person's employer, school, hospital or bank. MONEY: amounts.\n" +
    "Do NOT include medicines, doses, diagnoses, symptoms, instructions, advice, legal clauses or general wording. " +
    "Those are needed to help the person and are not identifying. Copy each detail exactly as written, as short as possible " +
    "(just the name or number, without labels like 'Patient:' or 'UHID:').\n" +
    'Return JSON: {"items":[{"text":"...","kind":"PERSON|DATE|ADDRESS|ID|PHONE|EMAIL|ORG|MONEY"}]}.\n\nTEXT:\n' + text;
  const res = await detectorModel().generateContent(prompt);
  const raw = res.response.text().trim().replace(/^```(?:json)?|```$/g, "");
  const parsed = JSON.parse(raw) as { items?: { text?: string; kind?: string }[] };
  const entities = (parsed.items ?? [])
    .filter((i) => i.text && typeof i.text === "string")
    .map((i) => ({ ...i, text: i.text!.replace(/^(?:patient|name|uhid|dob|address|consultant|account(?: holder)?|email|phone|to|from)\s*[:\-]\s*/i, "") }))
    // A Nano quirk: it sometimes returns whole sentences or medication lines. Real identifiers are short.
    .filter((i) => i.text.split(/\s+/).length <= (i.kind === "ADDRESS" ? 14 : 6))
    .filter((i) => !/\b(?:mg|ml|tab\.?|tablet|cap\.?|daily|OD|BD|TDS|SOS|diet|weeks?|days?)\b/i.test(i.text) || i.kind === "DATE")
    .map((i) => ({ text: i.text!, kind: (KINDS.includes(i.kind as Kind) ? i.kind : "OTHER") as Kind, source: "model" as const }));
  return { entities, source: res.response.inferenceSource ?? "on_device" };
}

/** A short task done locally, on raw text. Returns null if the answer would have come from the cloud. */
export async function askLocal(task: string, text: string, onChunk: (s: string) => void): Promise<{ text: string; source: string } | null> {
  const prompt = `${task}\n\nKeep it short and in plain language.\n\nTEXT:\n${text}`;
  const stream = await localModel().generateContentStream(prompt);
  let out = "";
  let source = "";
  for await (const chunk of stream.stream) {
    source ||= chunk.inferenceSource ?? "";
    if (source === "in_cloud") return null; // never let raw text go to the cloud through the fallback
    out += chunk.text();
    onChunk(out);
  }
  const final = await stream.response;
  return { text: out, source: final.inferenceSource ?? source ?? "on_device" };
}

/** Cloud only, veiled text only. Streams the answer, and moves down the fallback list if a model
 *  is unavailable, rate-limited or too slow on this project's tier. */
export async function askCloud(task: string, veiledText: string, onChunk: (s: string) => void): Promise<{ text: string; source: string; model: string }> {
  const prompt = `TASK: ${task}\n\nDOCUMENT:\n${veiledText}`;
  const names = [...new Set([settings.cloudModel, ...CLOUD_FALLBACKS])];
  let lastErr: unknown;
  for (const name of names) {
    let out = "";
    try {
      const stream = await cloudModel(name).generateContentStream(prompt);
      for await (const chunk of stream.stream) {
        out += chunk.text();
        onChunk(out);
      }
      const final = await stream.response;
      if (out.trim()) return { text: out, source: final.inferenceSource ?? "in_cloud", model: name };
    } catch (e) {
      if (out.trim()) return { text: out, source: "in_cloud", model: name }; // keep what already arrived
      lastErr = e;
      console.warn(`Veil: ${name} failed, trying the next model`, e);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("No cloud model answered.");
}
