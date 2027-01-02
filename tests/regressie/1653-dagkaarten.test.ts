// #1653: gepubliceerde kaarten verdwenen zodra ze uit hun bronfeed vielen. Echte publicatie van 29-12 (11:30 en 17:45).
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dagkaarten } from "../../worker/src/dagkaarten";
import { meetVandaag, type VandaagHistorie } from "../../src/vandaagmeting";
import { magPubliceren } from "../../src/publicatie";
import { normLink } from "../../worker/src/cluster";
import { runDagcheck } from "../../worker/src/ophalen";
import type { RunCtx } from "../../worker/src/run-ctx";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
const lees = (u: string) => JSON.parse(readFileSync(`tests/fixtures/1616/respons-2912-${u}.json`, "utf8"));
const ochtend = lees("1130"), middag = lees("1745");
const kopie = <T>(x: T): T => structuredClone(x);

function ctx(opties: { items?: any[]; vorig?: any; entries?: any[]; bronnen?: string[]; meer?: unknown } = {}) {
  const vorig = opties.vorig ?? kopie(ochtend);
  const namen = opties.bronnen ?? [...new Set<string>(vorig.items.flatMap((i: any) => i.bronnen.map((b: any) => b.site)))];
  return {
    A: { iso: "2026-12-29" }, vorigUur: vorig, items: opties.items ?? kopie(middag.items), statItems: [], shown: [], clusters: [], st: {},
    srcFeeds: namen.map((naam, n) => ({ s: { naam }, urls: n ? [] : ["feed"] })), R: new Map([["feed", { entries: opties.entries ?? [] }]]),
    meer: {}, meerKeys: [], env: { NIEUWS: { get: async () => opties.meer === undefined ? null : JSON.stringify(opties.meer) } }, now: Date.parse("2026-12-29T17:46:00+01:00"), opslag: { get: async () => undefined, put: async () => {} },
  } as unknown as RunCtx;
}
const heeft = (c: RunCtx, id: string) => c.items.some((i) => i.id === id);
const reden = (c: RunCtx, id: string) => c.dagVervangen?.find((v) => v.id === id)?.reden;
const ruil = () => kopie(ochtend.items.find((i: any) => i.id === "ddqe0nge"));
const vorigMet = (...items: any[]) => ({ gegenereerd: ochtend.gegenereerd, items });

test("kaarten die uit de feed vielen komen terug; elk verlies heeft een reden", async () => {
  const c = ctx();
  await dagkaarten(c);
  for (const id of ["ddqe0nge", "7qcp9j8e", "0iw27jcf"]) assert.ok(heeft(c, id), id);
  assert.equal(new Set(c.items.map((i) => i.id)).size, c.items.length, "geen dubbele id's");
  const links = c.items.flatMap((i) => [...new Set<string>(i.bronnen.map((b: any) => normLink(b.href)))]);
  const oudeLinks = new Set(middag.items.flatMap((i: any) => i.bronnen.map((b: any) => normLink(b.href))));
  for (const i of c.items.filter((k) => !middag.items.some((m: any) => m.id === k.id)))
    for (const b of i.bronnen) assert.ok(!oudeLinks.has(normLink(b.href)) && links.filter((l) => l === normLink(b.href)).length === 1, `link dubbel: ${b.href}`);
  // puzzels en promotie vallen onder de bestaande publicatieregels
  for (const i of ochtend.items.filter((k: any) => k.geverifieerd && !k.alleenLink && magPubliceren(k))) assert.ok(heeft(c, i.id) || reden(c, i.id), `onverklaard: ${i.id}`);
  // dezelfde gebeurtenis onder een andere id of kop komt niet nog eens terug
  for (const id of ["3baon39m", "cgxbnhiw", "0jkcp39h", "1mwf77q7"]) { assert.ok(!heeft(c, id), id); assert.match(reden(c, id)!, /andere kaart/); }
  assert.deepEqual(c.items.map((i) => i.t), c.items.map((i) => i.t).sort((a, b) => b - a));
});

test("een tweede run houdt de teruggezette kaarten en redenen vast", async () => {
  const eerste = ctx();
  await dagkaarten(eerste);
  const tweede = ctx({ vorig: { gegenereerd: middag.gegenereerd, items: kopie(eerste.items), dagVervangen: eerste.dagVervangen } });
  await dagkaarten(tweede);
  assert.deepEqual(new Set(tweede.items.map((i) => i.id)), new Set(eerste.items.map((i) => i.id)));
  assert.deepEqual(tweede.dagVervangen, eerste.dagVervangen);
});

test("gewijzigde of ingetrokken bron, verwijderde bron en gisteren komen niet terug", async () => {
  const k = ruil();
  k.bronnen = [{ ...k.bronnen[0], ft: "Oude kop", fd: "Oude tekst" }];
  const entry = (t: string, s: string) => ({ l: k.bronnen[0].href, t, s });
  const proef = async (o: Parameters<typeof ctx>[0]) => { const c = ctx({ items: [], ...o }); await dagkaarten(c); return heeft(c, k.id); };
  const vorig = () => vorigMet(kopie(k));
  assert.equal(await proef({ vorig: vorig() }), true, "uit de feed");
  assert.equal(await proef({ vorig: vorig(), entries: [entry("Oude kop", "Oude tekst")] }), true, "ongewijzigd onder het feedmaximum");
  assert.equal(await proef({ vorig: vorig(), entries: [entry("Rectificatie", "Oude tekst")] }), false);
  assert.equal(await proef({ vorig: vorig(), entries: [entry("Oude kop", "Aangevulde tekst")] }), false);
  assert.equal(await proef({ vorig: vorigMet({ ...k, ingetrokken: true }) }), false);
  assert.equal(await proef({ vorig: vorig(), bronnen: ["Andere bron"] }), false);
  assert.equal(await proef({ vorig: vorigMet({ ...k, t: k.t - 86400e3 }) }), false);
  assert.equal(await proef({ vorig: { ...vorig(), gegenereerd: "2026-12-28T20:00:00Z" } }), false);
  assert.equal(await proef({ vorig: vorigMet({ ...k, geverifieerd: false }) }), false);
  const afgekeurd = ctx({ items: [], vorig: vorig() });
  afgekeurd.clusters = [{ key: "x", c: [{ href: k.bronnen[0].href }] }] as any;
  afgekeurd.geweigerd = new Set(["x"]);
  await dagkaarten(afgekeurd);
  assert.equal(heeft(afgekeurd, k.id), false);
});

test("Lees verder van een teruggezette kaart blijft bestaan", async () => {
  const k = { ...ruil(), meer: "sleutel" };
  const c = ctx({ items: [], vorig: vorigMet(k), meer: { items: { sleutel: { uitleg: ["a"] } } } });
  await dagkaarten(c);
  assert.deepEqual(c.meerKeys, ["sleutel"]);
  assert.deepEqual(c.meer.sleutel, { uitleg: ["a"] });
  const zonder = ctx({ items: [], vorig: vorigMet(kopie(k)) });
  await dagkaarten(zonder);
  assert.equal(zonder.items[0].meer, undefined);
});

test("het dagrapport verklaart een niet teruggezette kaart met de reden van de Worker", () => {
  const nu = Date.parse("2026-12-29T17:46:00+01:00");
  const weg = kopie(ochtend.items.find((i: any) => i.id === "3baon39m"));
  const uur = { gegenereerd: middag.gegenereerd, items: middag.items, dagVervangen: [{ id: weg.id, reden: "zelfde verhaal staat op een andere kaart", naar: ["2ern5qiu"] }] };
  const historie: VandaagHistorie = [];
  meetVandaag("1130", Date.parse("2026-12-29T11:30:13+01:00"), kopie(ochtend), { uur: null, "data-vooraf": null, statisch: null }, ochtend.items, historie, new Map());
  const m = meetVandaag("1745", nu, { ...kopie(middag), routine_gegenereerd: null }, { uur: JSON.stringify(uur), "data-vooraf": null, statisch: null }, middag.items, historie, new Map(), "uurmerge");
  assert.deepEqual(m.sindsVorige!.respons.verschillen.find((v) => v.id === weg.id)?.soort, "uitgesloten");
  assert.match(m.sindsVorige!.respons.verschillen.find((v) => v.id === weg.id)!.reden, /^Worker: zelfde verhaal/);
});

test("een veto voor een ander nieuwsfeit gaat voor woordovereenkomst: twee dartsnederlagen", async () => {
  const c = ctx();
  await dagkaarten(c);
  assert.ok(heeft(c, "5ipenl84"), "Kevin Doets is niet hetzelfde verhaal als Gian van Veen");
  assert.ok(heeft(c, "9pefqugy"));
});

test("buiten de feed: verwijderd of gewijzigd bij de bron komt niet terug, onleesbaar blijft staan", async () => {
  const k = ruil();
  k.bronnen = [k.bronnen[0]];
  const opslag = new Map<string, unknown>();
  let antwoord = { status: 200, text: JSON.stringify(["kop een", "", "/a"]) };
  const proef = async (na: number) => {
    const c = ctx({ items: [], vorig: vorigMet(kopie(k)) });
    c.now += na;
    c.opslag = { get: async (s: string) => structuredClone(opslag.get(s)), put: async (s: string, v: unknown) => { opslag.set(s, v); } } as any;
    (c.env as any).FETCHER = { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: RequestInit) =>
      Response.json(JSON.parse(String(init.body)).jobs.map((j: any) => ({ url: j.url, ...antwoord }))) }) };
    await dagkaarten(c);
    return heeft(c, k.id) ? "" : reden(c, k.id);
  };
  const uur = 61 * 60e3;
  assert.equal(await proef(0), "");
  antwoord = { status: 403, text: "" };
  assert.equal(await proef(uur), "", "niet te beoordelen");
  antwoord = { status: 200, text: JSON.stringify(["kop twee", "", "/a"]) };
  assert.equal(await proef(uur + 60e3), "", "pas na een uur opnieuw controleren");
  assert.equal(await proef(2 * uur), "artikel gewijzigd bij de bron");
  assert.equal(await proef(2 * uur + 60e3), "artikel gewijzigd bij de bron", "het oordeel blijft");
  opslag.clear();
  antwoord = { status: 410, text: "" };
  assert.equal(await proef(0), "artikel verwijderd bij de bron");
});

test("de broncontrole herkent 404, doorverwijzing naar de voorpagina en een andere site", async () => {
  const echt = globalThis.fetch;
  const pagina = (titel: string) => new Response(`<head><meta property="og:title" content="${titel}"></head>`, { headers: { "content-type": "text/html" } });
  const proef = async (antwoord: (url: string) => Response) => {
    globalThis.fetch = (async (u: any) => Object.defineProperty(antwoord(String(u)), "url", { value: String(u) })) as typeof fetch;
    return runDagcheck({ url: "https://www.voorbeeld.nl/nieuws/1", kind: "dagcheck" }, Date.now());
  };
  const naar = (doel: string) => (u: string) => u.includes("/nieuws/") ? new Response(null, { status: 302, headers: { location: doel } }) : pagina("x");
  try {
    assert.equal((await proef(() => new Response(null, { status: 404 }))).status, 410);
    assert.equal((await proef(naar("https://www.voorbeeld.nl/"))).status, 410);
    assert.equal((await proef(naar("https://toestemming.example/muur"))).status, 0);
    assert.match((await proef(() => pagina("Kop van nu"))).text!, /Kop van nu/);
  } finally { globalThis.fetch = echt; }
});

test("een mislukte of achterlopende lezing van meer houdt de publicatie tegen en wist niets blijvend", async () => {
  const k = { ...ruil(), meer: "sleutel" };
  const proef = async (get: () => Promise<string | null>, stand?: unknown) => {
    const c = ctx({ items: [], vorig: vorigMet(kopie(k)) });
    (c.env as any).NIEUWS = { get };
    c.opslag = { get: async (s: string) => s === "kvstand" ? stand : undefined, put: async () => {} } as any;
    await dagkaarten(c);
    return !!c.publicatieOverslaan;
  };
  const nu = ctx().now;
  assert.equal(await proef(async () => { throw new Error("KV"); }), true);
  assert.equal(await proef(async () => null, { meer: { at: nu - 60e3, h: "nieuwer" } }), true);
  assert.equal(await proef(async () => null), false);
});

test("het dagrapport leest de redenen uit uur ook bij een respons uit data-vooraf", () => {
  const nu = Date.parse("2026-12-29T17:46:00+01:00"), gen = middag.gegenereerd;
  const weg = kopie(ochtend.items.find((i: any) => i.id === "3baon39m"));
  const uur = { gegenereerd: gen, items: middag.items, dagVervangen: [{ id: weg.id, reden: "zelfde verhaal staat op een andere kaart", naar: [] }] };
  const historie: VandaagHistorie = [];
  meetVandaag("1130", Date.parse("2026-12-29T11:30:13+01:00"), kopie(ochtend), { uur: null, "data-vooraf": null, statisch: null }, ochtend.items, historie, new Map());
  const data = { ...kopie(middag), uur: { gegenereerd: gen }, routine_gegenereerd: undefined };
  const m = meetVandaag("1745", nu, data, { uur: JSON.stringify(uur), "data-vooraf": JSON.stringify(data), statisch: null }, middag.items, historie, new Map(), "data-vooraf");
  assert.match(m.sindsVorige!.respons.verschillen.find((v) => v.id === weg.id)!.reden, /^Worker: zelfde verhaal/);
});

test("woorden in de uitleg alleen voegen verschillende nieuwsfeiten niet samen", async () => {
  const c = ctx();
  await dagkaarten(c);
  assert.ok(heeft(c, "cwvpmv1s"));
  assert.ok(heeft(c, "alun5j1l"), "spaargeld bij Ayvens en NIBC is iets anders dan vertraagde betalingen in Haarlem");
  assert.ok(heeft(c, "7835gnb2"), "twee oproepen met een e-mailadres");
  assert.ok(heeft(c, "53a672v7"), "de aanval is iets anders dan de reacties erop");
});

const metBron = (ft: string) => {
  const k = ruil();
  k.bronnen = [{ ...k.bronnen[0], ft, fd: "Rusland en Oekra\u00efne hebben opnieuw gevangenen geruild, melden beide landen." }];
  return k;
};
function paginas(c: RunCtx, opslag: Map<string, unknown>, antwoord: { status: number; text: string }, gevraagd: string[] = []) {
  c.opslag = { get: async (s: string) => structuredClone(opslag.get(s)), put: async (s: string, v: unknown) => { opslag.set(s, v); } } as any;
  (c.env as any).FETCHER = { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: RequestInit) =>
    Response.json(JSON.parse(String(init.body)).jobs.map((j: any) => { gevraagd.push(j.url); return { url: j.url, ...antwoord }; })) }) };
}
const pagina = (titel: string) => ({ status: 200, text: JSON.stringify([titel, "Andere uitleg", "/artikel"]) });

test("een correctie v\u00f3\u00f3r de eerste paginacontrole blijft niet staan", async () => {
  const proef = async (titel: string) => {
    const c = ctx({ items: [], vorig: vorigMet(metBron("Rusland en Oekra\u00efne ruilen gevangenen")) });
    paginas(c, new Map(), pagina(titel));
    await dagkaarten(c);
    return c.items.length;
  };
  assert.equal(await proef("Rectificatie: geen gevangenenruil"), 0);
  assert.equal(await proef("Toch geen gevangenen geruild"), 0);
  assert.equal(await proef("Rusland en Oekra&iuml;ne ruilen gevangenen | NOS"), 1);
});

test("zolang de kaart in de feed staat wordt het uitgangspunt vastgelegd", async () => {
  const opslag = new Map<string, unknown>(), gevraagd: string[] = [];
  const k = metBron("Kop in de feed");
  const draai = async (items: any[], entries: any[], titel: string) => {
    const c = ctx({ items, vorig: vorigMet(kopie(k)), entries });
    paginas(c, opslag, pagina(titel), gevraagd);
    await dagkaarten(c);
    return c.items.length;
  };
  const entries = [{ l: k.bronnen[0].href, t: "Kop in de feed", s: k.bronnen[0].fd }];
  // de paginakop wijkt af van de feedkop: dat mag zolang de pagina zelf gelijk blijft
  await draai([kopie(k)], entries, "Paginakop");
  await draai([kopie(k)], entries, "Paginakop");
  assert.equal(gevraagd.length, 1, "\u00e9\u00e9n uitgangspunt per feedtekst");
  assert.equal(await draai([], [], "Paginakop"), 1);
});

test("een kaart uit de samenvatwachtrij wordt ook bij de bron gecontroleerd", async () => {
  for (const status of [404, 410]) {
    const k = metBron("Kop in de feed");
    const c = ctx({ items: [kopie(k)], vorig: vorigMet(kopie(k)) });
    paginas(c, new Map(), { status, text: "" });
    await dagkaarten(c);
    assert.equal(heeft(c, k.id), false);
    assert.equal(reden(c, k.id), "artikel verwijderd bij de bron");
  }
  // ook zonder bruikbare vorige publicatie
  const c = ctx({ items: [metBron("Kop in de feed")], vorig: { gegenereerd: "2026-12-28T20:00:00Z", items: [] }, bronnen: ruil().bronnen.map((b: any) => b.site) });
  paginas(c, new Map(), { status: 410, text: "" });
  await dagkaarten(c);
  assert.deepEqual(c.items, []);
});

test("stroomuitval in Haarlem en in Leiden blijven twee kaarten", async () => {
  const kaart = (id: string, plaats: string) => ({ ...ruil(), id, kop: `Grote stroomuitval in ${plaats} treft duizenden huishoudens`,
    ai: `In ${plaats} zitten duizenden huishoudens zonder stroom.`, samenvatting: `Door een storing hebben duizenden huishoudens in ${plaats} geen stroom. De netbeheerder werkt aan herstel.`,
    bronnen: [{ ...ruil().bronnen[0], href: `https://voorbeeld.nl/${id}` }] });
  const c = ctx({ items: [kaart("leiden", "Leiden")], vorig: vorigMet(kaart("haarlem", "Haarlem")) });
  await dagkaarten(c);
  assert.ok(heeft(c, "haarlem") && heeft(c, "leiden"));
});

const artikel = (titel: string, ...alineas: string[]) => ({ status: 200, text: JSON.stringify([titel, "Paginabeschrijving", "/artikel", ...alineas]) });

test("andere kop en beschrijving op de pagina dan in de feed is geen wijziging", async () => {
  const proef = async (antwoord: { status: number; text: string }) => {
    const c = ctx({ items: [], vorig: vorigMet(metBron("Rusland en Oekraïne ruilen gevangenen")) });
    paginas(c, new Map(), antwoord);
    await dagkaarten(c);
    return c.items.length;
  };
  assert.equal(await proef(artikel("Honderden militairen weer thuis na deal met Moskou")), 1);
  assert.equal(await proef(artikel("Honderden militairen weer thuis", "Correctie: eerder stond hier een verkeerd aantal militairen.")), 0);
});

test("een verwijderd artikel verdwijnt ook als de oude feedvermelding nog binnenkomt", async () => {
  const k = metBron("Kop in de feed"), opslag = new Map<string, unknown>();
  const entries = [{ l: k.bronnen[0].href, t: "Kop in de feed", s: k.bronnen[0].fd }];
  const draai = async (na: number, antwoord: { status: number; text: string }) => {
    const c = ctx({ items: [kopie(k)], vorig: vorigMet(kopie(k)), entries });
    c.now += na;
    paginas(c, opslag, antwoord);
    await dagkaarten(c);
    return c;
  };
  assert.equal((await draai(0, artikel("Kop"))).items.length, 1);
  for (const na of [61 * 60e3, 62 * 60e3]) {
    const c = await draai(na, { status: 410, text: "" });
    assert.deepEqual(c.items, []);
    assert.equal(reden(c, k.id), "artikel verwijderd bij de bron");
  }
});

test("een correctie in alleen de artikeltekst wordt herkend", async () => {
  const k = metBron("Kop in de feed"), opslag = new Map<string, unknown>(), echt = globalThis.fetch;
  let bedrag = "tien";
  globalThis.fetch = (async (u: any) => Object.defineProperty(new Response(`<head><meta property="og:title" content="Kop"></head><body><article><p>Bij de brand in het centrum raakten volgens de brandweer ${bedrag} mensen gewond, meldt een woordvoerder.</p></article></body>`, { headers: { "content-type": "text/html" } }), "url", { value: String(u) })) as typeof fetch;
  try {
    const draai = async (na: number) => {
      const c = ctx({ items: [], vorig: vorigMet(kopie(k)) });
      c.now += na;
      const res = await runDagcheck({ url: k.bronnen[0].href, kind: "dagcheck" }, Date.now());
      paginas(c, opslag, { status: res.status, text: res.text! });
      await dagkaarten(c);
      return c.items.length;
    };
    assert.equal(await draai(0), 1);
    assert.equal(await draai(61 * 60e3), 1);
    bedrag = "twee";
    assert.equal(await draai(122 * 60e3), 0);
  } finally { globalThis.fetch = echt; }
});
