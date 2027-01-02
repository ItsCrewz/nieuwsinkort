import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onRequestGet as detail } from "../../functions/bericht/[[pad]]";
import { artikelPad } from "../../src/artikelid";
import { BEWAARD_SLEUTEL, leesBewaard, maakBewaard, toonBewaard, werkBewaardBij } from "../../src/bewaard";
import { dagdata } from "../../src/dagdata";
import { Runner } from "../../worker/src/index";
import { leesState } from "../../worker/src/opslag";
import { normLink } from "../../worker/src/cluster";
import heeswijk from "./fixtures/1683-heeswijk-dinther.json";
import voetbal from "../fixtures/malen-inter-feeds.json";

const kwartier = 15 * 60e3;
const start = Date.parse("2026-12-30T12:00:00Z");
let nu = start;
const gepubliceerd = nu - kwartier;
const href = heeswijk.bronnen[0].href;
const feed = "https://nos.nl/voorbeeld.rss";
const andereFeed = "https://www.ad.nl/voorbeeld.rss";
const rss = [heeswijk.ai, heeswijk.samenvatting, ...heeswijk.punten].join(" ");
let rssTekst = rss;
let samenvatting = heeswijk.samenvatting;
const stat = { gegenereerd: new Date(gepubliceerd).toISOString(), items: [], filmpjes: [] };
const kv = new Map<string, string>();
const waarden = new Map<string, unknown>();
const opslag = {
  get: async <T>(key: string) => structuredClone(waarden.get(key)) as T | undefined,
  put: async (key: string, value: unknown) => { waarden.set(key, structuredClone(value)); },
  delete: async (key: string) => waarden.delete(key),
  getAlarm: async () => null,
  setAlarm: async () => {},
};
const invoer: string[] = [], controles: string[] = [];
const ctx = { storage: opslag, blockConcurrencyWhile: (fn: () => unknown) => fn() };
let inFeed = true;
let andereBron = false;
let sportNieuws: typeof voetbal = [];
let zonderAntwoord = false;
let controleBeschikbaar = false;
let uurLezingen = 0;
const env = {
  SITE: "https://nieuwsinkort.example", MODEL: "model", CAP: "1",
  NIEUWS: {
    get: async (key: string, soort?: string) => {
      if (key === "uur") uurLezingen++;
      const tekst = kv.get(key);
      return tekst === undefined ? null : soort === "json" ? JSON.parse(tekst) : tekst;
    },
    put: async (key: string, tekst: string) => { kv.set(key, tekst); },
  },
  FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_url: string, init: RequestInit) => {
    const { jobs } = JSON.parse(String(init.body)) as { jobs: { url: string; kind: string }[] };
    return Response.json(jobs.map(({ url, kind }) => {
      if (url === feed && sportNieuws.length) return { url, ok: true, status: 200, total: sportNieuws.length, entries: sportNieuws.map((b, idx) => ({ t: b.t, s: b.s, l: b.href, d: gepubliceerd + idx * 60e3 })) };
      if (url === feed) return { url, ok: true, status: 200, total: +inFeed, entries: inFeed ? [{ t: heeswijk.kop, s: rssTekst, l: href, d: gepubliceerd }] : [] };
      if (url === andereFeed) return { url, ok: true, status: 200, total: +andereBron, entries: andereBron ? [{ t: heeswijk.kop, s: rss, l: heeswijk.bronnen[2].href, d: gepubliceerd + 60e3 }] : [] };
      if (url === href && kind === "og") return { url, ok: true, status: 200, text: heeswijk.beelden[0] };
      return { url, ok: true, status: 200, entries: [], videos: [] };
    }));
  } }) },
  AI: { run: async (model: string, opties: { messages: { content: string }[] }) => {
    const prompt = opties.messages[1].content;
    if (prompt.includes("Te controleren:\n")) {
      controles.push(prompt);
      return { response: JSON.stringify({ items: controleBeschikbaar ? [{ id: 1, ok: true }] : [] }) };
    }
    if (!prompt.includes("Vat elk bericht samen")) return { response: "{}" };
    if (model === "model") invoer.push(prompt);
    if (zonderAntwoord) return { response: '{"items":[]}' };
    return { response: JSON.stringify({ items: [{ id: 1, kop: heeswijk.kop, ai: heeswijk.ai, samenvatting, punten: [] }] }) };
  } },
};
const sjabloon = readFileSync("index.html", "utf8");
const context = (pad: string) => ({
  request: new Request(`https://nieuwsinkort.example${pad}`),
  env: {
    ASSETS: { fetch: async (req: Request) => new URL(req.url).pathname === "/data.json" ? Response.json(stat) : new Response(sjabloon, { headers: { "Content-Type": "text/html" } }) },
    NIEUWS: { get: (key: string, opties: { type: string }) => env.NIEUWS.get(key, opties.type) },
  },
  waitUntil: () => {},
});
const lijst = () => dagdata(context("/data.json"));
const echteKlok = Date.now, echteFetch = globalThis.fetch;
try {
  Date.now = () => nu;
  globalThis.fetch = async (input) => {
    const pad = new URL(String(input)).pathname;
    if (pad === "/bronnen.json") return Response.json({ groepen: [{ id: sportNieuws.length ? "voetbal" : "nl", bronnen: [
      { id: "nos", naam: "NOS", feeds: [{ url: feed }] }, { id: "ad", naam: "AD", feeds: [{ url: andereFeed }] },
    ] }] });
    if (pad === "/data.json") return Response.json(stat);
    return new Response(null, { status: 404 });
  };
  const draai = () => new Runner(ctx as any, env as any).fetch(new Request(`https://do/run?gepland=${nu}`));
  assert.equal((await draai()).status, 200);
  assert.equal(uurLezingen, 1, "zonder wachtrij leest de dagrun de oude uurdata voor de terugval");
  const wacht = JSON.parse(kv.get("uur")!);
  assert.equal(wacht.items.length, 1);
  const [kaart] = wacht.items;
  assert.equal(kaart.alleenLink, true);
  assert.equal(wacht.linkkaartBronnen[kaart.id][0].s, rss);
  assert.equal((await leesState(opslag as any))!.st.somAfgekeurd?.[normLink(href)], undefined, "technische uitval is geen inhoudelijke afkeuring");
  assert.deepEqual((await (await lijst()).json()).items, []);

  inFeed = false;
  controleBeschikbaar = true;
  nu += kwartier;
  uurLezingen = 0;
  assert.equal((await draai()).status, 200);
  assert.equal(uurLezingen, 1, "ook met wachtrij leest de dagrun de vorige publicatie eenmaal: de dagstand van bewaarde kaarten (#1653)");
  const volgende = JSON.parse(kv.get("uur")!);
  assert.equal(volgende.items.length, 1);
  assert.equal(volgende.items[0].id, kaart.id);
  assert.equal(volgende.items[0].geverifieerd, true);
  assert.equal(volgende.linkkaartBronnen, undefined);
  assert.equal(invoer.length, 2, "de volgende dagrun probeert de bewaarde invoer opnieuw");
  assert.equal(controles.length, 2);
  assert.ok(controles[1].includes(heeswijk.samenvatting), "ook de tweede poging controleert de samenvatting");
  const publiek = await (await lijst()).json();
  assert.equal(publiek.items.length, 1);
  assert.equal(publiek.items[0].samenvatting, heeswijk.samenvatting);

  nu += 50 * 60e3;
  assert.equal((await draai()).status, 200);
  assert.equal(JSON.parse(kv.get("uur")!).gegenereerd, new Date(nu).toISOString());
  const [bewaard] = (await (await lijst()).json()).items;
  assert.equal(bewaard.id, kaart.id, "de ingehaalde kaart blijft zichtbaar zonder RSS-invoer van deze run");
  assert.deepEqual(bewaard.beelden, publiek.items[0].beelden);
  assert.equal(bewaard.samenvatting, heeswijk.samenvatting);
  assert.equal(invoer.length, 2, "de derde run hergebruikt de gecontroleerde samenvatting");
  const pagina = await detail(context(artikelPad(bewaard, "2026-12-30")));
  assert.equal(pagina.status, 200);
  assert.ok((await pagina.text()).includes(heeswijk.samenvatting));

  const bladwijzer = {
    ...maakBewaard({ ...bewaard, meer: href }, "2026-12-30"),
    uitgebreid: { uitleg: [heeswijk.punten[1]] },
  };
  assert.equal(toonBewaard(bladwijzer).item.samenvatting, heeswijk.samenvatting);
  assert.deepEqual(toonBewaard(bladwijzer).uitgebreid, bladwijzer.uitgebreid);
  inFeed = true;
  controleBeschikbaar = false;
  samenvatting = "De Explosieven Opruimingsdienst Defensie onderzocht het voorwerp. Bewoners mochten rond 08.30 uur weer naar huis.";
  rssTekst = [heeswijk.ai, samenvatting, heeswijk.punten[1]].join(" ");
  nu += kwartier;
  assert.equal((await draai()).status, 200);
  const voorbewerkt = kv.get("data-vooraf")!;
  const hercontrole = await (await lijst()).json();
  assert.deepEqual(hercontrole.items, [], "ook een eerder gecontroleerde kaart verdwijnt tijdens hercontrole");
  const wachtendePagina = await detail(context(bladwijzer.adres!));
  assert.equal(wachtendePagina.status, 302);
  assert.equal(wachtendePagina.headers.get("Location"), "/");
  assert.ok(hercontrole.hercontrole.includes(kaart.id));
  kv.delete("data-vooraf");
  assert.deepEqual((await (await lijst()).json()).hercontrole, hercontrole.hercontrole, "ook het pad via uur meldt hercontrole");
  kv.set("data-vooraf", voorbewerkt);
  const [wachtend] = werkBewaardBij([bladwijzer], hercontrole);
  assert.equal(wachtend.adres, bladwijzer.adres);
  assert.equal(wachtend.item.meer, undefined);
  assert.equal(wachtend.uitgebreid, undefined);
  const [opgeslagen] = leesBewaard({ getItem: (sleutel) => sleutel === BEWAARD_SLEUTEL ? JSON.stringify([wachtend]) : null });
  assert.equal(toonBewaard(opgeslagen).item.alleenLink, true);
  assert.equal(toonBewaard(opgeslagen).item.samenvatting, "");
  assert.deepEqual(toonBewaard(opgeslagen).item.punten, []);

  controleBeschikbaar = true;
  nu += kwartier;
  assert.equal((await draai()).status, 200);
  const herzien = await (await lijst()).json();
  assert.equal(herzien.hercontrole, undefined);
  assert.equal(herzien.items[0].samenvatting, samenvatting);
  const [bijgewerkt] = werkBewaardBij([opgeslagen], herzien);
  assert.equal(bijgewerkt.adres, bladwijzer.adres);
  assert.equal(bijgewerkt.item.geverifieerd, true);
  assert.equal(toonBewaard(bijgewerkt).item.samenvatting, samenvatting);
  assert.equal(toonBewaard(bijgewerkt).uitgebreid, undefined);

  kv.clear();
  waarden.clear();
  invoer.length = 0;
  nu = start;
  inFeed = false;
  rssTekst = rss;
  samenvatting = heeswijk.samenvatting;
  assert.equal((await draai()).status, 200);
  const oudePublicatie = kv.get("uur");
  waarden.set("kvDag", { dag: "2026-12-30", n: 900 });
  inFeed = true;
  controleBeschikbaar = false;
  nu += kwartier;
  assert.equal((await draai()).status, 200);
  assert.equal(kv.get("uur"), oudePublicatie, "de KV-dagrem slaat deze publicatie over");
  assert.equal(invoer.length, 1);

  inFeed = false;
  andereBron = true;
  controleBeschikbaar = true;
  nu += 50 * 60e3;
  assert.equal((await draai()).status, 200);
  assert.equal(invoer.length, 2);
  assert.ok(invoer[1].includes('"bron":"NOS, AD"'), "bewaarde en nieuwe bron zitten samen in de AI-invoer");
  const ingehaald = (await (await lijst()).json()).items;
  assert.equal(ingehaald.length, 1);
  assert.equal(ingehaald[0].id, kaart.id);
  assert.deepEqual(ingehaald[0].bronnen.map((b: { href: string }) => b.href), [href, heeswijk.bronnen[2].href]);

  kv.clear();
  waarden.clear();
  invoer.length = 0;
  nu = start;
  andereBron = false;
  zonderAntwoord = true;
  const ouder = voetbal[2], nieuwer = voetbal[3];
  sportNieuws = [ouder];
  assert.equal((await draai()).status, 200);
  nu += kwartier;
  sportNieuws = [ouder, nieuwer];
  assert.equal((await draai()).status, 200);
  assert.equal(invoer.length, 2);
  assert.ok(invoer.every((prompt) => prompt.includes(ouder.t) && !prompt.includes(nieuwer.t)));
  nu += kwartier;
  assert.equal((await draai()).status, 200);
  assert.equal(invoer.length, 3);
  assert.ok(invoer[2].includes(nieuwer.t) && !invoer[2].includes(ouder.t), "een tweede technische mislukking geeft de voetbalplek aan nieuw nieuws");
} finally {
  Date.now = echteKlok;
  globalThis.fetch = echteFetch;
}
