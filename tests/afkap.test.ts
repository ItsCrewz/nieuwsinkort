import { eersteZin, eindigtNetjes, heleTekst, herstelAlineas, herstelMeer, herstelTekst, kapOpZin, puntKlaar } from "../src/afkap";
import { zuiverSom, controleerSom } from "../worker/src/somcheck";
import { readFileSync } from "node:fs";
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
await t("kapOpZin laat een hele tekst staan en maakt nooit een afgebroken tekst met een punt 'af'", () => {
  eq(kapOpZin("De politie pakte twee mannen op.", 240), "De politie pakte twee mannen op.");
  eq(kapOpZin("De brug wordt vervan", 240), "");
  eq(kapOpZin("De politie pakte twee mannen op, en", 240), "");
  eq(kapOpZin("Eerst een hele zin. De brug wordt vervan", 240), "Eerst een hele zin.");
  eq(kapOpZin("Twee mannen zijn aangehouden. De politie zocht naar de derde man,", 240), "Twee mannen zijn aangehouden.");
  eq(kapOpZin("De politie zocht naar de derde man,", 240), "");
});
await t("afkortingen zijn geen zinseinde: tekst die eindigt op dr. is afgebroken", () => {
  const a = "Het kabinet presenteert vandaag het plan. De gemeente steunt de nieuwe plannen van dr.";
  eq(eindigtNetjes(a), false);
  eq(herstelTekst(a), "Het kabinet presenteert vandaag het plan.");
  eq(kapOpZin(a, 240), "Het kabinet presenteert vandaag het plan.");
  eq(herstelTekst("Dr. Jansen zei dat het kabinet valt. De rest volgt."), "Dr. Jansen zei dat het kabinet valt. De rest volgt.");
  eq(herstelTekst("De rechter sprak o.a. over de schade. Daarna volgde dhr. Bakker. Hij vertrok."), "De rechter sprak o.a. over de schade. Daarna volgde dhr. Bakker. Hij vertrok.");
  eq(herstelTekst("Meer weten? Zie het rapport van prof."), "Meer weten?");
  eq(eindigtNetjes("Er kwamen veel gasten, enz."), true); // "enz." sluit een zin wel af
});
await t("korte afgebroken tekst blijft niet staan: zonder eindteken terug tot de laatste hele zin of leeg", () => {
  eq(herstelTekst("De brug wordt vervangen. De nieuwe brug is te"), "De brug wordt vervangen.");
  eq(herstelTekst("De brug wordt vervan"), "");
  eq(eersteZin("De brug wordt vervangen. De nieuwe brug is te"), "De brug wordt vervangen.");
  eq(eersteZin("De brug wordt vervan"), "");
  eq(heleTekst("Het wordt droog. Later regen in het zuid", true), "Het wordt droog.");
  eq(heleTekst("Het wordt droog. Later regen in het zuiden", false), "Het wordt droog.");
  eq(heleTekst("Het wordt droog. Later regen in het zuiden."), "Het wordt droog. Later regen in het zuiden.");
});
await t("puntKlaar: kernpunt zonder punt mag (ook op een voorzetsel), open einde of knip op de limiet niet", () => {
  eq(puntKlaar("Twee mannen aangehouden"), "Twee mannen aangehouden");
  eq(puntKlaar("Mayweather klaagde 50 Cent eerder deze maand aan"), "Mayweather klaagde 50 Cent eerder deze maand aan");
  eq(puntKlaar("Minister Luque van Infrastructuur stuurt reddingswerkers uit"), "Minister Luque van Infrastructuur stuurt reddingswerkers uit");
  eq(puntKlaar("Twee mannen aangehouden voor de"), "Twee mannen aangehouden voor de");
  eq(puntKlaar("Twee mannen aangehouden,"), "");
  eq(puntKlaar("De gemeente steunt het plan van dr."), "");
  eq(puntKlaar("woord ".repeat(23) + "ab"), ""); // 140 tekens zonder eindteken: oude harde knip
  eq(puntKlaar("Een punt, en dan nog een punt. Daarna nog veel meer tekst die niet meer past", 30), "Een punt, en dan nog een punt.");
});
await t("herstelTekst knipt een afgebroken tekst terug tot de laatste hele zin", () => {
  const h = herstelTekst(afgekapt);
  eq(eindigtNetjes(h), true);
  eq(afgekapt.startsWith(h), true);
  eq(herstelTekst("Korte kop zonder punt"), ""); // lopende tekst zonder eindteken is onaf (kernpunten: puntKlaar)
  eq(herstelTekst(lang.trim()), lang.trim());
});
await t("herstelAlineas laat een alinea zonder enige hele zin weg", () => {
  eq(herstelAlineas([lang.trim(), "Een zin die midden in een wo".repeat(4)]), [lang.trim()]);
});
await t("herstelMeer: uitleg, kernpunten en uittreksel opgeschoond", () => {
  const m = herstelMeer({ uitleg: [afgekapt, lang.trim()], perBron: [{ site: "NOS", href: "x", punten: ["Heel kort punt", "Punt dat eindigt op een komma,"] }, { site: "NU", href: "y", punten: ["Of een streepje –"] }], uittreksel: [{ site: "NOS", alineas: [lang.trim() + " Half wo".repeat(8)] }] });
  eq(m.uitleg!.every(eindigtNetjes), true);
  eq(m.perBron!.length, 1);
  eq(m.perBron![0].punten, ["Heel kort punt"]);
  eq(m.uittreksel![0].alineas.every(eindigtNetjes), true);
});
await t("schoon() toont al gepubliceerde afgekapte samenvatting niet meer afgebroken", () => {
  const D = schoon({ items: [{ id: "a", ai: lang.trim(), samenvatting: afgekapt, punten: ["Goed punt", "Eindigt op een komma,"], bronnen: [] }], dumpert: [], filmpjes: [] });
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
  const ai = { run: async () => ({ response: JSON.stringify({ items: [{ id: 1, uitleg: [uitleg, uitleg.slice(0, 300)], perBron: [{ site: "Bron", punten: ["Eerste goed punt", "Dit punt eindigt op een komma,"] }] }] }) }) };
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

// --- Rework 1: live data, alle publicatiepaden ---
const live = JSON.parse(readFileSync("tests/fixtures/live-teksten-2612.json", "utf8")) as Record<string, string[]>;
await t("live: geldige kernpunten blijven staan (ook op voorzetsels als 'aan' en 'uit')", () => {
  const w = live.punten.filter((p) => puntKlaar(p) !== p);
  eq(w, []);
  eq(live.perBronPunten.filter((p) => puntKlaar(p) !== p), []);
  eq(puntKlaar("Mayweather klaagde 50 Cent eerder deze maand aan"), "Mayweather klaagde 50 Cent eerder deze maand aan");
});
await t("live: ai, samenvatting en hele uitleg blijven ongewijzigd", () => {
  for (const k of ["ai", "samenvatting", "uitleg"]) eq(live[k].filter((p) => herstelTekst(p) !== p), []);
});
await t("live: de 5 afgebroken uitleg-alinea's van exact 900 tekens worden hele zinnen, niets verdwijnt behalve de halve zin", () => {
  eq(live.afgebroken900.length, 5);
  for (const p of live.afgebroken900) {
    const h = herstelTekst(p);
    assert.ok(eindigtNetjes(h) && h.length > 100 && h.length < p.length && p.startsWith(h), p.slice(-50));
  }
  const m = herstelMeer({ uitleg: live.afgebroken900 });
  eq(m.uitleg!.length, 5);
  assert.ok(m.uitleg!.every(eindigtNetjes));
});
await t("schoon(): ruw-items en korte afgebroken ai/samenvatting worden ook hersteld, ai valt terug op de eerste hele zin van de samenvatting", () => {
  const D = schoon({ items: [
    { id: "a", ruw: true, ai: "De gemeente wil de brug vervangen. De nieuwe plannen van dr.", samenvatting: "", punten: [], bronnen: [] },
    { id: "b", ai: "Een half geknipt zinsdee", samenvatting: "Eerst een hele zin. Dan een afgebr", punten: ["Mayweather klaagde 50 Cent eerder deze maand aan"], bronnen: [] },
  ], dumpert: [], filmpjes: [] });
  eq(D.items[0].ai, "De gemeente wil de brug vervangen.");
  eq(D.items[1].ai, "Eerst een hele zin.");
  eq(D.items[1].samenvatting, "Eerst een hele zin.");
  eq(D.items[1].punten, ["Mayweather klaagde 50 Cent eerder deze maand aan"]);
});
await t("controleerSom/zuiverSom: afgebroken kern of samenvatting wordt nooit gepubliceerd; gecachete tekst wordt hersteld of afgekeurd", () => {
  const som = { kop: "Gemeente vervangt brug", ai: "De gemeente vervangt de oude brug over het kanaal in 2027 voor twaalf miljoen euro. De oude brug is te zwak voor de", samenvatting: "De nieuwe brug krijgt twee rijstroken en een fietspad. De bouw begint in het voorjaar van 2027.", punten: ["Kosten ongeveer 12 miljoen euro"] };
  eq(controleerSom(som).ok, false);
  const z = zuiverSom(som)!;
  eq(z.ai, "De gemeente vervangt de oude brug over het kanaal in 2027 voor twaalf miljoen euro.");
  eq(zuiverSom({ ...som, ai: "De oude brug is te zwak voor de" }), null);
  eq(zuiverSom({ ...som, ai: "De gemeente vervangt de oude brug over het kanaal in 2027 voor twaalf miljoen euro.", samenvatting: "De nieuwe brug krijgt twee rijstroken en een fietspad. De bouw begint in het voorjaar van 2027. Meer nieuws volgt volgens dr." })!.samenvatting.endsWith("2027."), true);
  const goed = { ...som, ai: "De gemeente vervangt de oude brug over het kanaal in 2027 voor twaalf miljoen euro." };
  eq(zuiverSom(goed), goed); // ongewijzigd: geen hash-churn
});
await t("summarize: finish_reason length (afgekapte uitvoer) levert niets op en kost geen extra aanroep", async () => {
  let calls = 0, afgekapt = false;
  const ai = { run: async () => { calls++; return { response: JSON.stringify({ items: [{ id: 1, kop: "Minister opent nieuwe school", ai: "De minister opent vandaag in Utrecht een nieuwe basisschool met plek voor vierhonderd leerlingen.", samenvatting: "De school biedt plek aan 400 leerlingen. Er komt ook een bibliotheek.", punten: [] }] }), choices: [{ finish_reason: afgekapt ? "length" : "stop" }] }; } };
  const inv = [{ id: 1, cat: "nl", bronnen: ["Bron"], titels: ["Titel"], tekst: "Tekst" }];
  eq((await summarize(ai as any, "m", inv, usage())).size, 1); // controle: hetzelfde antwoord zonder afkapping is bruikbaar
  calls = 0; afgekapt = true;
  const u = usage();
  const res = await summarize(ai as any, "m", inv, u);
  eq(res.size, 0);
  eq(calls, 1);
  eq(u.afgekapt, 1);
});
await t("summarize: afgebroken ai (eindigt op dr.) wordt tot een hele zin teruggebracht of afgekeurd", async () => {
  const mk = (aiTekst: string) => ({ run: async () => ({ response: JSON.stringify({ items: [{ id: 1, kop: "Minister opent nieuwe school", ai: aiTekst, samenvatting: "De school biedt plek aan 400 leerlingen. Er komt ook een bibliotheek en een sporthal.", punten: [] }] }) }) });
  const inv = [{ id: 1, cat: "nl", bronnen: ["Bron"], titels: ["Titel"], tekst: "Tekst" }];
  const r = await summarize(mk("De minister opent vandaag in Utrecht een nieuwe basisschool met plek voor vierhonderd leerlingen. Dit past in de plannen van dr.") as any, "m", inv, usage());
  eq(r.get(1)?.ai, "De minister opent vandaag in Utrecht een nieuwe basisschool met plek voor vierhonderd leerlingen.");
});
await t("simpelWeer: afgekapte uitvoer (finish_reason length) geeft alleen hele zinnen", async () => {
  const { simpelWeer } = await import("../worker/src/ai");
  const ai = { run: async () => ({ response: "Vanmiddag is het droog en zonnig in heel Nederland. Vanavond komt er regen in het zui", choices: [{ finish_reason: "length" }] }) };
  eq(await simpelWeer(ai as any, "m", "knmi", usage()), "Vanmiddag is het droog en zonnig in heel Nederland.");
});

// --- Rework 2 ---
await t("summarize: herpoging via de externe keten met finish_reason length wordt niet geaccepteerd (Groq gemockt, geen echte aanroep)", async () => {
  const goed = { id: 1, kop: "Minister opent nieuwe school", ai: "De minister opent vandaag in Utrecht een nieuwe basisschool met plek voor vierhonderd leerlingen.", samenvatting: "De school biedt plek aan 400 leerlingen. Er komt ook een bibliotheek en een sporthal.", punten: [] };
  const slecht = { ...goed, ai: "Minister opent nieuwe school." }; // kern gelijk aan kop: afgekeurd
  const orig = globalThis.fetch;
  const run = async (finish: string) => {
    let ext = 0;
    globalThis.fetch = (async () => { ext++; return Response.json({ choices: [{ message: { content: JSON.stringify({ items: [goed] }) }, finish_reason: finish }], usage: { prompt_tokens: 10, completion_tokens: 10 } }); }) as typeof fetch;
    const u = { ...usage(), llm: { sleutel: "test-sleutel", state: {} } } as Usage;
    const afg = new Set<number>();
    const ai = { run: async () => ({ response: JSON.stringify({ items: [slecht] }), choices: [{ finish_reason: "stop" }] }) };
    const res = await summarize(ai as any, "m", [{ id: 1, cat: "nl", bronnen: ["Bron"], titels: ["Titel"], tekst: "Tekst" }], u, afg);
    return { res, afg, ext, u };
  };
  try {
    const ok = await run("stop");
    eq(ok.ext, 1); eq(ok.res.size, 1); // controle: dezelfde herpoging zonder afkapping is bruikbaar
    const kapot = await run("length");
    eq(kapot.ext, 1); eq(kapot.res.size, 0); eq([...kapot.afg], [1]); eq(kapot.u.afgekapt, 1);
  } finally { globalThis.fetch = orig; }
});
await t("schoon()/herstelDag: ai en samenvatting beide onherstelbaar = item verborgen (geen lege kaart of afgebroken tekst); al lege items blijven", async () => {
  const { herstelDag } = await import("../src/schoon");
  const kapot = { id: "k", kop: "Gemeente vervangt brug", ai: "De brug wordt vervan", samenvatting: "De nieuwe plannen van dr.", punten: [], bronnen: [] };
  const goed = { id: "g", kop: "Kop", ai: "Een hele zin.", samenvatting: "Een hele zin. Nog een afgebr", punten: [], bronnen: [] };
  const leeg = { id: "l", kop: "Kop", ai: "", samenvatting: "", punten: [], bronnen: [] };
  const D = schoon({ items: [kapot, goed, leeg], dumpert: [], filmpjes: [] });
  eq(D.items.map((i: any) => i.id), ["g", "l"]);
  eq(D.items[0].samenvatting, "Een hele zin.");
  eq(herstelDag({ items: [kapot, goed, leeg] }).items.map((i: any) => i.id), ["g", "l"]);
});
console.log(`${n} tests`);
