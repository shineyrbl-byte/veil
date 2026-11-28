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
let cloud: GenerativeModel | null = null;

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
function cloudModel() {
  return (cloud ??= getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: {
      model: settings.cloudModel,
      systemInstruction:
        "You help people understand and act on personal documents. Some details have been replaced with placeholders like [PERSON_1], [DATE_2] or [ID_1]. " +
        "Use the placeholders exactly as written, brackets included, wherever you refer to those details. Never guess or invent the real values. " +
        "Write clearly and kindly, in plain language, with short paragraphs or bullet points.",
    },
  }));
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
    "List every private detail in the text below that could identify a real person or their accounts: " +
    "people's names, dates of birth and other personal dates, street addresses, ID, account, policy or record numbers, phone numbers, emails, " +
    "employers or schools, and money amounts. Copy each one exactly as it appears. " +
    "Return JSON: {\"items\":[{\"text\":\"...\",\"kind\":\"PERSON|DATE|ADDRESS|ID|PHONE|EMAIL|ORG|MONEY|OTHER\"}]}.\n\nTEXT:\n" + text;
  const res = await detectorModel().generateContent(prompt);
  const raw = res.response.text().trim().replace(/^```(?:json)?|```$/g, "");
  const parsed = JSON.parse(raw) as { items?: { text?: string; kind?: string }[] };
  const entities = (parsed.items ?? [])
    .filter((i) => i.text && typeof i.text === "string")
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

/** Cloud only, veiled text only. Streams the answer as it arrives. */
export async function askCloud(task: string, veiledText: string, onChunk: (s: string) => void): Promise<{ text: string; source: string }> {
  const stream = await cloudModel().generateContentStream(`TASK: ${task}\n\nDOCUMENT:\n${veiledText}`);
  let out = "";
  for await (const chunk of stream.stream) {
    out += chunk.text();
    onChunk(out);
  }
  const final = await stream.response;
  return { text: out, source: final.inferenceSource ?? "in_cloud" };
}
