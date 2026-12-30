// #303: karakteriseringstest voor een volledige Runner-run (opsplitsen van worker/src/index.ts mag het gedrag niet wijzigen).
// Vaste klok, nep-KV/-opslag, nep-Fetcher en nep-AI: twee runs, daarna een hash per KV-sleutel, per DO-opslagsleutel en per antwoord.
// Nieuwe verwachting bewust vastleggen: GOLDEN_SCHRIJF=1 (en het verschil in de review uitleggen).
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { Runner } from "../../worker/src/index";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
const MIN = 60e3;
const T0 = Date.parse("2026-11-02T09:00:00Z"); // 10:00 Amsterdam
let klok = T0;
const EchteDate = Date;
class VasteDate extends EchteDate {
  constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(klok); }
  static now() { return klok; }
}
(globalThis as any).Date = VasteDate;
const echteFetch = globalThis.fetch, echteLog = console.log;
const echteTimeout = AbortSignal.timeout, echteSetTimeout = globalThis.setTimeout, echteClearTimeout = globalThis.clearTimeout;
const timers = new Set<object>();
const timeouts: number[] = [];
AbortSignal.timeout = (ms: number) => { timeouts.push(ms); return new AbortController().signal; };
globalThis.setTimeout = (() => { const timer = {}; timers.add(timer); return timer; }) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((timer: object) => { timers.delete(timer); }) as typeof clearTimeout;
console.log = () => {}; console.warn = () => {};

const lang = "Dit is een uitgebreid stuk artikeltekst dat voldoende lang is om als bruikbaar te gelden voor de langere uitleg. ".repeat(4);
const E = (l: string, t: string, min: number) => ({ t, l, s: `Uitleg bij ${t}. De betrokkenen geven vandaag meer uitleg over het onderwerp en verwachten binnenkort verdere ontwikkelingen in deze zaak.`, d: T0 + min * MIN, img: l.includes("nu.test") ? "https://img.test/a.jpg" : undefined });
const feeds: Record<string, any> = {
  "https://nu.test/rss": [E("https://nu.test/binnenland/1", "Brand verwoest oude scheepswerf Rotterdam", -50), E("https://nu.test/binnenland/2", "Gemeenteraad Zwolle stemt tegen nieuwe parkeergarage", -40), E("https://nu.test/binnenland/3", "Rechtbank veroordeelt sjoemelende aannemer Eindhoven", -30)],
  "https://nos.test/rss": [E("https://nos.test/nieuws/1", "Brand verwoest oude scheepswerf in Rotterdam", -45), E("https://nos.test/nieuws/2", "Marathon Amsterdam trekt recordaantal lopers", -20)],
  "https://tech.test/rss": [E("https://tech.test/a/1", "Nieuwe processor verdubbelt batterijduur van laptops", -35)],
  "https://haarlem.test/rss": [E("https://haarlem.test/b/1", "Haarlem opent nieuwe fietsenstalling bij station", -25)],
  "https://rtl.test/boulevard/rss.xml": [E("https://rtl.test/boulevard/1", "Zangeres onthult verrassend nieuw album tijdens optreden", -15)],
  "https://partij.test/rss": [E("https://partij.test/p/1", "Wij willen lagere zorgpremie voor alle Nederlanders. Dit is onze inzet.", -10)],
};
const bronnen = { groepen: [
  { id: "nl", bronnen: [{ id: "nu", naam: "NU.nl", feeds: [{ url: "https://nu.test/rss" }] }, { id: "nos", naam: "NOS", feeds: [{ url: "https://nos.test/rss" }] }] },
  { id: "tech", bronnen: [{ id: "tech", naam: "TechSite", feeds: [{ url: "https://tech.test/rss" }] }] },
  { id: "haarlem", bronnen: [{ id: "hl", naam: "Haarlem Nu", feeds: [{ url: "https://haarlem.test/rss" }] }] },
  { id: "showbizz", bronnen: [{ id: "rtl", naam: "RTL Boulevard", feeds: [{ url: "https://rtl.test/boulevard/rss.xml" }] }] },
  { id: "politiek", bronnen: [{ id: "partij", naam: "Partij", feeds: [{ url: "https://partij.test/rss" }, { url: "https://www.youtube.com/feeds/videos.xml?channel_id=UCpartijkanaal0000000000" }] }] },
] };
const video = (n: number, bron: string) => ({ titel: ["Kat redt hond uit zwembad", "Trein rijdt dwars door sneeuwstorm", "Minister beantwoordt vragen over zorgpremie", "Burgemeester opent nieuwe brug feestelijk"][n - 1], ai: `Korte uitleg bij filmpje ${n}.`, bron, href: bron === "partij" ? `https://www.youtube.com/shorts/ab${n}cdefghij` : `https://video.test/${bron}/${n}`, ...(bron === "partij" ? { embed: `https://www.youtube.com/embed/ab${n}cdefghij` } : {}), thumb: `https://img.test/t${n}.jpg`, populariteit: `${n}k weergaven`, tijd: "09:00", _score: 100 - n, _pub: T0 - n * MIN });
const km = new Map<string, string>(), opslag = new Map<string, unknown>();
const tellers = { samen: 0, kort: 0, tab: 0, diep: 0, weer: 0, groep: 0, art: 0, og: 0 };
const kv: any = { get: async (k: string, tp?: string) => { const v = km.get(k) ?? null; return tp === "json" ? (v ? JSON.parse(v) : null) : v; }, put: async (k: string, v: string) => { km.set(k, v); }, delete: async (k: string) => { km.delete(k); } };
const store: any = { get: async (k: string) => (opslag.has(k) ? structuredClone(opslag.get(k)) : undefined), put: async (k: any, v?: unknown) => { if (typeof k === "string") opslag.set(k, structuredClone(v)); else for (const [a, b] of Object.entries(k)) opslag.set(a, structuredClone(b)); }, delete: async (k: string) => { opslag.delete(k); }, getAlarm: async () => null, setAlarm: async () => {} };
const ai = { run: async (_m: string, inv: any) => {
  const sys: string = inv.messages[0].content, user: string = inv.messages[1].content;
  if (user.includes("Te controleren:\n")) { const arr = JSON.parse(user.slice(user.indexOf("Te controleren:\n") + 16)); return { response: JSON.stringify({ items: arr.map((x: any) => ({ id: x.id, ok: true })) }) }; }
  if (user.includes("Vat elk bericht samen")) {
    tellers.samen++;
    const items = JSON.parse(user.slice(user.indexOf("Berichten:\n") + 11));
    return { response: JSON.stringify({ items: items.map((i: any) => ({ id: i.id, kop: `AI-kop ${i.titel}`, ai: `AI-uitleg: de bron meldt dat ${i.titel} vandaag gebeurde en bevestigd is.`, samenvatting: `AI-tekst ${i.titel}.`, punten: [`Punt over ${i.titel}`] })) }) };
  }
  if (user.includes("langere uitleg")) {
    tellers.diep++;
    const items = JSON.parse(user.slice(user.indexOf("Berichten:\n") + 11));
    return { response: JSON.stringify({ items: items.map((i: any) => ({ id: i.id, uitleg: [`${lang}Eerste alinea.`, `${lang}Tweede alinea.`], perBron: i.bronnen.map((b: any) => ({ site: b.site, punten: [`Kernpunt van ${b.site}`] })) })) }) };
  }
  if (user.includes("Herschrijf dit weerbericht")) { tellers.weer++; return { response: "Vandaag is het wisselend bewolkt met af en toe een bui, vanavond wordt het droog." }; }
  if (sys.includes("videofilmpjes")) { tellers.groep++; return { response: "{}" }; }
  if (user.includes("In het kort")) { tellers.kort++; return { response: "Dit is een samenvatting van het nieuws van vandaag met genoeg tekens erin." }; }
  tellers.tab++;
  return { response: "Dit is een overzicht van de berichten in deze rubriek van vandaag." };
} };
const env: any = {
  SITE: "https://lokaal", MODEL: "m", NIEUWS: kv, AI: ai,
  FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: any) => Response.json(JSON.parse(init.body).jobs.map((j: any) => {
    const basis = { url: j.url, ok: true, status: 200, ms: 1 };
    if (j.kind === "art" || j.kind === "artj") { tellers.art++; return { ...basis, json: [lang, lang] }; }
    if (j.kind === "og") { tellers.og++; return { ...basis, text: "https://img.test/og.jpg" }; }
    if (j.kind === "dumpert") return { ...basis, videos: [video(1, "dumpert"), video(2, "dumpert")] };
    if (j.kind === "ytembed" || j.kind === "ytoembed") return { ...basis, json: { geblokkeerd: false, status: "OK", titel: "x", host: "www.youtube-nocookie.com", redirectHost: "", reden: "status:OK" } };
    if (j.kind === "text") return { ...basis, text: "Vandaag & morgen Vandaag wisselend bewolkt met kans op een bui. Morgen overwegend droog en zachter in het hele land. Er zijn vanavond af en toe flinke buien mogelijk in het zuiden. (Bron: KNMI)" };
    if (j.kind === "json") return { ...basis, json: null };
    const entries = feeds[j.url] || [];
    return { ...basis, entries, newest: entries.reduce((m: number, e: any) => Math.max(m, e.d), 0) || null, total: entries.length, videos: /youtube/.test(j.url) ? [video(3, "partij"), video(4, "partij")] : [] };
  })) }) },
};
const runner = new Runner({ storage: store, blockConcurrencyWhile: async (fn: () => Promise<unknown>) => fn() } as any, env);
globalThis.fetch = (async (u: any) => {
  const url = String(u);
  if (url.includes("/bronnen.json")) return Response.json(bronnen);
  if (url.includes("/data.json?statisch=1")) return Response.json({ gegenereerd: new EchteDate(T0 - 240 * MIN).toISOString(), items: [], filmpjes: [] });
  return new Response("nee", { status: 404 });
}) as any;

const antwoorden: unknown[] = [];
try {
  let aiEersteRun = 0;
  let techKaart: unknown;
  for (const [min, force] of [[0, true], [65, false]] as const) {
    klok = T0 + min * MIN;
    const res = await runner.fetch(new Request(`https://do/run${force ? "?force=1" : ""}`));
    antwoorden.push({ status: res.status, body: await res.json() });
    const kaart = JSON.parse(km.get("uur") || "{}").items?.find((i: any) => i.bronnen.some((b: any) => b.href === "https://tech.test/a/1"));
    if (!min) {
      assert.equal(kaart?.geverifieerd, true);
      techKaart = kaart;
      aiEersteRun = tellers.samen;
      feeds["https://tech.test/rss"] = [];
    } else {
      assert.equal(kaart?.id, (techKaart as { id: string }).id, "Kaart blijft zichtbaar na wegvallen uit de RSS-feed");
      assert.equal(kaart?.samenvatting, (techKaart as { samenvatting: string }).samenvatting);
      assert.equal(tellers.samen, aiEersteRun, "Geen nieuwe samenvattingsaanroep door behoud");
    }
  }
} finally { globalThis.fetch = echteFetch; (globalThis as any).Date = EchteDate; console.log = echteLog; AbortSignal.timeout = echteTimeout; globalThis.setTimeout = echteSetTimeout; globalThis.clearTimeout = echteClearTimeout; }
assert.deepEqual(timeouts, [15000, 15000, 15000, 15000], "alle fetch-timeouts zijn gestubd");
assert.equal(timers.size, 0, "geen timer blijft actief na de runs; timers zijn nep");

const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const stand: Record<string, string> = {};
for (const [k, v] of [...km.entries()].sort()) stand[`kv:${k}`] = sha(v.startsWith("{") || v.startsWith("[") ? canon(JSON.parse(v)) : v);
for (const [k, v] of [...opslag.entries()].sort()) stand[`do:${k}`] = sha(canon(v));
antwoorden.forEach((a, i) => { stand[`antwoord${i}`] = sha(canon(a)); });
stand.aiAanroepen = sha(canon(tellers));

// niet-leeg: de golden dekt alle fasen
const uur = JSON.parse(km.get("uur") || "{}");
assert.ok(uur.items.length >= 5, "nieuwsitems");
assert.ok(uur.items.some((i: any) => i.ai?.startsWith("AI-uitleg")), "AI-samenvattingen");
assert.ok(tellers.samen > 0 && tellers.kort === 0 && tellers.tab === 0 && tellers.diep > 0 && tellers.weer > 0 && tellers.art > 0 && tellers.og > 0, JSON.stringify(tellers));
assert.ok(!uur.dumpert && uur.filmpjes.length > 0, `filmpjes ${uur.filmpjes.length}`);
assert.ok(km.has("meer") && km.has("state"), "meer en state");

const pad = "tests/fixtures/303-run-golden.json";
if (process.env.GOLDEN_SCHRIJF) { writeFileSync(pad, JSON.stringify(stand, null, 1) + "\n"); echteLog("golden geschreven"); }
else {
  const verwacht = JSON.parse(readFileSync(pad, "utf8"));
  assert.deepEqual(stand, verwacht);
  echteLog("✓ twee succesvolle runs komen overeen met golden");
}
