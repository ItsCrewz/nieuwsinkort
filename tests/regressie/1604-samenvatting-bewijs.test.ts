// Meer beschikbare artikeltekst voor samenvattingen (#1604). Alles met mocks: geen netwerk, geen echte AI.
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { Runner } from "../../worker/src/index";
import { ART_KERN, artikelTekst } from "../../worker/src/artikel";
import { verversArtikels } from "../../worker/src/artikel-verversen";
import { artKern, begrensArtOpslag, vergelijkFeedBewijs } from "../../worker/src/brontekst";
import { runArt } from "../../worker/src/ophalen";
import { parseFeed } from "../../worker/src/parse";
import { bronTekstKern, tekstHash, type BronBewijs } from "../../worker/src/verificatie";
import { normLink } from "../../src/linknorm";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
let n = 0;
const t = async (naam: string, fn: () => unknown) => { await fn(); n++; console.log("✓", naam); };
const zin = (i: number) => `Alinea ${i} vertelt dat de gemeente vandaag opnieuw uitleg geeft over de werkzaamheden aan de brug in het centrum.`;
const zinnen = (van: number, tot: number) => Array.from({ length: tot - van }, (_, i) => zin(van + i));
const p = (ps: string[]) => ps.map((x) => `<p>${x}</p>`).join("");

await t("feed: s blijft de beschrijving (max 600), lang is de langste tekst en eindigt op een zin", () => {
  const xml = `<rss><item><title>Brug dicht</title><link>https://www.nhnieuws.nl/a</link><description>Korte intro over de brug.</description><content:encoded><![CDATA[${p(zinnen(0, 60))}]]></content:encoded></item></rss>`;
  const [e] = parseFeed(xml, "https://www.nhnieuws.nl/rss");
  assert.equal(e.s, "Korte intro over de brug.");
  assert.ok(e.lang!.length > 3000 && e.lang!.length <= 4000);
  assert.ok(e.lang!.endsWith("."));
  assert.equal(parseFeed(`<rss><item><title>x</title><link>https://a.nl/b</link><description>Alleen dit.</description></item></rss>`, "https://a.nl/rss")[0].lang, undefined);
});

await t("extractie: tot 6000 tekens, gat binnen hetzelfde artikel, niet bij beperkte pagina's", () => {
  const html = `<article>${p(zinnen(0, 4))}${"<div></div>".repeat(500)}${p(zinnen(4, 6))}</article>`;
  assert.equal(artikelTekst(html).length, 6);
  assert.equal(artikelTekst(html, ART_KERN, false).length, 4);
  const lang = artikelTekst(`<article>${p(zinnen(0, 100))}</article>`).join(" ").length;
  assert.ok(lang > 5000 && lang < 6100);
});

await t("extractie: overlange JSON-LD-alinea als er verder niets is", () => {
  const ld = JSON.stringify({ "@type": "NewsArticle", articleBody: zinnen(0, 30).join(" ") });
  assert.ok(artikelTekst(`<script type="application/ld+json">${ld}</script>`).join(" ").length > 2000);
});

await t("vingerafdruk: meer opgeslagen tekst telt niet boven de oude grens", () => {
  const html = `<article>${p(zinnen(0, 60))}</article>`;
  const oud = artikelTekst(html, ART_KERN, false), nieuw = artikelTekst(html);
  assert.ok(nieuw.length > oud.length);
  assert.deepEqual(artKern("https://a.nl/x", nieuw), oud);
});

await t("verversen: dezelfde oude HTML-extractie schuift de vingerafdruk mee, ook over grote gaten", async () => {
  const url = "https://www.nhnieuws.nl/nieuws/1", l = normLink(url), id = tekstHash(l);
  const gat = "<div></div>".repeat(500);
  const html = (laatste = zinnen(48, 73)) => `<article>${p(zinnen(0, 24))}${gat}${p(zinnen(24, 48))}${gat}${p(laatste)}</article>`;
  const oud = artikelTekst(html(), ART_KERN, false), nieuw = artikelTekst(html());
  const oudeHash = bronTekstKern(oud.join(" "));
  const nieuweHash = bronTekstKern(artKern(url, nieuw).join(" "));
  assert.notEqual(oudeHash, nieuweHash);
  assert.equal(oud[0], zin(48));
  assert.ok(oud.every((al) => nieuw.includes(al)));
  const st: any = { art: { [l]: oud }, sums: { k: { bronVersie: { rss: {}, art: { [id]: oudeHash } } } }, diep: { [l]: {} } };
  const c: any = { st, now: Date.now(), since: 0, clusters: [{ cat: "nl", c: [{ href: url }] }], env: { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: RequestInit) => Response.json(await Promise.all(JSON.parse(String(init.body)).jobs.map((j: any) => runArt(j, c.now)))) }) } } };
  const echte = globalThis.fetch;
  let pagina = html();
  globalThis.fetch = async () => new Response(pagina, { headers: { "content-type": "text/html" } });
  try {
    await verversArtikels(c);
    assert.equal(st.sums.k.bronVersie.art[id], nieuweHash);
    assert.equal(st.artVrij[l], 1);
    assert.ok(st.diep[l]);
    // Een wijziging tijdens de eerste verversing mag de opgeslagen vingerafdruk niet verschuiven.
    pagina = html([zin(99), ...zinnen(49, 73)]);
    st.art[l] = oud;
    delete st.artVrij[l];
    delete st.artKernen[l];
    st.artAt[l] = 0;
    st.sums.k.bronVersie.art[id] = oudeHash;
    await verversArtikels(c);
    assert.equal(st.sums.k.bronVersie.art[id], oudeHash);
    assert.equal(st.diep[l], undefined);
  } finally { globalThis.fetch = echte; }
});

await t("opslaggrens: boven het plafond terug naar de oude grens, open en primaire bronnen niet", () => {
  const st: any = { art: { "a.nl/1": zinnen(0, 50), "cbs.nl/x": zinnen(0, 50) } };
  begrensArtOpslag(st, 100);
  assert.ok(st.art["a.nl/1"].join(" ").length <= ART_KERN + 30);
  assert.equal(st.art["cbs.nl/x"].length, 50);
});

await t("runArt: pagina met betaalmuur is niet vrij en krijgt geen extra tekst", async () => {
  const echte = globalThis.fetch;
  const pagina = (vrij: boolean) => `<script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree":${vrij}}</script><article>${p(zinnen(0, 60))}</article>`;
  try {
    for (const vrij of [true, false]) {
      globalThis.fetch = (async () => new Response(pagina(vrij), { headers: { "content-type": "text/html" } })) as any;
      const r = await runArt({ url: "https://www.voorbeeld.nl/a", kind: "art" }, Date.now());
      assert.equal(r.vrij, vrij);
      assert.equal(r.json.join(" ").length > ART_KERN + 500, vrij);
    }
  } finally { globalThis.fetch = echte; }
});

// geldig: één bericht met een geslaagde samenvatting; het getal staat in de lange feedtekst of in het artikel van een tweede bron
async function run(neuronen = 0, runs = 1, geldig?: {
  bron: "feed" | "artikel"; routine?: boolean; weg?: number[]; artikelcache?: "kort" | "leeg";
  wijzig?: "artikel" | "staart" | "feed" | "beperking" | 0 | 403 | 404 | 410 | 429 | 500;
  oudeState?: boolean; oudBewijs?: boolean; buitenKern?: boolean; budgetOp?: boolean; uitleg?: boolean; laat?: boolean;
  jina?: { status: 401 | 410; direct: 404 | 500 };
}, batchMislukt = false) {
  const nu = Date.now();
  const e = (l: string, titel: string, extra: { lang?: string; d?: number } = {}) => ({ t: titel, l, s: "De gemeente geeft vandaag uitleg over het onderwerp en verwacht binnenkort meer duidelijkheid voor inwoners en ondernemers in de stad, die al lang op nieuws wachten en vragen hebben over de planning en de kosten.", d: nu - 20 * 60e3, ...extra });
  const FEED = "https://www.voorbeeld.nl/rss";
  const art = geldig?.jina ? "https://www.nu.nl/brug" : "https://www.voorbeeld.nl/brug", muur = "https://www.ander.nl/station", feed = "https://www.derde.nl/zwembad", dicht = "https://www.vierde.nl/markt";
  const entries = [
    e(art, "Brug in het centrum maandenlang dicht"),
    e(dicht, "Weekmarkt verhuist tijdelijk naar parkeerterrein"),
    e(muur, "Station krijgt nieuwe fietsenstalling"),
    e(feed, "Zwembad opent na verbouwing", { lang: Array.from({ length: 20 }, (_, i) => `Feedzin ${i} beschrijft dat het zwembad na de verbouwing weer bezoekers ontvangt.`).join("\n") }),
  ];
  let getal = "In totaal komen er 4900 woningen bij.", staart = zin(39);
  const metGetal = () => [...zinnen(0, 7), getal, ...zinnen(7, 39), staart];
  const artikelAlineas = () => geldig?.buitenKern
    ? [zinnen(0, 7).join(" "), [getal, ...zinnen(7, 39), staart].join(" ")] : metGetal();
  const rss = (entry: ReturnType<typeof e>, lang: string) => {
    const [item] = parseFeed(`<rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><item><title>${entry.t}</title><link>${entry.l}</link><description>${entry.s}</description>${lang}</item></rss>`, FEED);
    return { ...item, d: entry.d };
  };
  const tweedeBron: ReturnType<typeof e>[] = [], derdeBron: ReturnType<typeof e>[] = [];
  if (geldig) {
    const titel = "Gemeente bouwt nieuwe woningen aan het spoor";
    const eerste = e(art, titel, geldig.bron === "feed" && !geldig.weg ? { lang: metGetal().join("\n") } : {});
    entries.splice(0, entries.length, geldig.wijzig === "feed"
      ? rss(eerste, `<content:encoded><![CDATA[${p(metGetal())}]]></content:encoded>`) : eerste);
    if (geldig.jina) entries[0].s = "De gemeente geeft uitleg over woningbouw.";
    if (!geldig.jina && (geldig.bron === "artikel" || geldig.weg)) tweedeBron.push(e(feed, titel, {
      d: nu - 30 * 60e3, ...(geldig.bron === "feed" ? { lang: metGetal().join("\n") } : {}),
    }));
    if (geldig.weg) derdeBron.push(e(dicht, titel));
  }
  const som = { id: 1, kop: "Gemeente bouwt nieuwe woningen aan spoor", ai: "De gemeente bouwt 4900 woningen aan het spoor in het centrum.", samenvatting: "De gemeente geeft uitleg over de planning en de kosten voor inwoners en ondernemers in de stad.", punten: [] };
  const publicaties: string[] = [], meer: string[] = [], prompts: string[][] = [];
  let statisch = "", zonderFeed = false;
  let verdwenen: number[] = [];
  let veranderd = false, budgetOp = false;
  const aanroepen: number[] = [];
  const gevraagd: string[] = [], jinaJobs: string[] = [], invoer: { titel: string; tekst: string }[] = [], logs: string[] = [];
  const antwoord = (j: any) => {
    if (j.url === FEED) return { url: FEED, ok: true, entries: zonderFeed || verdwenen.includes(0) ? [] : entries, videos: [] };
    if (j.url === FEED + "2") return { url: j.url, ok: true, entries: verdwenen.includes(1) ? [] : tweedeBron, videos: [] };
    if (j.url === FEED + "3") return { url: j.url, ok: true, entries: verdwenen.includes(2) ? [] : derdeBron, videos: [] };
    if (geldig?.jina && j.url === art && j.kind === "artj") {
      jinaJobs.push(j.url);
      return veranderd ? { url: j.url, ok: false, status: geldig.jina.status } : { url: j.url, ok: true, status: 200, json: artikelAlineas() };
    }
    if (j.kind !== "art") return { url: j.url, ok: false, status: 404 };
    gevraagd.push(j.url);
    if (geldig?.bron === "artikel" && j.url === feed) {
      if (veranderd && typeof geldig.wijzig === "number") return { url: j.url, ok: false, status: geldig.wijzig };
      if (veranderd && geldig.wijzig === "beperking") return { url: j.url, ok: false, status: 503, vrij: false };
      return { url: j.url, ok: true, status: 200, vrij: true, json: artikelAlineas() };
    }
    if (geldig?.jina && j.url === art) return { url: j.url, ok: false, status: geldig.jina.direct };
    if (j.url === art) return { url: j.url, ok: true, status: 200, vrij: true, json: zinnen(0, 40) };
    if (j.url === muur) return { url: j.url, ok: true, status: 200, vrij: false, json: zinnen(100, 120) };
    return { url: j.url, ok: false, status: 403, json: [] };
  };
  const kv = new Map<string, string>(), data = new Map<string, unknown>();
  const env: any = {
    SITE: "https://lokaal", MODEL: "m", SMALL_MODEL: "klein", NEURON_FACTOR: "1", AI: { run: async (_m: string, o: any) => {
      const user = String(o?.messages?.[1]?.content || "");
      // alleen samenvatten en controleren tellen; uitleg en overzichten zijn andere prompts
      if (/Te controleren:|Vat elk bericht samen/.test(user)) aanroepen[aanroepen.length - 1]++;
      if (geldig && user.includes("Te controleren:")) return { response: JSON.stringify({ items: [{ id: 1, ok: true }] }) };
      if (geldig?.uitleg && user.includes("Schrijf voor elk bericht een eenvoudige langere uitleg")) {
        const getal = user.includes("5100 woningen") ? "5100" : "4900";
        return { response: JSON.stringify({ items: [{ id: 1, uitleg: [`De stukken noemen ${getal} woningen.`, ...zinnen(1, 4)], perBron: [] }] }) };
      }
      const m = user.match(/Berichten:\n(\[[\s\S]*?\}\])/);
      if (m) invoer.push(...JSON.parse(m[1]));
      return { response: geldig ? JSON.stringify({ items: [som] }) : "{}" };
    } },
    NIEUWS: { get: async (k: string, tp?: string) => { const v = k.startsWith("vid-neurons:") ? String(budgetOp ? 9000 : neuronen) : kv.get(k); return v == null ? null : tp === "json" ? JSON.parse(v) : v; }, put: async (k: string, v: string) => { kv.set(k, v); } },
    FETCHER: { idFromName: (x: string) => x, get: (id: string) => ({ fetch: async (_u: string, init: any) => {
      const rs = JSON.parse(init.body).jobs.map(antwoord);
      return batchMislukt && id.startsWith("vooraf") ? new Response(null, { status: 503 }) : Response.json(rs);
    } }) },
  };
  const bronnen = { groepen: [{ id: "nl", bronnen: [
    { id: "v", naam: "Voorbeeld", feeds: [{ url: FEED }] },
    ...(tweedeBron.length ? [{ id: "d", naam: "Derde", feeds: [{ url: FEED + "2" }] }] : []),
    ...(derdeBron.length ? [{ id: "a", naam: "Ander", feeds: [{ url: FEED + "3" }] }] : []),
  ] }] };
  const echte = globalThis.fetch, log = console.log;
  globalThis.fetch = (async (u: any) => String(u).includes("/bronnen.json") ? Response.json(bronnen)
    : statisch && String(u).includes("/data.json?statisch=1") ? new Response(statisch) : new Response("nee", { status: 404 })) as any;
  console.log = (...a: unknown[]) => { logs.push(a.join(" ")); };
  try {
    const ctx: any = { storage: { get: async (k: string) => data.get(k), put: async (k: string, v: unknown) => { data.set(k, v); }, setAlarm: async () => {}, getAlarm: async () => null, delete: async (k: string) => { data.delete(k); } }, blockConcurrencyWhile: async (fn: any) => fn() };
    for (let i = 0; i < runs; i++) {
      if (geldig) {
        const stand = data.get("kvstand") as { uur?: { at: number } } | undefined;
        if (stand?.uur) stand.uur.at = 0;
      }
      if (geldig && i === 1 && (geldig.weg || geldig.wijzig !== undefined || geldig.jina)) {
        const stand = data.get("kvstand") as { meer?: { at: number } } | undefined;
        if (stand?.meer) stand.meer.at = 0;
        verdwenen = geldig.weg || [];
        if (geldig.routine) statisch = publicaties[0];
        if (geldig.oudeState || geldig.oudBewijs) {
          const sums = JSON.parse(String(data.get("st:sums")));
          for (const s of Object.values(sums) as { bronBewijs?: { delen?: unknown } }[]) {
            if (geldig.oudeState) delete s.bronBewijs;
            else if (s.bronBewijs) delete s.bronBewijs.delen;
          }
          data.set("st:sums", JSON.stringify(sums));
        }
        if (geldig.artikelcache === "leeg") data.set("st:art", "{}");
        if (geldig.artikelcache === "kort") data.set("st:art", JSON.stringify({ [normLink(feed)]: zinnen(0, 7) }));
        if (geldig.wijzig !== undefined || geldig.jina) {
          veranderd = true;
          budgetOp = !!geldig.budgetOp;
          const rest = JSON.parse(String(data.get("st:rest")));
          if (!geldig.laat) rest.artAt = {};
          if (geldig.wijzig === "artikel") {
            getal = getal.replace("4900", "5100");
            som.ai = som.ai.replace("4900", "5100");
          }
          if (geldig.wijzig === "staart") staart = zin(99);
          if (geldig.wijzig === "feed") {
            entries[0] = rss(entries[0], "");
            assert.equal(entries[0].lang, undefined);
          }
          if (geldig.wijzig === 403) delete rest.artVrij;
          data.set("st:rest", JSON.stringify(rest));
        }
      } else if (geldig?.routine && !geldig.weg) {
        if (i === 1) {
          statisch = publicaties[0];
          entries[0].s += " Volgens de gemeente is het ontwerp besproken. Binnenkort ligt het plan ter inzage voor alle bewoners van de stad en krijgen zij meer informatie.";
          assert.ok(entries[0].s.length > 300);
        }
        zonderFeed = i === 2 || i === 4;
        if (i === 3) {
          entries[0].lang = metGetal().join("\n").replace("4900", "5100");
          som.ai = som.ai.replace("4900", "5100");
        }
        if (i === 4) {
          statisch = "";
          const sums = JSON.parse(String(data.get("st:sums")));
          for (const s of Object.values(sums) as { at: number; bronBewijs: { d: number } }[]) {
            s.at -= 48 * 3600e3;
            s.bronBewijs.d -= 48 * 3600e3;
          }
          data.set("st:sums", JSON.stringify(sums));
        }
      }
      invoer.length = 0;
      aanroepen.push(0);
      await new Runner(ctx, env).run(true);
      publicaties.push(kv.get("uur") || "");
      meer.push(kv.get("meer") || "");
      prompts.push(invoer.map((x) => x.tekst));
    }
  } finally { globalThis.fetch = echte; console.log = log; }
  const tekst = (titel: string) => invoer.find((x) => x.titel.startsWith(titel))?.tekst || "";
  return { gevraagd, jinaJobs, meer, aanroepen, tekst, logs, art, muur, feed, dicht, uur: kv.get("uur") || "", publicaties, data, prompts };
}

await t("run: artikel vóór de AI opgehaald en gebruikt, beperkte pagina niet, lange feedtekst wel, geen dubbele verzoeken", async () => {
  const r = await run();
  assert.equal(r.gevraagd.filter((u) => u === r.art).length, 1);
  assert.equal(r.gevraagd.filter((u) => u === r.muur).length, 1);
  assert.equal(r.gevraagd.filter((u) => u === r.feed).length, 0);
  assert.equal(r.gevraagd.filter((u) => u === r.dicht).length, 1);
  const brug = r.tekst("Brug");
  assert.ok(brug.includes(zin(10)) && brug.length <= 2000 && brug.length > 1500);
  assert.ok(!r.tekst("Station").includes("Alinea 1"));
  assert.ok(r.tekst("Zwembad").includes("Feedzin 10"));
  assert.ok(!r.uur.includes("Feedzin") && !r.uur.includes('"lang"'));
  const regel = r.logs.find((x) => x.startsWith("invoer "))!;
  assert.ok(regel.includes('"vierde.nl 403":1') && !regel.includes("Alinea"));
});

await t("run: ook uit de cache komt geen tekst van een beperkte pagina in de ruimere invoer", async () => {
  const r = await run(0, 2);
  assert.ok(r.tekst("Brug").includes(zin(10)));
  assert.ok(r.tekst("Station") && !r.tekst("Station").includes("Alinea 1"));
});

await t("run: op 70% van het neuronenbudget gebruikt het kleine model de bestaande invoer", async () => {
  const r = await run(6300);
  const brug = r.tekst("Brug"), zwembad = r.tekst("Zwembad");
  assert.ok(brug.includes("De gemeente geeft vandaag uitleg") && !brug.includes("Alinea"));
  assert.ok(zwembad.includes("De gemeente geeft vandaag uitleg") && !zwembad.includes("Feedzin"));
  assert.deepEqual(JSON.parse(r.uur).meta.aiModellen, ["klein"]);
});

await t("twee runs: getal voorbij teken 600 en artikel > 2400: geen tweede AI-aanroep, kaart blijft", async () => {
  assert.ok(zinnen(0, 7).join(" ").length > 600 && zinnen(0, 40).join(" ").length > ART_KERN);
  for (const bron of ["feed", "artikel"] as const) {
    const r = await run(0, 2, { bron });
    assert.ok(r.aanroepen[0] > 0, bron);
    assert.equal(r.aanroepen[1], 0, bron);
    assert.ok(r.uur.includes("4900 woningen"), bron);
  }
});

await t("run: zonder geslaagde samenvatting wordt vooraf opgehaalde tekst niet opnieuw opgehaald", async () => {
  const r = await run(0, 2);
  for (const u of [r.art, r.muur, r.dicht]) assert.equal(r.gevraagd.filter((x) => x === u).length, 1, u);
});

await t("routine: gepubliceerde kaart zonder feed hergebruikt de samenvatting; gewijzigde feedtekst telt bij terugkeer", async () => {
  const r = await run(0, 4, { bron: "feed", routine: true });
  assert.deepEqual(r.aanroepen, [2, 2, 0, 2]);
  const item = JSON.parse(r.publicaties[2]).items[0];
  assert.match(item.ai, /4900 woningen/);
  assert.equal(item.geverifieerd, true);
  assert.ok(!r.publicaties[2].includes(zin(7)) && !r.publicaties[2].includes('"lang"'));
  assert.match(JSON.parse(r.uur).items[0].ai, /5100 woningen/);
  assert.ok(!String(r.data.get("st:sums")).includes(zin(7)));
});

await t("bronbewijs verloopt samen met de samenvatting", async () => {
  const r = await run(0, 5, { bron: "feed", routine: true });
  assert.equal(r.aanroepen[4], 0);
  assert.equal(r.data.get("st:sums"), "{}");
});

await t("routine en gewone kaarten houden hun oordeel bij uitval van elke combinatie van bronnen", async () => {
  for (const routine of [false, true]) {
    for (const bron of ["feed", "artikel"] as const) {
      for (const weg of [[0], [1], [2], [0, 1], [0, 2], [1, 2], [0, 1, 2]]) {
        for (const artikelcache of (bron === "artikel" ? ["kort", "leeg"] : [undefined]) as ("kort" | "leeg" | undefined)[]) {
          const geval = JSON.stringify({ routine, bron, weg, artikelcache });
          const r = await run(0, 2, { routine, bron, weg, artikelcache });
          assert.match(r.publicaties[0], /4900 woningen/, geval);
          assert.deepEqual(r.aanroepen, [2, 0], geval);
          const items = JSON.parse(r.uur).items;
          if (routine) assert.deepEqual(items, [], geval); // statische routinekaart blijft in gebruik
          else assert.equal(items.filter((i: any) => i.geverifieerd && i.ai.includes("4900 woningen")).length, 1, geval);
          assert.ok(!r.uur.includes(zin(7)) && !r.uur.includes('"bronBewijs"'), geval);
        }
      }
    }
  }
});

await t("een oudere gewone kaart krijgt zijn ontbrekende bronlinks uit de vorige publicatie", async () => {
  const r = await run(0, 2, { bron: "artikel", weg: [0, 1, 2], oudeState: true, artikelcache: "leeg" });
  assert.deepEqual(r.aanroepen, [2, 0]);
  assert.equal(JSON.parse(r.uur).items[0].geverifieerd, true);
  assert.match(r.uur, /4900 woningen/);
});

await t("een verdwenen artikelbron blijft controleerbaar na verwijdering uit de artikelcache", async () => {
  for (const routine of [false, true]) {
    const r = await run(0, 2, { routine, bron: "artikel", weg: [1], artikelcache: "leeg", wijzig: "artikel" });
    assert.deepEqual(r.aanroepen, [2, 2]);
    assert.match(r.uur, /5100 woningen/);
  }
});

await t("een beperking trekt het oordeel in, ook voor een verdwenen artikelbron waarvan de cache weg is", async () => {
  for (const routine of [false, true]) {
    for (const wijzig of ["beperking", 403] as const) {
      const r = await run(0, 2, { routine, bron: "artikel", weg: [1], artikelcache: "leeg", wijzig });
      assert.ok(!r.uur.includes("4900 woningen"));
      assert.equal(JSON.parse(r.uur).items[0].alleenLink, true);
      assert.ok(r.tekst("Gemeente") && !r.tekst("Gemeente").includes("4900 woningen"));
    }
  }
});

await t("correctie in gebruikte tweede alinea buiten de oude vingerafdruk bereikt de nieuwe samenvatting", async () => {
  const eerste = zinnen(0, 7).join(" ");
  const tweede = ["In totaal komen er 4900 woningen bij.", ...zinnen(7, 40)].join(" ");
  assert.deepEqual(artKern("https://a.nl/x", [eerste, tweede]), [eerste]);
  for (const routine of [false, true]) {
    const r = await run(0, 2, { routine, bron: "artikel", buitenKern: true, wijzig: "artikel", uitleg: true });
    assert.match(r.prompts[0].join(" "), /4900 woningen/);
    assert.deepEqual(r.aanroepen, [2, 2]);
    assert.match(r.prompts[1].join(" "), /5100 woningen/);
    assert.match(r.uur, /5100 woningen/);
    assert.match(r.meer[0], /4900 woningen/);
    assert.match(r.meer[1], /5100 woningen/);
    assert.doesNotMatch(r.meer[1], /4900 woningen/);
  }
});

await t("een correctie die pas bij Lees verder wordt opgehaald wist de oude uitleg", async () => {
  const r = await run(0, 2, { bron: "artikel", buitenKern: true, wijzig: "artikel", artikelcache: "leeg", laat: true, uitleg: true });
  assert.deepEqual(r.aanroepen, [2, 0]);
  assert.match(r.meer[0], /4900 woningen/);
  assert.deepEqual(JSON.parse(r.meer[1]).items, {});
  assert.equal(JSON.parse(r.uur).items[0].alleenLink, true);
});

await t("Jina 410 trekt het artikel in, Jina 401 vraagt bij de uitgever om bevestiging", async () => {
  for (const [status, direct, ingetrokken] of [[410, 500, true], [401, 404, true], [401, 500, false]] as const) {
    const r = await run(0, 2, { bron: "artikel", jina: { status, direct }, uitleg: true, budgetOp: true });
    assert.match(r.prompts[0].join(" "), /4900 woningen/);
    assert.equal(r.jinaJobs.length, 2);
    assert.equal(r.gevraagd.filter((u) => u === r.art).length, status === 401 ? 1 : 0);
    assert.match(r.meer[0], /4900 woningen/);
    assert.equal(JSON.parse(r.uur).items[0].alleenLink === true, ingetrokken);
    assert.equal(r.meer[1].includes("4900 woningen"), !ingetrokken);
  }
});

await t("vastgelegde invoer negeert leestekens en spaties, en bewaart getallen, decimalen en ontkenningen", () => {
  const titel = "Er komen 4.900 woningen en de prijs stijgt niet met 2,5 procent.";
  const gevallen = [
    [titel.replace(" en ", "  en ").replace(/\.$/, "!"), false],
    [titel.replace("4.900", "5.100"), true],
    [titel.replace("2,5", "2,6"), true],
    [titel.replace(" niet", ""), true],
  ] as const;
  for (const [t, gewijzigd] of gevallen) {
    const bron = { href: "https://www.voorbeeld.nl/brug", t, site: "Voorbeeld", cat: "nl", s: "", d: 0 };
    const bewijs: BronBewijs = { cat: "nl", d: 0, bronnen: [bron], artikel: [],
      delen: [{ id: "bron", soort: "titel", grens: titel.length, hash: bronTekstKern(titel) }] };
    vergelijkFeedBewijs(bewijs, new Map([["bron", bron]]));
    assert.equal(!!bewijs.ingetrokken, gewijzigd, t);
  }
});

await t("een wijziging na de gebruikte artikeltekst laat de verificatie staan", async () => {
  const r = await run(0, 2, { bron: "artikel", buitenKern: true, wijzig: "staart" });
  assert.match(r.prompts[0].join(" "), /4900 woningen/);
  assert.ok(!r.prompts[0].join(" ").includes(zin(39)));
  assert.deepEqual(r.aanroepen, [2, 0]);
  assert.match(r.uur, /4900 woningen/);
});

await t("een bestaande samenvatting behoudt haar oude vingerafdruk bij de overgang", async () => {
  const r = await run(0, 2, { bron: "artikel", buitenKern: true, wijzig: "staart", oudBewijs: true });
  assert.deepEqual(r.aanroepen, [2, 0]);
  assert.match(r.uur, /4900 woningen/);
});

await t("intrekking van content:encoded, HTTP 404 en HTTP 410 vervangen de oude kaart bij opgemaakt budget", async () => {
  for (const routine of [false, true]) {
    for (const wijzig of ["feed", 404, 410] as const) {
      const r = await run(0, 2, { routine, bron: wijzig === "feed" ? "feed" : "artikel", wijzig, budgetOp: true, uitleg: true });
      const geval = JSON.stringify({ routine, wijzig });
      assert.match(r.prompts[0].join(" "), /4900 woningen/, geval);
      assert.deepEqual(r.aanroepen, [2, 0], geval);
      assert.equal(JSON.parse(r.uur).items[0].alleenLink, true, geval);
      assert.doesNotMatch(r.uur, /4900 woningen/, geval);
      assert.match(r.meer[0], /4900 woningen/, geval);
      assert.deepEqual(JSON.parse(r.meer[1]).items, {}, geval);
    }
  }
});

await t("tijdelijke artikelfouten zonder blokkade behouden het bestaande oordeel", async () => {
  for (const wijzig of [0, 429, 500] as const) {
    const r = await run(0, 2, { bron: "artikel", wijzig });
    assert.deepEqual(r.aanroepen, [2, 0]);
    assert.equal(JSON.parse(r.uur).items[0].geverifieerd, true);
    assert.match(r.uur, /4900 woningen/);
  }
});

await t("een mislukte Fetcher-batch leidt niet tot een tweede directe ophaalpoging", async () => {
  const r = await run(0, 1, { bron: "feed", weg: [1] }, true);
  assert.match(r.uur, /4900 woningen/);
  assert.equal(r.gevraagd.filter((u) => u === r.art).length, 1);
});

console.log(`\n${n} artikeltekst-tests geslaagd`);
