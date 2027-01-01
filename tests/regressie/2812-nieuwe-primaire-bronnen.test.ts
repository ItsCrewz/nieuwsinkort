import { officieleUrl } from "../../src/aparte-kaart";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFeed } from "../../worker/src/parse";
import { runJob } from "../../worker/src/ophalen";
import { summarize, type Usage } from "../../worker/src/ai";
import { cluster } from "../../worker/src/cluster";
import { normLink } from "../../worker/src/cluster";
import { kandidaten } from "../../worker/src/run-samenvatten";
import { binnenDagmaximum, haalPrimaireArtikelen } from "../../worker/src/primair-run";
import { heeftNieuwswaarde, pasRegelsToe, type TekstSom, primaireArtikelTekst, verdachtenNamen } from "../../worker/src/primair-regels";
import { CC_BY, PRIMAIR_UA, PRIMAIRE_BRONNEN } from "../../src/primaire-bronnen";
import { metHoofdselectie } from "../../src/dagdata";
import { ontdubbelDag } from "../../src/dagontdubbel";
import { berichtHtml } from "../../src/berichthtml";
import { homeNoscript } from "../../src/homehtml";
import { bronLabel } from "../../src/nieuws-hulp";
import { buildSources, readOff } from "../../src/sources";
import { magPubliceren, schoonPubItem } from "../../src/publicatie";

let n = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("✓", name); };
const feeds: any[] = JSON.parse(readFileSync("scripts/pipeline/feeds.json", "utf8"));
const catalogus: any = JSON.parse(readFileSync("public/bronnen.json", "utf8"));
const usage = (): Usage => ({ neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0 });

await t("precies acht nieuwe primaire bronnen, oude feeds en alle politiefeeds opgeruimd", () => {
  // De vier bronnen met eigen kaarten (#1615) staan in tests/tekstbronnen-1615.test.ts.
  const acht = PRIMAIRE_BRONNEN.filter((p) => !officieleUrl("https://" + p.domein));
  const namen = acht.map((p) => p.naam);
  const nieuw = feeds.filter((f) => f.primair && namen.includes(f.naam));
  // De tien open bronnen van #1586 blijven ook aanwezig.
  assert.equal(feeds.filter((f) => f.primair && !PRIMAIRE_BRONNEN.some((p) => p.naam === f.naam)).length, 10);
  assert.deepEqual(nieuw.map((f) => f.naam).sort(), [...namen].sort());
  assert.equal(nieuw.length, 8);
  for (const f of nieuw) {
    assert.equal(f.werkt, true);
    assert.equal(f.alleenTekst, true);
    assert.ok(f.dagMax > 0 && f.dagMax <= 5);
    assert.ok(f.licentie);
  }
  for (const oud of ["https://www.rijksoverheid.nl/actueel/nieuws/rss", "https://feeds.rijksoverheid.nl/nieuws.rss", "https://cdn.knmi.nl/knmi/xml/rss/rss_KNMIberichten.xml", "https://www.knmi.nl/nederland-nu/weer/waarschuwingen/rss.xml"]) {
    assert.ok(!feeds.some((f) => f.url === oud), oud);
  }
  assert.ok(feeds.some((f) => f.naam === "Rijksoverheid (YouTube)"));
  for (const pad of ["scripts/pipeline/feeds.json", "scripts/pipeline/feeds_detail.json", "public/bronnen.json"]) {
    const tekst = readFileSync(pad, "utf8");
    assert.doesNotMatch(tekst, /politie\.nl|toestemming van de politie|robotsUitzondering/i, pad);
  }
  assert.ok(!catalogus.groepen.some((g: any) => g.bronnen.some((b: any) => b.id === "politie" || b.naam === "Politie")));
});

await t("parser neemt geen foto's over van primaire bronnen", () => {
  const xml = '<rss><channel><item><title>Nieuw plan voor de stad</title><link>https://haarlem.nl/nieuws/plan</link><description>Tekst</description><enclosure url="https://haarlem.nl/a.jpg" type="image/jpeg"/></item></channel></rss>';
  assert.equal(parseFeed(xml, "https://haarlem.nl/feed/rss/nieuws")[0].img, undefined);
  const ander = xml.split("haarlem.nl").join("www.nu.nl");
  assert.equal(parseFeed(ander, "https://www.nu.nl/rss")[0].img, "https://www.nu.nl/a.jpg");
});

await t("primaire bronnen ophalen met herkenbare User-Agent", async () => {
  const orig = globalThis.fetch;
  const calls: { url: string; ua: string }[] = [];
  try {
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = String(input);
      calls.push({ url, ua: new Headers(init?.headers).get("User-Agent") || "" });
      return new Response("nee", { status: 403 });
    }) as typeof fetch;
    await runJob({ url: "https://www.cbs.nl/nl-nl/rss-feeds/alle-nieuwsberichten", kind: "feed" }, 0);
    assert.ok(calls.length > 0);
    assert.equal(calls[0].ua, PRIMAIR_UA);
  } finally { globalThis.fetch = orig; }
});

await t("oude politieberichten en bewaarde bronvoorkeuren worden zonder fouten genegeerd", async () => {
  const now = Date.now();
  const oud = { id: "oud", cat: "haarlem", kop: "Oud bericht uit Haarlem", ai: "De bewoners van het centrum kregen gisteren informatie over afgesloten straten.", samenvatting: "Gisteren waren enkele straten in het centrum afgesloten.", punten: [], tijd: "10:00", t: now, bronnen: [{ site: "Politie", href: "https://www.politie.nl/nieuws/oud" }] };
  const nu = { site: "NU.nl", href: "https://www.nu.nl/binnenland/1" };
  const gewoon = { ...oud, id: "gewoon", bronnen: [nu] };
  const gemengd = { ...gewoon, id: "gemengd", bronnen: [nu, oud.bronnen[0]] };
  const politiek = { ...gewoon, id: "politiek", cat: "politiek", bronnen: [{ site: "Politiek Nederland", href: "https://example.org/politiek" }] };
  assert.equal(magPubliceren(oud), false);
  assert.equal(magPubliceren({ ...oud, alleenLink: true, ai: "Lees bij Politie" }), false);
  assert.equal(magPubliceren(gewoon), true);
  assert.equal(magPubliceren(politiek), true);
  assert.deepEqual(schoonPubItem(gemengd).bronnen, [nu]);

  const catalogusOud: any = { groepen: [
    { id: "haarlem", bronnen: [{ id: "politie", naam: "Politie", hosts: ["politie.nl"] }] },
    { id: "nl", bronnen: [{ id: "nu", naam: "NU.nl", hosts: ["nu.nl"] }] },
  ] };
  const data: any = { items: [oud, gewoon, gemengd] };
  const { groups } = buildSources(catalogusOud, data);
  const keys = groups.flatMap((g) => g.sources.map((b) => b.key));
  assert.ok(keys.includes("nl|nu"));
  assert.ok(!keys.some((k) => k.includes("politie")));
  assert.equal((metHoofdselectie({ items: [oud, gewoon] }, now) as any).items.some((i: any) => i.id === "oud"), false);

  const desc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    let opgeslagen = JSON.stringify(["haarlem|politie", "haarlem|politierssheemstede", "haarlem|Politie Haarlem (X)", "nl|nu"]);
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => opgeslagen } });
    const off = readOff();
    assert.deepEqual([...off], ["nl|nu"]);
    opgeslagen = JSON.stringify(["haarlem|politie"]);
    assert.equal(readOff().size, 0);
    opgeslagen = "{ongeldig";
    assert.equal(readOff().size, 0);
  } finally {
    if (desc) Object.defineProperty(globalThis, "localStorage", desc);
    else delete (globalThis as any).localStorage;
  }

  const u = "https://rss.politie.nl/rss/ab/gemeenten/noord-holland/haarlem.xml";
  const c: any = {
    st: { sums: {}, links: {}, hashes: {}, art: {}, diep: {}, somAfgekeurd: {} },
    srcFeeds: [
      { key: "haarlem|politie", g: "haarlem", s: { id: "politie", naam: "Politie", info: "", feeds: [{ url: u }] }, urls: [u] },
      { key: "nl|nu", g: "nl", s: { id: "nu", naam: "NU.nl", info: "", feeds: [{ url: "https://www.nu.nl/rss" }] }, urls: ["https://www.nu.nl/rss"] },
    ],
    R: new Map([
      [u, { url: u, ok: true, status: 200, entries: [{ t: "Politie sluit straat in Haarlem af", l: oud.bronnen[0].href, s: "Oud bericht.", d: now }] }],
      ["https://www.nu.nl/rss", { url: "https://www.nu.nl/rss", ok: true, status: 200, entries: [{ t: "Politie houdt man aan na overval in Zwolle", l: nu.href, s: "De politie deed onderzoek.", d: now }] }],
    ]),
    now, since: 0, tel: {}, env: {},
  };
  await kandidaten(c);
  assert.deepEqual(c.cands.map((x: any) => x.href), [nu.href]);
});

await t("alleen nieuwswaardige berichten en geen aparte auteursrechten", () => {
  assert.equal(heeftNieuwswaarde("Vacature: inspecteur bij de NVWA"), false);
  assert.equal(heeftNieuwswaarde("Koning en staatssecretaris brengen werkbezoek"), false);
  assert.equal(heeftNieuwswaarde("Vergunningaanvragen Defensie online te raadplegen"), false);
  assert.equal(heeftNieuwswaarde("Economie groeit met 0,7 procent"), true);
  assert.equal(heeftNieuwswaarde("Veiligheidswaarschuwing Calvé pindakaas"), true);
  assert.equal(heeftNieuwswaarde("Economie groeit", "Deze tekst is auteursrechtelijk beschermd."), false);
});

const nvwaHtml = '<main><div class="rich-text larger-text"><p>Unilever waarschuwt voor de Calvé pindakaas 650 gram. In het product is een afwijking vastgesteld. Eet de pindakaas niet.</p></div><div class="rich-text"><h2>Om welk product gaat het?</h2><ul><li>Product: Calvé pindakaas 650 gram</li><li>Batchnummer: L610700A69</li></ul><figure><img src="x.jpg"></figure><h2>Blijf op de hoogte van veiligheidswaarschuwingen</h2><p>Meld u aan.</p></div></main>';

await t("NVWA en IGJ behouden product, batch, risico en advies, ook als de AI ze weglaat", async () => {
  const url = "https://www.nvwa.nl/actueel/nieuws/2026/12/28/calve";
  const artikel = primaireArtikelTekst(nvwaHtml, url);
  assert.ok(artikel.includes("Batchnummer: L610700A69"));
  assert.ok(!artikel.some((x) => x.includes("Meld u aan")));
  const prompts: string[] = [];
  const ai = { run: async (_m: string, o: any) => {
    prompts.push(o.messages[1].content);
    return { response: JSON.stringify({ items: [{ id: 1, kop: "Waarschuwing voor pindakaas van Calvé", ai: "De NVWA waarschuwt voor een pindakaas van Calvé met een afwijking.", samenvatting: "Unilever waarschuwt consumenten voor Calvé pindakaas. Er is een afwijking in het product vastgesteld.", punten: [] }] }) };
  } };
  const res = await summarize(ai as any, "hoofdmodel", [{ id: 1, cat: "nl", bronnen: ["NVWA"], titels: ["Veiligheidswaarschuwing Calvé pindakaas"], tekst: artikel.join("\n"), url, artikel }], usage());
  const s = res.get(1);
  assert.ok(s);
  const details = (s!.aanvulling || []).join("\n");
  for (const x of ["Product: Calvé pindakaas 650 gram", "Batchnummer: L610700A69", "Eet de pindakaas niet.", "afwijking"]) assert.ok(details.includes(x), x);
  assert.match(prompts[0], /Laat bij waarschuwingen nooit het product, de batch/);

  const igj = ["De IGJ waarschuwt voor een infuuspomp van merk MedX.", "Serienummer: MX-204", "De pomp kan onverwacht stoppen.", "Stop met het gebruik en neem contact op met het ziekenhuis."];
  const som: TekstSom = { kop: "IGJ waarschuwt voor infuuspomp", ai: "De IGJ waarschuwt voor een infuuspomp.", samenvatting: "De IGJ waarschuwt voor een infuuspomp van MedX.", punten: [] };
  const g = pasRegelsToe(som, "https://www.igj.nl/actueel/a", igj.join("\n"), igj, "Waarschuwing infuuspomp");
  assert.deepEqual(g?.aanvulling, igj);
  assert.equal(pasRegelsToe(som, "https://www.igj.nl/actueel/a", "", [], "Waarschuwing infuuspomp"), null);
});

await t("OM: verdachte is geen dader en namen van verdachten verdwijnen", async () => {
  for (const [url, site] of [["https://www.om.nl/actueel/nieuws/a", "Openbaar Ministerie"]]) {
    const bron = "Het Openbaar Ministerie en de politie hebben Jan Jansen (34) uit Haarlem aangehouden. Jan Jansen wordt verdacht van diefstal uit een winkel in Haarlem.";
    let prompt = "";
    const ai = { run: async (_m: string, o: any) => {
      prompt = o.messages[1].content;
      return { response: JSON.stringify({ items: [{ id: 1, kop: "Dader Jan Jansen aangehouden in Haarlem", ai: "De politie heeft Jan Jansen in Haarlem aangehouden voor diefstal uit een winkel.", samenvatting: "Jansen wordt verdacht van diefstal uit een winkel in Haarlem. De politie nam hem mee naar het bureau.", punten: [] }] }) };
    } };
    const res = await summarize(ai as any, "hoofdmodel", [{ id: 1, cat: "nl", bronnen: [site], titels: ["Man aangehouden in Haarlem"], tekst: bron, url, artikel: [bron], origineel: bron }], usage());
    const s = res.get(1);
    assert.ok(s, site);
    const alles = JSON.stringify(s);
    assert.ok(!/Jan|Jansen/.test(alles), alles);
    assert.ok(!/dader/i.test(alles), alles);
    assert.match(prompt, /Noem nooit namen of initialen van verdachten/);
    const schuld = pasRegelsToe({ kop: "Diefstal in winkel Haarlem", ai: "De man heeft de diefstal gepleegd in een winkel in Haarlem.", samenvatting: "De politie onderzoekt de diefstal.", punten: [] }, url, bron, [bron]);
    assert.equal(schuld, null);
  }
  const om = "Medio maart heeft de moeder van Natalee Holloway aangifte van moord gedaan tegen Joran van der Sloot.";
  assert.deepEqual(verdachtenNamen(om), ["Joran van der Sloot"]);
  assert.deepEqual(verdachtenNamen("De politie zoekt de vermiste Marie de Boer uit Haarlem."), []);
});

await t("toeschrijving aan de instelling en AI kan berichten zonder nieuwswaarde afwijzen", async () => {
  const url = "https://www.cbs.nl/nl-nl/nieuws/2026/53/economie";
  const artikel = ["De economie groeide in het derde kwartaal met 0,7 procent ten opzichte van het vorige kwartaal."];
  const s = pasRegelsToe({ kop: "Economie groeit in derde kwartaal", ai: "De economie groeide in het derde kwartaal met 0,7 procent.", samenvatting: "Huishoudens gaven meer geld uit. Ook de export nam toe.", punten: [] }, url, artikel[0], artikel);
  assert.match(s!.ai, /^Het CBS meldt: /);
  assert.match(s!.samenvatting, /^Het CBS meldt: /);
  const ai = { run: async () => ({ response: JSON.stringify({ items: [{ id: 1, nieuwswaarde: false }] }) }) };
  const res = await summarize(ai as any, "hoofdmodel", [{ id: 1, cat: "nl", bronnen: ["CBS"], titels: ["Nieuwe werkwijze"], tekst: artikel[0], url, artikel }], usage());
  assert.equal(res.get(1)?.geenNieuws, true);
});

await t("dagmaximum per bron blijft gelden en artikelen worden één keer opgehaald", async () => {
  const now = Date.now();
  const cands = Array.from({ length: 6 }, (_, i) => ({ cat: "nl", site: "CBS", href: "https://www.cbs.nl/nl-nl/nieuws/" + i, t: "Economisch nieuws nummer " + i, s: "", d: now - i * 1000 }));
  const clusters = cluster(cands.map((x) => ({ ...x })));
  assert.equal(clusters.length, 6);
  let verzoeken = 0;
  const env = { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: any) => {
    const jobs = JSON.parse(init.body).jobs;
    verzoeken += jobs.length;
    return new Response(JSON.stringify(jobs.map((j: any) => ({ url: j.url, ok: true, status: 200, ms: 1, json: ["De economie groeide in het derde kwartaal met 0,7 procent ten opzichte van het vorige kwartaal."] }))));
  } }) } };
  const c: any = { st: { art: {} }, env, since: 0, now, clusters, todo: [...clusters] };
  await haalPrimaireArtikelen(c);
  assert.equal(c.todo.length, 3);
  const eerste = verzoeken;
  assert.ok(eerste >= 3 && eerste <= 5);
  c.st.primairDag = { cbs: c.todo.map((k: any) => normLink(k.c[0].href)) };
  const rest = clusters.filter((k) => !c.st.primairDag.cbs.includes(normLink(k.c[0].href)));
  assert.equal(binnenDagmaximum(c, rest).length, 0);
  c.todo = clusters.filter((k) => c.st.art[normLink(k.c[0].href)]);
  await haalPrimaireArtikelen(c);
  assert.equal(verzoeken, eerste);
});

await t("CBS-licentie en bronvermelding staan overal; geen foto's en geen samenvoeging", () => {
  const now = Date.now();
  const cbs = { id: "abcd1234", cat: "nl", geverifieerd: true, kop: "Economie groeit in derde kwartaal", ai: "Volgens het CBS groeide de economie met 0,7 procent.", samenvatting: "Volgens het CBS groeide de economie. Huishoudens gaven meer uit.", punten: [], tijd: "10:00", t: now, bronnen: [{ site: "CBS", href: "https://www.cbs.nl/nl-nl/nieuws/economie" }], beelden: ["https://images.nu.nl/a.jpg"] };
  const ander = { ...cbs, id: "abcd1235", bronnen: [{ site: "NU.nl", href: "https://www.nu.nl/economie/1" }], beelden: [] };
  const data: any = metHoofdselectie({ items: [cbs, ander] }, now);
  const uit = data.items.find((i: any) => i.id === cbs.id);
  assert.equal(data.items.length, 2);
  assert.equal(uit.beelden, undefined);
  assert.equal(uit.bronnen[0].licentie, "CC BY 4.0");
  assert.equal(uit.bronnen[0].licentieUrl, CC_BY);
  assert.match(uit.bronnen[0].vermelding, /bewerkt door Nieuws in Kort/);
  assert.equal(ontdubbelDag([cbs, ander] as any).length, 2);
  const html = berichtHtml('<div id="root"></div>', uit, "2026-12-28");
  assert.ok(html.includes(CC_BY));
  assert.ok(html.includes("De tekst is bewerkt door Nieuws in Kort."));
  assert.ok(homeNoscript({ gegenereerd: new Date(now).toISOString(), items: [uit] }).includes("CC BY 4.0"));
  assert.equal(bronLabel(uit.bronnen), "CBS (CC BY 4.0, bewerkt)");
});

await t("review: actieve verdachtenzinnen en veiligheidsdetails onder Meer informatie", () => {
  const gevallen = [
    "Het OM verdenkt Jan Jansen van fraude.",
    "De politie heeft Jan Jansen aangehouden.",
    "De politie hield gisteren Jan Jansen aan.",
    "De verdachte, Jan Jansen, is aangehouden.",
    "Het OM vervolgt Jan Jansen voor fraude.",
    "Jan Jansen uit Haarlem wordt verdacht van diefstal.",
    "Het Openbaar Ministerie beschuldigt Jan Jansen van oplichting.",
    "De politie zoekt Jan Jansen, die wordt verdacht van een overval.",
    "Jan Jansen moet zich verantwoorden voor de rechtbank. Hij wordt verdacht van fraude.",
  ];
  for (const url of ["https://www.om.nl/actueel/nieuws/a"]) {
    for (const bron of gevallen) {
      assert.ok(verdachtenNamen(bron).includes("Jan Jansen"), bron);
      const som = { kop: "Onderzoek naar Jan Jansen", ai: "Het OM en de politie doen onderzoek naar Jan Jansen.", samenvatting: "Jan Jansen is onderwerp van onderzoek.", punten: [] };
      const uit = pasRegelsToe(som, url, bron, [bron]);
      assert.ok(!uit || !/Jan|Jansen/.test(JSON.stringify(uit)), bron);
    }
  }
  assert.deepEqual(verdachtenNamen("Het OM heeft Jan Jansen en Piet Pietersen aangehouden.").sort(), ["Jan Jansen", "Piet Pietersen"]);
  assert.deepEqual(verdachtenNamen("De politie heeft een man aangehouden voor de moord op Marie de Boer."), []);

  for (const url of ["https://www.nvwa.nl/actueel/nieuws/a", "https://www.igj.nl/actueel/nieuws/a"]) {
    const html = '<main><div class="rich-text"><p>Waarschuwing voor een product dat mogelijk onveilig is en door de fabrikant wordt teruggeroepen.</p><h2>Meer informatie</h2><p>Batchnummer: X-123</p><p>Risico op verstikking.</p><p>Gebruik het product niet meer.</p><h2>Zie ook</h2><p>Een ander bericht.</p></div></main>';
    const artikel = primaireArtikelTekst(html, url);
    const som: TekstSom = { kop: "Waarschuwing voor product", ai: "Er is een waarschuwing voor een product.", samenvatting: "De fabrikant roept het product terug.", punten: [] };
    const uit = pasRegelsToe(som, url, artikel.join("\n"), artikel, "Waarschuwing voor product");
    assert.ok(uit);
    for (const x of ["Batchnummer: X-123", "Risico op verstikking.", "Gebruik het product niet meer."]) assert.ok(uit!.aanvulling!.includes(x), x);
    assert.ok(!artikel.includes("Een ander bericht."));
  }
});

await t("review: opsommingen en apposities van verdachten bij OM", () => {
  const gevallen = [
    "De verdachten Jan Jansen en Piet Pietersen staan vandaag terecht voor fraude.",
    "Jan Jansen, verdacht van fraude, verschijnt vandaag voor de rechtbank.",
    "De politie heeft Jan Jansen, Piet Pietersen en Kees de Vries aangehouden.",
    "Jan Jansen en Piet Pietersen worden verdacht van diefstal.",
  ];
  for (const url of ["https://www.om.nl/actueel/nieuws/a"]) {
    for (const bron of gevallen) {
      const som = { kop: "Onderzoek naar Jan Jansen en Piet Pietersen", ai: "De politie en het OM doen onderzoek naar Jan Jansen en Piet Pietersen.", samenvatting: "Piet Pietersen en Jan Jansen zijn onderwerp van onderzoek.", punten: ["Piet Pietersen"] };
      const uit = pasRegelsToe(som, url, bron, [bron]);
      assert.ok(!uit || !/Jan|Jansen|Piet|Pietersen|Kees/.test(JSON.stringify(uit)), bron + " => " + JSON.stringify(uit));
      for (const naam of ["Jan Jansen", "Piet Pietersen", "Kees de Vries"]) {
        if (bron.includes(naam)) assert.ok(verdachtenNamen(bron).includes(naam), bron + " / " + naam);
      }
    }
  }
  assert.deepEqual(verdachtenNamen("De moeder van Natalee Holloway, Beth Holloway, heeft aangifte van moord gedaan tegen Joran van der Sloot."), ["Joran van der Sloot"]);
});

await t("review: OM behoudt slachtoffer en beperkt de werking van een veroordeling", () => {
  const url = "https://www.om.nl/actueel/nieuws/a";
  for (const zin of [
    "Jan Jansen is het slachtoffer en de politie heeft een man aangehouden.",
    "Jan Jansen is het slachtoffer en het OM heeft een man aangeklaagd.",
    "Jan Jansen deed aangifte en de politie heeft een man aangehouden.",
  ]) {
    assert.deepEqual(verdachtenNamen(zin), [], zin);
    const som: TekstSom = { kop: "Onderzoek van het Openbaar Ministerie", ai: zin, samenvatting: zin, punten: [] };
    const uit = pasRegelsToe(som, url, zin, [zin]);
    assert.ok(uit, zin);
    assert.ok(uit!.ai.includes("Jan Jansen"), JSON.stringify(uit));
  }
  assert.ok(verdachtenNamen("Jan Jansen is het slachtoffer. De politie heeft Jan Jansen later aangehouden voor geweld.").includes("Jan Jansen"));
  assert.ok(verdachtenNamen("Piet Pietersen is aangehouden en Jan Jansen is het slachtoffer.").includes("Piet Pietersen"));

  for (const [zin, toegestaan] of [
    ["De rechtbank veroordeelde de man voor diefstal en zijn broer heeft het slachtoffer neergestoken.", false],
    ["De man is veroordeeld voor diefstal, zijn buurman heeft het slachtoffer neergestoken.", false],
    ["De rechtbank veroordeelde de man voor diefstal; hij heeft de diefstal gepleegd.", true],
    ["De rechtbank veroordeelde de man omdat hij de diefstal heeft gepleegd.", true],
  ] as const) {
    const som: TekstSom = { kop: "Onderzoek van het Openbaar Ministerie", ai: zin, samenvatting: zin, punten: [] };
    assert.equal(pasRegelsToe(som, url, zin, [zin]) !== null, toegestaan, zin);
  }
});

console.log(n + " tests geslaagd");
