import { test } from "node:test";
import assert from "node:assert/strict";
import { ruleEntities, mergeEntities, veil, unveil, leaks, usedPlaceholders, type Entity } from "../src/veil.ts";

const letter = `Dear Dr. Meera Iyer,
Patient Ananya Rao (UHID: KMC-448812), DOB 14/03/1998, was admitted on 2 Nov 2026.
Contact: ananya.rao@gmail.com, +91 98450 12345. Aadhaar 1234 5678 9012.
Bill: ₹48,500. Ananya should rest for two weeks.`;

test("rules catch the obvious identifiers", () => {
  const found = ruleEntities(letter);
  const has = (kind: string, text: string) => found.some((e) => e.kind === kind && e.text === text);
  assert.ok(has("EMAIL", "ananya.rao@gmail.com"));
  assert.ok(has("PHONE", "+91 98450 12345"));
  assert.ok(has("ID", "1234 5678 9012"));
  assert.ok(has("ID", "KMC-448812"));
  assert.ok(has("DATE", "14/03/1998"));
  assert.ok(has("DATE", "2 Nov 2026"));
  assert.ok(has("MONEY", "₹48,500"));
  assert.ok(has("PERSON", "Meera Iyer"));
});

test("short numbers are not mistaken for phone numbers", () => {
  assert.equal(ruleEntities("Take 2 tablets, 500 mg, for 14 days").filter((e) => e.kind === "PHONE").length, 0);
});

test("merge drops invented text and keeps the longest match", () => {
  const model: Entity[] = [
    { text: "Ananya Rao", kind: "PERSON", source: "model" },
    { text: "Ananya", kind: "PERSON", source: "model" },
    { text: "Rahul Verma", kind: "PERSON", source: "model" }, // not in the text: hallucinated
  ];
  const merged = mergeEntities(letter, [model]);
  assert.deepEqual(merged.map((e) => e.text), ["Ananya Rao"]);
});

test("veil swaps values for stable placeholders, including first names", () => {
  const ents = mergeEntities(letter, [ruleEntities(letter), [{ text: "Ananya Rao", kind: "PERSON", source: "model" }]]);
  const r = veil(letter, ents);
  assert.ok(!r.veiled.includes("Ananya"), r.veiled);
  assert.ok(!r.veiled.includes("Meera"));
  assert.ok(!r.veiled.includes("98450"));
  assert.ok(!r.veiled.includes("1234 5678 9012"));
  assert.match(r.veiled, /\[PERSON_\d\] should rest/);
  assert.equal(leaks(r.veiled).length, 0);
});

test("unveil restores the real values, even if the model drops the brackets", () => {
  const vault = new Map([["[PERSON_1]", "Ananya Rao"], ["[DATE_2]", "2 Nov 2026"]]);
  assert.equal(unveil("[PERSON_1] was admitted on [DATE_2].", vault), "Ananya Rao was admitted on 2 Nov 2026.");
  assert.equal(unveil("Dear person_1, since DATE_2", vault), "Dear Ananya Rao, since 2 Nov 2026");
  assert.deepEqual(usedPlaceholders("Hi PERSON_1", vault), ["[PERSON_1]"]);
});

test("round trip: veil then unveil gives back the original", () => {
  const ents = mergeEntities(letter, [ruleEntities(letter)]);
  const r = veil(letter, ents);
  assert.equal(unveil(r.veiled, r.vault), letter);
});

import { nameGuesses } from "../src/veil.ts";
import { SAMPLES } from "../src/samples.ts";

test("name guesses find mid-sentence names but not ordinary capitalised words", () => {
  const found = nameGuesses("I report to Arjun Mehta, and Sana Qureshi saw it. Kasturba Medical Centre.").map((e) => e.text);
  assert.ok(found.includes("Arjun Mehta"));
  assert.ok(found.includes("Sana Qureshi"));
  assert.ok(!found.some((f) => f.includes("Medical")));
});

test("every sample: rules alone leave no obvious identifier behind", () => {
  for (const s of SAMPLES) {
    const r = veil(s.text, mergeEntities(s.text, [ruleEntities(s.text), nameGuesses(s.text)]));
    assert.equal(leaks(r.veiled).length, 0, `${s.id}: ${leaks(r.veiled).map((e) => e.text).join(", ")}`);
    assert.ok(r.entities.length >= 4, `${s.id} veiled only ${r.entities.length}`);
    assert.equal(unveil(r.veiled, r.vault).length > 0, true);
  }
});
