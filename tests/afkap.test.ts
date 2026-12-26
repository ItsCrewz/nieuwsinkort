import { eindigtNetjes, herstelAlineas, herstelMeer, herstelTekst, kapOpZin, puntKlaar } from "../src/afkap";
import { schoon } from "../src/schoon";
import { onRequestGet } from "../functions/meer";
import assert from "node:assert/strict";
import { summarize, verdiep, type Usage } from "../worker/src/ai";

let n = 0;
const t = async (naam: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("✓", naam); };
const eq = (a: unknown, b: unknown) => assert.deepEqual(a, b);
const usage = (): Usage => ({ neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0 });

// Echte vorm van een afgebroken uitleg (#2612): harde slice op 900 tekens midden in een woord.
const lang = "De gemeente wil de brug in de zomer van 2027 vervangen. De huidige brug is te zwak voor zwaar verkeer. ";
const afgekapt = lang.repeat(9).slice(0, 900);

await t("kapOpZin kapt nooit midden in een woord of zin", () => {
  const u = kapOpZin(lang.repeat(12), 900);
  eq(eindigtNetjes(u), true);
  eq(u.length <= 900, true);
  eq(/(?:vervangen|verkeer)\.$/.test(u), true);
});
await t("kapOpZin: geen hele zin die past = leeg, niet een half woord", () => {
  eq(kapOpZin("Een heel lange zin zonder eindteken die maar doorgaat en doorgaat ".repeat(10), 100), "");
});
await t("kapOpZin laat korte, hele tekst staan en weigert een hangend einde", () => {
  eq(kapOpZin("De politie pakte twee mannen op.", 240), "De politie pakte twee mannen op.");
  eq(kapOpZin("De politie pakte twee mannen op en", 240), "");
});
await t("puntKlaar: kernpunt zonder punt mag, hangend of te lang punt niet", () => {
  eq(puntKlaar("Twee mannen aangehouden"), "Twee mannen aangehouden");
  eq(puntKlaar("Twee mannen aangehouden voor de"), "");
  eq(puntKlaar("Een punt, en dan nog een punt. Daarna nog veel meer tekst die niet meer past", 30), "Een punt, en dan nog een punt.");
});
await t("herstelTekst knipt een afgebroken tekst terug tot de laatste hele zin", () => {
  const h = herstelTekst(afgekapt);
  eq(eindigtNetjes(h), true);
  eq(afgekapt.startsWith(h), true);
  eq(herstelTekst("Korte kop zonder punt"), "Korte kop zonder punt");
  eq(herstelTekst(lang.trim()), lang.trim());
});
await t("herstelAlineas laat een alinea zonder enige hele zin weg", () => {
  eq(herstelAlineas([lang.trim(), "Een zin die midden in een wo".repeat(4)]), [lang.trim()]);
});
await t("herstelMeer: uitleg, kernpunten en uittreksel opgeschoond", () => {
  const m = herstelMeer({ uitleg: [afgekapt, lang.trim()], perBron: [{ site: "NOS", href: "x", punten: ["Heel kort punt", "Punt dat eindigt op de"] }, { site: "NU", href: "y", punten: ["Wordt de"] }], uittreksel: [{ site: "NOS", alineas: [lang.trim() + " Half wo".repeat(8)] }] });
  eq(m.uitleg!.every(eindigtNetjes), true);
  eq(m.perBron!.length, 1);
  eq(m.perBron![0].punten, ["Heel kort punt"]);
  eq(m.uittreksel![0].alineas.every(eindigtNetjes), true);
});
await t("schoon() toont al gepubliceerde afgekapte samenvatting niet meer afgebroken", () => {
  const D = schoon({ items: [{ id: "a", ai: lang.trim(), samenvatting: afgekapt, punten: ["Goed punt", "Eindigt op een"], bronnen: [] }], dumpert: [], filmpjes: [] });
  eq(eindigtNetjes(D.items[0].samenvatting), true);
  eq(D.items[0].punten, ["Goed punt"]);
  eq(D.items[0].ai, lang.trim());
});
await t("/meer geeft nooit een afgebroken uitleg terug", async () => {
  const kv = { get: async () => ({ items: { k1: { uitleg: [afgekapt] } } }) };
  const r = await onRequestGet({ request: new Request("https://x/meer?k=k1"), env: { NIEUWS: kv as any } });
  const j = await r.json() as any;
  eq(j.uitleg.length, 1);
  eq(eindigtNetjes(j.uitleg[0]), true);
});

// Worker: de bron van het probleem, de harde slice(0, n) in verdiep()/summarize().
await t("verdiep (Worker): uitleg van 1100 tekens wordt op een zinseinde gekapt, niet midden in een woord", async () => {
  const uitleg = lang.repeat(11);
  const ai = { run: async () => ({ response: JSON.stringify({ items: [{ id: 1, uitleg: [uitleg, uitleg.slice(0, 300)], perBron: [{ site: "Bron", punten: ["Eerste goed punt", "Dit punt eindigt op de"] }] }] }) }) };
  const res = await verdiep(ai as any, "m", [{ id: 1, kop: "k", kort: "k", bronnen: [{ site: "Bron", tekst: "t" }] }], usage());
  const d = res.get(1)!;
  assert.ok(d, "uitleg moet bruikbaar blijven");
  assert.ok(d.uitleg.every((p) => eindigtNetjes(p) && p.length <= 900), JSON.stringify(d.uitleg.map((p) => p.slice(-30))));
  eq(d.perBron[0].punten, ["Eerste goed punt"]);
});
await t("summarize (Worker): ai/samenvatting van te veel tekens eindigt op een hele zin", async () => {
  const zinnen = Array.from({ length: 30 }, (_, i) => `Op locatie ${i + 1} komt een nieuwe leerroute met ${i + 3} lokalen en een eigen bibliotheek voor leerlingen. `);
  const zin = { repeat: (k: number) => zinnen.slice(0, k).join("") };
  const ai = { run: async () => ({ response: JSON.stringify({ items: [{ id: 1, kop: "Minister opent nieuwe school", ai: "De minister opent vandaag een nieuwe school in Utrecht. " + zin.repeat(6), samenvatting: zin.repeat(30), punten: ["Plek voor 400 leerlingen", "Een lang punt dat nooit afloopt en daarom zonder eind blijft ".repeat(4)] }] }) }) };
  const res = await summarize(ai as any, "m", [{ id: 1, cat: "nl", bronnen: ["Bron"], titels: ["Een titel"], tekst: "Een tekst" }], usage());
  const s = res.get(1);
  assert.ok(s);
  assert.ok(eindigtNetjes(s.ai) && s.ai.length <= 240, s.ai);
  assert.ok(eindigtNetjes(s.samenvatting) && s.samenvatting.length <= 900);
  eq(s.punten, ["Plek voor 400 leerlingen"]);
});
console.log(`${n} tests`);
