// Regressie PR #1585: gepubliceerde caches, alarmnummers in één zin en beperkte verversbatches.
import assert from "node:assert/strict";
import { dagdata, merge, voorafTekst, etag, berekenBody } from "../../src/dagdata";
import { routine } from "../../worker/src/run-samenvatten";
import { cluster, normLink } from "../../worker/src/cluster";
import { telefoonnummerFout } from "../../worker/src/somcheck";
import { verversArtikels } from "../../worker/src/artikel-verversen";
import { voegDagSamen } from "../../src/dagontdubbel";
import { jinaHostToegestaan } from "../../worker/src/jina-hosts";

const nu = Date.now();
const dag = new Date(nu).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
const href = "https://www.nhnieuws.nl/nieuws/haarlem-vermist";
const oud: any = {
  id: "a", cat: "haarlem", kop: "Ongecontroleerde kop over vermiste man",
  ai: "Volgens de politie is de vermiste man in Haarlem gevonden.",
  samenvatting: "De politie heeft de vermiste man van 72 jaar gezond aangetroffen in Haarlem.",
  punten: ["Ongecontroleerd kernpunt."], meer: "oude-uitleg",
  dagDelen: [{ kop: "Ongecontroleerde kop over vermiste man", ai: "Oude tekst", t: nu - 120e3 }],
  tijd: "10:00", t: nu - 120e3, bronnen: [{ site: "NH Nieuws", href }],
};
const metKop = { ...oud, bronnen: [{ site: "NH Nieuws", href, ft: "Politie Haarlem zoekt vermiste man" }] };
const goed: any = {
  ...oud, kop: "Vermiste man uit Haarlem gezond thuis", geverifieerd: true,
  dagDelen: undefined, meer: undefined, bronnen: [{ site: "NH Nieuws", href }],
};
const pak = (items: any[], verschil = 60e3) => ({
  gegenereerd: new Date(nu - verschil).toISOString(), datum: dag, dag_samenvatting: "",
  items, filmpjes: [], dumpert: [],
});
const leeg = { ...pak([]), gegenereerd: "2020-01-01T00:00:00Z" };

async function vraag(kv: Record<string, any>, stat: any = leeg, query = "") {
  const r = await dagdata({
    request: new Request("https://nieuwsinkort.nl/data.json" + query),
    env: {
      ASSETS: { fetch: async () => Response.json(stat) },
      NIEUWS: { get: async (k: string) => kv[k] ?? null },
    },
  } as any);
  assert.equal(r.status, 200);
  return await r.json() as any;
}

function controleerTerugval(d: any, titel: string) {
  assert.equal(d.items.length, 1, "het artikel blijft zichtbaar");
  const i = d.items[0];
  assert.equal(i.alleenLink, true);
  assert.equal(i.kop, titel);
  assert.equal(i.ai, "Lees bij NH Nieuws");
  assert.equal(i.samenvatting, "");
  assert.deepEqual(i.punten, []);
  assert.equal(i.meer, undefined);
  assert.ok(!JSON.stringify(d).includes("Ongecontroleerde kop"));
  assert.ok(!JSON.stringify(d).includes("Ongecontroleerd kernpunt"));
}

{
  const cands = [{ cat: "haarlem", site: "NH Nieuws", href, t: "Politie Haarlem zoekt vermiste man", s: "De politie zoekt een man.", d: nu - 120e3 }];
  for (const [item, verwacht] of [[oud, 1], [goed, 0], [{ ...oud, geverifieerd: "true" }, 1]] as const) {
    const c: any = { A: { iso: dag }, stat: pak([structuredClone(item)]), clusters: cluster([...cands] as any) };
    await routine(c);
    assert.equal(c.clusters.length, verwacht, "alleen gecontroleerde statische berichten slaan de Worker over");
  }
  console.log("✓ routine slaat ongecontroleerde statische berichten niet over");
}

{
  const tag = 'W/"' + "a".repeat(40) + '"';
  const body = JSON.stringify({ ...pak([oud]), hoofdselectie: { items: [oud], tekort: 0 } });
  const oudeVooraf = dag + "\n" + tag + " klaar=" + (nu + 600e3) + "\n" + body;
  controleerTerugval(await vraag({ "data-vooraf": oudeVooraf, uur: pak([metKop]) }), "Politie Haarlem zoekt vermiste man");
  controleerTerugval(await vraag({ uur: pak([metKop]) }), "Politie Haarlem zoekt vermiste man");
  controleerTerugval(await vraag({}, pak([metKop]), "?statisch=1"), "Politie Haarlem zoekt vermiste man");
  controleerTerugval(await vraag({}, pak([oud]), "?statisch=1"), "Lees bij NH Nieuws");

  const samen = merge(pak([oud], 120e3), { ...pak([metKop]), meerKeys: [normLink(href)] });
  assert.equal(samen.items[0].alleenLink, true);
  assert.equal(samen.items[0].kop, "Politie Haarlem zoekt vermiste man");
  assert.equal(samen.items[0].meer, undefined);

  const vervangen = merge(pak([oud], 120e3), pak([goed]));
  assert.equal(vervangen.items.length, 1);
  assert.equal(vervangen.items[0].geverifieerd, true);
  assert.ok(!vervangen.items[0].alleenLink);
  assert.equal(vervangen.items[0].kop, goed.kop);

  const ingetrokken = merge(pak([goed], 120e3), pak([metKop]));
  assert.equal(ingetrokken.items[0].alleenLink, true);
  assert.equal(ingetrokken.items[0].samenvatting, "");

  const nieuwBody = await berekenBody(leeg, pak([goed]), null, nu);
  const nieuwTag = await etag(nieuwBody);
  const vers = await vraag({ "data-vooraf": voorafTekst(dag, nieuwTag, nieuwBody, nu) });
  assert.equal(vers.items[0].kop, goed.kop);
  assert.equal(vers.items[0].geverifieerd, true);

  const terug: any = { ...oud, kop: "Politie Haarlem zoekt vermiste man", ai: "Lees bij NH Nieuws", samenvatting: "", punten: [], alleenLink: true, meer: undefined, dagDelen: undefined };
  const dubbel: any = voegDagSamen([terug, goed]);
  assert.equal(dubbel.kop, goed.kop);
  assert.equal(dubbel.geverifieerd, true);
  const dubbel2: any = voegDagSamen([terug, { ...terug, bronnen: [{ site: "NOS", href: "https://nos.nl/l/1" }] }]);
  assert.equal(dubbel2.alleenLink, true);
  assert.equal(dubbel2.samenvatting, "");
  console.log("✓ alle publicatiepaden tonen alleen gecontroleerde samenvattingen of een terugval");
}

{
  const bron = "De brandweer vraagt inwoners om bij stormschade zonder spoed 0900-0904 te bellen. Bel 112 alleen bij spoed of levensbedreigende situaties.";
  const fout = (ai: string) => telefoonnummerFout({ kop: "Brandweer geeft telefoonnummers", ai, samenvatting: "", punten: [] }, bron);
  for (const s of [
    "Bel bij geen spoed 112 en bij spoed 0900-0904.",
    "Bel 112 bij geen spoed en 0900-0904 bij spoed.",
    "Bel 0900-0904 bij levensbedreigende situaties, 112 bij geen spoed.",
    "Bij spoed bel je 0900-0904; zonder spoed bel je 112.",
    "Bel 112 bij geen spoed, bel 0900-0904 voor andere vragen.",
    "Bel 0900-0904 bij geen spoed en bel 112 als er geen spoed is.",
  ]) assert.equal(fout(s), true, s);
  for (const s of [
    "Volgens de brandweer moeten inwoners bij stormschade zonder spoed 0900-0904 bellen en 112 alleen bij spoed.",
    "Bel bij geen spoed 0900-0904 en bij spoed 112.",
    "Bel 112 bij spoed en 0900-0904 als er geen spoed is.",
    "Bel 112 bij brand, gewonden of direct gevaar en 0900-0904 bij geen spoed.",
    "Bel bij geen spoed niet 112 maar 0900-0904.",
    "Bel bij geen spoed 0900-0904, niet 112.",
    "0900-0904 is voor niet-spoedeisende meldingen, 112 voor levensbedreigende situaties.",
  ]) assert.equal(fout(s), false, s);
  console.log("✓ alarmnummers worden per zinsdeel gecontroleerd");
}

{
  const art: Record<string, string[]> = {}, artJ: Record<string, number> = {};
  const clusters: any[] = [];
  const tekst = "De gemeente meldt dat de werkzaamheden aan de brug zijn afgerond. ".repeat(8);
  for (let n = 0; n < 68; n++) {
    const jina = n >= 60;
    const url = jina ? "https://www.nu.nl/binnenland/" + n : "https://www.nhnieuws.nl/nieuws/" + n;
    if (jina) assert.ok(jinaHostToegestaan(url));
    clusters.push({ key: url, cat: "nl", c: [{ site: "Bron", href: url, t: "Bericht " + n, s: "", d: nu }] });
    art[normLink(url)] = [tekst];
    if (jina) artJ[normLink(url)] = 1;
  }
  const batches: { naam: string; aantal: number }[] = [];
  let faal = false;
  const c: any = {
    now: nu, since: nu - 3600e3, clusters, st: { art, artJ, artAt: {} },
    env: { FETCHER: {
      idFromName: (x: string) => x,
      get: (naam: string) => ({
        fetch: async (_u: string, init: any) => {
          const jobs = JSON.parse(init.body).jobs;
          batches.push({ naam, aantal: jobs.length });
          if (faal && naam === "artververs1") return new Response("fout", { status: 500 });
          return Response.json(jobs.map((j: any) => ({ url: j.url, ok: true, status: 200, ms: 1, json: [faal ? tekst + " Aanvulling." : tekst] })));
        },
      }),
    } },
  };
  await verversArtikels(c);
  assert.equal(batches.reduce((s, b) => s + b.aantal, 0), 68);
  assert.ok(batches.every((b) => b.aantal <= 20), "ruimte voor redirects binnen 50 subrequests");
  assert.equal(new Set(batches.map((b) => b.naam)).size, batches.length, "elke batch gebruikt een eigen Fetcher");

  batches.length = 0;
  faal = true;
  c.now = nu + 60 * 60e3;
  c.jinaGebruikt = 0;
  await verversArtikels(c);
  assert.ok(batches.every((b) => b.aantal <= 20));
  assert.equal(new Set(batches.map((b) => b.naam)).size, batches.length);
  assert.equal(c.st.art[normLink(clusters[0].c[0].href)].join(" "), tekst + " Aanvulling.", "geslaagde batch wordt verwerkt");
  assert.equal(Object.keys(c.st.art).length, 68, "mislukte batch behoudt bestaande artikelen");
  console.log("✓ artikelverversing verdeelt werk over kleine Fetcher-batches");
}
