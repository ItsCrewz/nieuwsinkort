// Regressie #2612 ronde 3: elk lees-, weergave- en fallbackpad volgt dezelfde tekstregels (geen afgebroken tekst als schijnbaar complete zin).
import assert from "node:assert/strict";
import { maakTabSam, tabZin } from "../worker/src/tabsam";
import { herstelBewaard, leesBewaard, BEWAARD_SLEUTEL } from "../src/bewaard";
import { herstelDag, schoon } from "../src/schoon";
import { parseYouTube } from "../worker/src/videos";

let n = 0;
const t = async (naam: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("✓", naam); };
const kvVan = (m = new Map<string, string>()) => ({ async get(k: string) { return m.get(k) ?? null; }, async put(k: string, v: string) { m.set(k, v); } });

await t("tabsam-terugval: afgebroken ai wordt geen schijnzin, de volledige kop dient als terugval", async () => {
  const r = await maakTabSam(kvVan(), "nl", [{ cat: "nl", kop: "Brug in Haarlem gaat dicht", ai: "De brug wordt vervan" }, { cat: "nl", kop: "Storing bij NS", ai: "Er is een storing, en" }], 0);
  assert.equal(r.sam.tekst, "Brug in Haarlem gaat dicht. Storing bij NS.");
  assert.doesNotMatch(r.sam.tekst, /vervan\.|, en\./);
});
await t("tabsam-terugval: dr. Jansen blijft heel, een afkorting is geen zinseinde", () => {
  assert.equal(tabZin({ cat: "nl", kop: "Kop", ai: "Dr. Jansen opent de brug. Daarna volgt een feest." }), "Dr. Jansen opent de brug.");
  assert.equal(tabZin({ cat: "nl", kop: "Kop", ai: "De plannen van dr." }), "Kop.");
});
await t("tabsam-terugval: lange kop op woordgrens met beletselteken, lege invoer geeft niets", () => {
  const z = tabZin({ cat: "nl", kop: "woord ".repeat(60), ai: "" });
  assert.match(z, /woord…$/); assert.ok(z.length <= 160);
  assert.equal(tabZin({ cat: "nl", kop: "", ai: "half" }), "");
});
await t("tabsam-cache: een eerder opgeslagen afgebroken tekst wordt niet hergebruikt", async () => {
  const m = new Map<string, string>();
  m.set("tabsam:nl:laatste-broncontrole", JSON.stringify({ hash: "x", sam: { tekst: "De brug wordt vervan", ai: true, bron: "cloudflare", gegenereerd: new Date(0).toISOString() } }));
  const r = await maakTabSam(kvVan(m), "nl", [{ cat: "nl", kop: "Kop", ai: "Een zin." }], 1000, async () => ({ tekst: "Nieuwe hele tekst.", bron: "x" }));
  assert.equal(r.sam.tekst, "Nieuwe hele tekst.");
  m.set("tabsam:nl:laatste-broncontrole", JSON.stringify({ hash: "x", sam: { tekst: "Eerste zin. De brug wordt vervan", ai: true, bron: "cloudflare", gegenereerd: new Date(0).toISOString() } }));
  assert.equal((await maakTabSam(kvVan(m), "nl", [{ cat: "nl", kop: "Kop" }], 1000)).sam.tekst, "Eerste zin.");
});

const kapot = { kop: "Brug dicht", ai: "De brug wordt vervan", samenvatting: "Eerste hele zin. En dan een half", punten: ["Kern", "open,"], cat: "nl", tijd: "10:00", bronnen: [{ site: "NU.nl", href: "https://nu.nl/a" }], t: 1 };
const alleenKapot = { kop: "Enkel kop", ai: "De brug wordt vervan", samenvatting: "ook half", punten: [], cat: "nl", tijd: "10:00", bronnen: [{ site: "NU.nl", href: "https://nu.nl/b" }], t: 2 };

await t("bewaard: afgebroken tekst wordt bij het lezen hersteld, het bericht blijft bewaard", () => {
  const opslag = JSON.stringify([{ dag: "2026-12-01", item: kapot }, { dag: "2026-12-01", item: alleenKapot }]);
  const lijst = leesBewaard({ getItem: () => opslag });
  assert.equal(lijst.length, 2);
  assert.equal(lijst[0].item.ai, "Eerste hele zin.");
  assert.equal(lijst[0].item.samenvatting, "Eerste hele zin.");
  assert.deepEqual(lijst[0].item.punten, ["Kern"]);
  assert.equal(lijst[1].item.kop, "Enkel kop");
  assert.equal(lijst[1].item.ai, ""); assert.equal(lijst[1].item.samenvatting, "");
  assert.equal(lijst[1].item.bronnen?.[0].href, "https://nu.nl/b"); // link naar de bron blijft
  assert.equal(kapot.ai, "De brug wordt vervan"); // invoer niet gemuteerd
  assert.equal(herstelBewaard({ dag: "2026-12-01", item: kapot as any }).item.ai, "Eerste hele zin.");
  assert.ok(BEWAARD_SLEUTEL);
});
await t("bewaard: gezonde tekst blijft ongewijzigd", () => {
  const goed = { kop: "K", ai: "Hele zin.", samenvatting: "Hele zin. Nog een.", punten: [], cat: "nl", tijd: "10:00", bronnen: [{ site: "NU.nl", href: "https://nu.nl/c" }], t: 3 };
  assert.deepEqual(leesBewaard({ getItem: () => JSON.stringify([{ dag: "2026-12-01", item: goed }]) })[0].item, goed);
});

await t("dagoverzicht en tabsamenvattingen: herstel bij het lezen (herstelDag en schoon)", () => {
  const D = { items: [], dag_samenvatting: "Eerste zin. Tweede is afge", weer: { verwachting: "Het wordt droog. Morgen reg", waarschuwing: "Code geel voor w" }, tab_samenvatting: { nl: { tekst: "Hele zin. Onaf", ai: true }, tech: { tekst: "Alleen half", ai: true } } };
  for (const u of [herstelDag(D), schoon(D)] as any[]) {
    assert.equal(u.dag_samenvatting, "Eerste zin.");
    assert.equal(u.weer.verwachting, "Het wordt droog. Morgen reg"); // KNMI-tekst: bewust ongemoeid (Worker herstelt de AI-variant zelf)
    assert.equal(u.weer.waarschuwing, "Code geel voor w");
    assert.equal(u.tab_samenvatting.nl.tekst, "Hele zin.");
    assert.equal(u.tab_samenvatting.tech.tekst, "");
  }
  assert.equal(D.dag_samenvatting, "Eerste zin. Tweede is afge");
});
await t("video-beschrijving uit YouTube-feed: woordgrens, geen half woord", () => {
  const xml = `<entry><published>2026-12-01T10:00:00Z</published><yt:videoId>abc</yt:videoId><title>T</title><media:description>${"woord ".repeat(80)}</media:description></entry>`;
  const v = parseYouTube(xml, "k", 0, () => "10:00")[0];
  assert.match(v.ai, /woord…$/); assert.ok(v.ai.length <= 300);
});
console.log(`${n} tests`);
