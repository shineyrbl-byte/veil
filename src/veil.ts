// Veil's core: find sensitive values, swap them for placeholders, and swap them back.
// Pure functions only. Nothing here talks to a model or the network, so it's easy to test
// and it's the part that guarantees real values never leave the device.

export type Kind = "PERSON" | "DATE" | "ADDRESS" | "ID" | "PHONE" | "EMAIL" | "ORG" | "MONEY" | "OTHER";

export interface Entity {
  text: string;
  kind: Kind;
  source: "rule" | "model" | "you";
}

export interface VeilResult {
  veiled: string; // text that may leave the device
  vault: Map<string, string>; // placeholder → real value; never leaves the device
  entities: { placeholder: string; text: string; kind: Kind; source: Entity["source"] }[];
}

export const KIND_LABEL: Record<Kind, string> = {
  PERSON: "Name", DATE: "Date", ADDRESS: "Address", ID: "ID number", PHONE: "Phone",
  EMAIL: "Email", ORG: "Organisation", MONEY: "Amount", OTHER: "Private detail",
};

/**
 * Deterministic detectors. They always run, even when no on-device model is available,
 * so the obvious identifiers are caught no matter what.
 */
const RULES: { kind: Kind; re: RegExp }[] = [
  { kind: "EMAIL", re: /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g },
  // IDs before phones, so a long account number is labelled as an ID
  // Aadhaar (1234 5678 9012), SSN (123-45-6789), PAN (ABCDE1234F), and labelled IDs/record numbers
  { kind: "ID", re: /\b\d{4}\s\d{4}\s\d{4}\b|\b\d{3}-\d{2}-\d{4}\b|\b[A-Z]{5}\d{4}[A-Z]\b/g },
  { kind: "ID", re: /\b(?:MRN|UHID|ID|No|Number|Ref(?:erence)?|Account|A\/c|Policy|Case|CRN|Emp(?:loyee)?\s?ID|Roll)\b[:#.\s]+([A-Z0-9][A-Z0-9-/]{3,})/gi },
  { kind: "ID", re: /\b(?:ending|ending in|xx+)\s?(\d{4})\b/gi },
  { kind: "PHONE", re: /(?<![\w])(?:\+?\d{1,3}[\s-]?)?(?:\(\d{2,4}\)[\s-]?)?\d{3,5}[\s-]?\d{3,4}[\s-]?\d{0,4}(?![\w])/g },
  { kind: "DATE", re: /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{1,2}(?:st|nd|rd|th)?\s(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?(?:,?\s\d{4})?\b|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s\d{1,2}(?:,?\s\d{4})?\b/g },
  { kind: "MONEY", re: /(?:₹|Rs\.?|INR|\$|USD|£|€)\s?\d[\d,]*(?:\.\d+)?/g },
  // "Address: ..." to the end of the line, and street-address lines ending in an Indian PIN or US ZIP
  { kind: "ADDRESS", re: /\bAddress\s*[:\-]\s*([^\n]{6,})/gi },
  { kind: "ADDRESS", re: /^(?=[^\n]*\d)[^\n]{8,}?,\s?[^\n]*?\b\d{6}\b/gm },
  // Titles followed by capitalised words on the same line: Dr. Ananya Rao, Mrs Priya Sharma, Adv. Sunita Desai
  { kind: "PERSON", re: /\b(?:Dr|Mr|Mrs|Ms|Miss|Prof|Shri|Smt|Sri|Adv)\.?[ \t]+([A-Z][a-zA-Z'’-]+(?:[ \t]+[A-Z][a-zA-Z'’-]+){0,2})/g },
];

/** Values the rules find. For labelled patterns (capture group) only the value is kept. */
export function ruleEntities(text: string): Entity[] {
  const out: Entity[] = [];
  for (const { kind, re } of RULES) {
    for (const m of text.matchAll(re)) {
      const value = (m[1] ?? m[0]).trim();
      if (kind === "PHONE" && value.replace(/\D/g, "").length < 8) continue; // too short to be a phone number
      if (kind === "ID" && !/\d/.test(value)) continue; // IDs have digits; "NOTICE" isn't one
      if (value.length >= 3) out.push({ text: value, kind, source: "rule" });
    }
  }
  return out;
}

/** Clean up and de-duplicate entities. Longer matches win over shorter ones they contain. */
export function mergeEntities(text: string, lists: Entity[][]): Entity[] {
  const seen = new Map<string, Entity>();
  for (const list of lists) {
    for (const e of list) {
      const t = e.text.trim().replace(/[.,;:]+$/, "");
      if (t.length < 2 || !text.includes(t)) continue; // models sometimes invent text; only keep what's really there
      const key = t.toLowerCase();
      if (!seen.has(key)) seen.set(key, { ...e, text: t });
      else if (e.source === "you") seen.set(key, { ...e, text: t }); // your choice overrides
    }
  }
  const all = [...seen.values()].sort((a, b) => b.text.length - a.text.length);
  // Drop a shorter value only if it never appears outside the longer values that contain it
  return all.filter((e, i) => {
    const longer = all.slice(0, i).filter((l) => l.text.includes(e.text));
    if (!longer.length) return true;
    // "Ananya" inside "Ananya Rao" is the same person: veil() gives the first name the same placeholder
    if (e.kind === "PERSON" && longer.some((l) => l.kind === "PERSON")) return false;
    let rest = text;
    for (const l of longer) rest = rest.split(l.text).join(" ");
    return rest.includes(e.text);
  });
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replace every entity with a stable placeholder like [PERSON_1]. Same value → same placeholder. */
export function veil(text: string, entities: Entity[]): VeilResult {
  const counters: Partial<Record<Kind, number>> = {};
  const vault = new Map<string, string>();
  const list: VeilResult["entities"] = [];
  let veiled = text;
  // Longest first, so "Ananya Rao" is replaced before "Ananya"
  for (const e of [...entities].sort((a, b) => b.text.length - a.text.length)) {
    const re = new RegExp(`(?<![\\w])${escape(e.text)}(?![\\w])`, "g");
    if (!re.test(veiled)) continue;
    counters[e.kind] = (counters[e.kind] ?? 0) + 1;
    const placeholder = `[${e.kind}_${counters[e.kind]}]`;
    veiled = veiled.replace(new RegExp(`(?<![\\w])${escape(e.text)}(?![\\w])`, "g"), placeholder);
    vault.set(placeholder, e.text);
    list.push({ placeholder, text: e.text, kind: e.kind, source: e.source });
  }
  // A person's first name alone also gets their placeholder ("Ananya" after "Ananya Rao")
  for (const item of list.filter((x) => x.kind === "PERSON" && x.text.includes(" "))) {
    for (const part of item.text.split(/\s+/).filter((p) => /^[A-Z][a-z][a-z'’-]+$/.test(p) && !NOT_NAMES.has(p.toLowerCase()))) {
      veiled = veiled.replace(new RegExp(`(?<![\\w\\[])${escape(part)}(?![\\w])`, "g"), item.placeholder);
    }
  }
  return { veiled, vault, entities: list };
}

/** Put the real values back. Tolerates models that drop the brackets or change case. */
export function unveil(text: string, vault: Map<string, string>): string {
  let out = text;
  for (const [ph, real] of vault) {
    const inner = ph.slice(1, -1); // PERSON_1
    out = out.replace(new RegExp(`\\[\\s*${inner}\\s*\\]|\\b${inner}\\b`, "gi"), real);
  }
  return out;
}

/** Anything that still looks like an identifier after veiling. A last safety net before sending. */
export function leaks(veiled: string): Entity[] {
  return ruleEntities(veiled).filter((e) => !/^\[[A-Z]+_\d+\]$/.test(e.text));
}

/** Which placeholders the cloud answer used, to show the user how their details were handled. */
export function usedPlaceholders(answer: string, vault: Map<string, string>): string[] {
  return [...vault.keys()].filter((ph) => answer.toUpperCase().includes(ph.slice(1, -1)));
}

// Words that are often capitalised but aren't names
const NOT_NAMES = new Set(
  ("the a an and or of to for in on at by with from as is are was were be this that these those dear regards sincerely thanks thank yours " +
  "patient doctor hospital medical centre center clinic summary discharge diagnosis medication advice review notice date subject ref policy " +
  "account bank branch card email phone address contact emergency insurance owner flat apartment apartments residency road street main " +
  "employee team data client project sprint hr manager department to: re: january february march april may june july august september " +
  "october november december monday tuesday wednesday thursday friday saturday sunday tab tablet mg od bd sos opd lft india goa bengaluru " +
  "mangaluru panaji mumbai delhi chennai hyderabad pune kolkata online slack whatsapp customer care complaint security deposit maintenance " +
  "acute post diet wound return medication sea breeze apartments health star kasturba gastroenterology koramangala leave licence agreement adv").split(" "),
);

/**
 * A fallback for devices without an on-device model: pairs of capitalised words in the middle of
 * a sentence ("reporting to Arjun Mehta") are probably a person's name.
 */
export function nameGuesses(text: string): Entity[] {
  const out: Entity[] = [];
  const re = /(?<![\w'’])([A-Z][a-z][a-z'’-]*(?:[ \t]+[A-Z][a-z][a-z'’-]*){1,2})(?=[\s,.;:)'’]|$)/gm;
  for (const m of text.matchAll(re)) {
    const words = m[1].split(/\s+/);
    if (words.some((w) => NOT_NAMES.has(w.toLowerCase().replace(/['’]s$/, "")))) continue;
    out.push({ text: m[1], kind: "PERSON", source: "rule" });
  }
  return out;
}
