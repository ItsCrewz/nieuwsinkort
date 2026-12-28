// Regressie 28-12: het blok met bronpunten toont alleen aanvullende feiten en een kop die past bij de overgebleven bronnen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { MeerTekst } from "../../src/detail";
import { filterBronpunten } from "../../src/bronpunten";
import type { Item, Meer } from "../../src/types";
import { leesVerder } from "../../worker/src/run-uitleg";
import { normLink } from "../../worker/src/cluster";
import type { RunCtx } from "../../worker/src/run-ctx";

const fx = JSON.parse(readFileSync("tests/fixtures/bronnen-melden-2812.json", "utf8")) as { item: Item; meer: Meer };
const item: Item = { ...fx.item, meer: "cuba" };
const bron = (site: string) => item.bronnen.find((b) => b.site === site)!;
const kaart = (site: string, punten: string[]) => ({ site, href: bron(site).href, punten });
const dispatcher = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;

function toon(meer: Meer, it: Item = item): string {
  const vorige = dispatcher.current;
  let eerste = true;
  dispatcher.current = {
    useState: (v: any) => {
      if (eerste) { eerste = false; return [{ k: it.meer, meer, laden: false }, () => {}]; }
      return [typeof v === "function" ? v() : v, () => {}];
    },
    useEffect: () => {},
  };
  let boom: React.ReactNode;
  try {
    boom = MeerTekst({ item: it, bionic: false, zichtbaar: [it.kop, it.ai, ...(it.punten ?? []), it.samenvatting] });
  } finally {
    dispatcher.current = vorige;
  }
  return renderToStaticMarkup(createElement(React.Fragment, null, boom));
}
const sectie = (html: string) => html.match(/<section class="d-sec" aria-label="Wat [^"]*">[\s\S]*?<\/section>/)?.[0] ?? "";
const kaarten = (html: string) => (html.match(/class="pb"/g) || []).length;

{
  const html = toon({
    perBron: [
      kaart("NOS", ["Rand Paul vreest een nieuwe oorlog"]),
      kaart("Nieuwsuur", ["Sipri ziet geen noemenswaardige wapenopbouw"]),
      kaart("FD", []),
    ],
  });
  assert.match(sectie(html), /<h2 class="d-h">Wat de bronnen melden<\/h2>/);
  assert.match(sectie(html), /aria-label="Wat de bronnen melden"/);
  assert.equal(kaarten(html), 2);
  assert.doesNotMatch(html, /Wat elke bron meldt/);
  console.log("ok - twee bronnen: meervoudskop");
}
{
  const html = toon({
    perBron: [
      kaart("NOS", ["Sipri ziet geen noemenswaardige wapenopbouw"]),
      kaart("Nieuwsuur", ["Militaire doelen in de haven van Havana zijn geraakt."]),
    ],
  });
  assert.match(sectie(html), /<h2 class="d-h">Wat NOS meldt<\/h2>/);
  assert.match(sectie(html), /Sipri ziet geen noemenswaardige wapenopbouw/);
  assert.equal(kaarten(html), 1);
  console.log("ok - één bron met extra punt: enkelvoudskop");
}
{
  // De echte NOS-punten uit het Cuba-bericht staan al in de uitgebreide uitleg.
  const echt = toon(fx.meer);
  assert.match(echt, /Uitgebreid/);
  assert.equal(sectie(echt), "");
  for (const p of fx.meer.perBron![0].punten) assert.ok(!echt.includes("<li>" + p + "</li>"), p);

  const leeg = toon({ perBron: [
    kaart("NOS", ["", "   ", "…", "null", "Geen aanvullende informatie beschikbaar.", "Lees het hele artikel bij de uitgever."]),
    kaart("Nieuwsuur", ["Militaire doelen in de haven van Havana zijn geraakt!", "Er zijn ongeveer 32 bommen gebruikt op militaire doelen."]),
  ] });
  assert.equal(sectie(leeg), "");

  const gemengd = filterBronpunten({ perBron: [
    kaart("NOS", ["Sipri ziet geen noemenswaardige wapenopbouw", "Sipri ziet geen noemenswaardige wapenopbouw.", "", "De situatie blijft onzeker."]),
    kaart("Nieuwsuur", ["Sipri ziet geen noemenswaardige wapenopbouw"]),
    { site: "NRC", href: "", punten: ["Een verouderde bron meldt een ander feit"] },
  ] }, item, []);
  assert.deepEqual(gemengd.map((b) => [b.site, b.punten]), [["NOS", ["Sipri ziet geen noemenswaardige wapenopbouw"]]]);
  console.log("ok - lege, algemene, dubbele en verouderde punten verdwijnen");
}
{
  // Tegenstrijdige of preciezere feiten blijven staan.
  const gevallen: [string, string][] = [
    ["Cuba mobiliseert geen reservisten", "Cuba mobiliseert reservisten."],
    ["Er zijn 40 bommen gebruikt op militaire doelen", "Er zijn 32 bommen gebruikt op militaire doelen."],
    ["Cuba zou reservisten mobiliseren", "Cuba mobiliseert reservisten."],
    ["Importheffingen van de VS treffen de EU", "Importheffingen van de EU treffen de VS."],
    ["De temperatuur daalt naar -10 graden", "De temperatuur daalt naar 10 graden."],
  ];
  for (const [punt, bekend] of gevallen) {
    const uit = filterBronpunten({ perBron: [kaart("NOS", [punt])] }, item, [bekend]);
    assert.deepEqual(uit[0]?.punten, [punt], punt);
  }
  console.log("ok - afwijkende feiten blijven behouden");
}
{
  // Verwisselde aantallen, omgekeerde rollen en tegengestelde richtingen zijn verschillende feiten.
  const verschillend: [string, string][] = [
    ["De politie zoekt de man zonder hond", "De politie zoekt de man niet zonder hond"],
    ["De man is nooit aangehouden", "De man is niet aangehouden"],
    ["De politie zoekt niet de man met de hond", "De politie zoekt de man niet met de hond"],
    ["De politie zoekt niemand zonder hond", "De politie zoekt niemand niet zonder hond"],
    ["De politie heeft de man niet aangehouden", "De politie heeft niet de man aangehouden"],
    ["De politie zoekt de man niet en de hond wel", "De politie zoekt de man en de hond niet"],
    ["10 gewonden en 2 doden", "2 gewonden en 10 doden"],
    ["Tien gewonden en twee doden", "Twee gewonden en tien doden"],
    ["10 doden", "10 gewonden en 2 doden"],
    ["Doden: 10, gewonden: 2", "Doden: 2, gewonden: 10"],
    ["De prijs steeg van 10 naar 20 euro", "De prijs steeg van 20 naar 10 euro"],
    ["€10 en $20", "€20 en $10"],
    ["De politie waarschuwt de burgemeester", "De burgemeester waarschuwt de politie"],
    ["De politie heeft de burgemeester gewaarschuwd", "De burgemeester heeft de politie gewaarschuwd"],
    ["De burgemeester waarschuwt de politie", "De burgemeester wordt gewaarschuwd door de politie"],
    ["De burgemeester waarschuwt", "De burgemeester wordt gewaarschuwd"],
    ["De politie waarschuwt de burgemeester", "De politie waarschuwt journalisten en de burgemeester waarschuwt de politie"],
    ["De politie zoekt de man", "De politie zoekt met de man"],
    ["De politie zoekt de man", "De politie zoekt met gevaarlijke man"],
    ["waarschuwt de burgemeester", "waarschuwt voor de burgemeester"],
    ["De trein rijdt Amsterdam", "De trein rijdt naar Amsterdam"],
    ["De trein rijdt naar Amsterdam", "De trein rijdt uit Amsterdam"],
    ["De trein rijdt van Utrecht naar Amsterdam", "De trein rijdt van Amsterdam naar Utrecht"],
    ["De trein rijdt naar Amsterdam", "De trein rijdt in Amsterdam"],
    ["De trein rijdt Amsterdam uit", "De trein rijdt Amsterdam in"],
    ["VS stuurde extra militairen naar Guantanamo Bay", "De Verenigde Staten hebben extra troepen uit Guantanamo Bay gestuurd"],
    ["Cuba mobiliseert reservisten en beveiligt strategische plekken", "Cuba reageert door reservisten te beveiligen, strategische locaties extra te mobiliseren"],
  ];
  for (const [a, b] of verschillend) {
    for (const [punt, bekend] of [[a, b], [b, a]]) {
      const zichtbaar = filterBronpunten({ perBron: [kaart("NOS", [punt])] }, item, [bekend]);
      assert.deepEqual(zichtbaar[0]?.punten, [punt], punt + " <> " + bekend);
      const zelfdeBron = filterBronpunten({ perBron: [kaart("NOS", [bekend, punt])] }, item, []);
      assert.deepEqual(zelfdeBron[0]?.punten, [bekend, punt], punt + " <> " + bekend);
      const andereBron = filterBronpunten({ perBron: [kaart("NOS", [bekend]), kaart("Nieuwsuur", [punt])] }, item, []);
      assert.deepEqual(andereBron.map((x) => x.punten), [[bekend], [punt]], punt + " <> " + bekend);
    }
  }
  const dubbel: [string, string][] = [
    ["10 gewonden en 2 doden", "Tien gewonden en twee doden bij het ongeluk"],
    ["De kosten zijn 10 euro", "De kosten zijn €10"],
    ["De politie zoekt de man zonder hond", "De politie zoekt de man zonder hond."],
    ["De politie zoekt de man niet zonder hond", "De politie zoekt de man niet zonder hond!"],
    ["De man is nooit aangehouden", "De man is nooit gearresteerd."],
    ["De politie heeft de man niet aangehouden", "De politie heeft de man niet gearresteerd."],
    ["De politie waarschuwt de burgemeester", "De politie waarschuwt de burgemeester voor gevaar"],
    ["De trein rijdt naar Amsterdam", "De trein rijdt naar Amsterdam."],
    ...fx.meer.perBron![0].punten.map((p): [string, string] => [p, fx.meer.uitleg!.join("\n")]),
  ];
  for (const [punt, bekend] of dubbel) {
    assert.deepEqual(filterBronpunten({ perBron: [kaart("NOS", [punt])] }, item, [bekend]), [], punt + " <> " + bekend);
  }
  console.log("ok - aantallen, rollen en richtingen blijven behouden; echte herhalingen verdwijnen");
}

const tekst = "Een openbaar leesbaar artikel beschrijft de ontwikkelingen op Cuba en de reacties van politici en deskundigen. ".repeat(4);
async function draai(opties: { bronnen?: Item["bronnen"]; leesbaar?: string[]; cache?: any; art?: Record<string, string[]> } = {}) {
  const bronnen = opties.bronnen ?? item.bronnen;
  const leesbaar = new Set(opties.leesbaar ?? [bron("NOS").href, bron("Nieuwsuur").href]);
  const fetches: { url: string; kind: string }[] = [];
  const invoer: { site: string; tekst: string }[][] = [];
  const it = { ...item, bronnen };
  const st: any = { art: { ...(opties.art ?? {}) }, artJ: {}, diep: opties.cache ?? {} };
  const c: any = {
    A: { iso: "2026-12-28" }, BUDGET: 9000, aiFoutAf: async () => {}, cfStand: async () => {}, interval: 60,
    items: [it], statItems: [], leesVid: async () => 0, model: "m", modelsUsed: new Set(), now: Date.now(), runsLeft: 1, since: 0, st,
    tier: () => 1, usage: { neurons: 0, llm: {} }, used: () => 0, verwerkYt: () => {}, voegYtToe: () => {}, ytControles: true,
    env: {
      FETCHER: {
        idFromName: () => "x",
        get: () => ({ fetch: async (_u: string, init: any) => {
          const jobs = JSON.parse(init.body).jobs as { url: string; kind: string }[];
          fetches.push(...jobs);
          return Response.json(jobs.map((j) => ({ url: j.url, ok: true, status: 200, json: leesbaar.has(j.url) ? [tekst] : [] })));
        } }),
      },
      AI: { run: async (_m: string, opts: any) => {
        const user = String(opts?.messages?.[1]?.content || "");
        const lijst = JSON.parse(user.slice(user.indexOf("Berichten:\n") + 11));
        invoer.push(lijst[0].bronnen);
        return { response: JSON.stringify({ items: lijst.map((x: any) => ({
          id: x.id,
          uitleg: ["De Verenigde Staten hebben militaire doelen op Cuba aangevallen. Politici reageren verdeeld op de aanval en vragen om meer uitleg. Deskundigen bespreken de gevolgen voor de bevolking en de internationale verhoudingen. De komende dagen wordt duidelijk welke stappen beide regeringen zetten."],
          perBron: x.bronnen.map((b: any) => ({ site: b.site === "Nieuwsuur" ? "nieuwsuur" : b.site, punten: ["Aanvullend feit volgens " + b.site] })),
        })) }) };
      } },
    },
  };
  await leesVerder(c as RunCtx);
  const key = normLink(bronnen[0].href);
  return { c, st, fetches, invoer, meer: c.meer[key] as Meer | undefined };
}

{
  const r = await draai();
  assert.deepEqual(r.invoer[0]?.map((b) => b.site), ["NOS", "Nieuwsuur"]);
  assert.deepEqual(r.meer?.perBron?.map((b) => [b.site, b.href]), [["NOS", bron("NOS").href], ["Nieuwsuur", bron("Nieuwsuur").href]]);
  assert.ok(r.fetches.some((f) => f.url === bron("Nieuwsuur").href && f.kind === "art"));
  // Alleen de bestaande eerste bronnen krijgen de bestaande Jina-terugval; aanvullende bronnen alleen een directe fetch.
  assert.ok(r.fetches.filter((f) => f.kind === "artj").every((f) => item.bronnen.slice(0, 3).some((b) => b.href === f.url)));
  assert.equal(new Set(r.fetches.filter((f) => f.kind === "art").map((f) => f.url)).size, r.fetches.filter((f) => f.kind === "art").length);
  assert.ok(!JSON.stringify(r.meer).includes("Een openbaar leesbaar artikel"));
  console.log("ok - worker gebruikt leesbare latere bron Nieuwsuur op hetzelfde domein als NOS");
}
{
  const alle = item.bronnen.map((b) => b.href);
  const r = await draai({ leesbaar: alle });
  assert.deepEqual(r.fetches.map((f) => f.url), alle.slice(0, 3));
  assert.equal(r.invoer[0].length, 3);

  const cache = { [normLink(item.bronnen[0].href)]: { uitleg: ["Bestaande uitleg."], perBron: [{ site: "NOS", punten: ["Bestaand punt"] }], at: Date.now() } };
  const oud = await draai({ cache });
  assert.ok(!oud.fetches.some((f) => f.url === bron("Nieuwsuur").href));
  assert.equal(oud.invoer.length, 0);
  assert.equal(oud.meer?.perBron?.[0].href, bron("NOS").href);
  console.log("ok - geen extra fetches bij drie leesbare bronnen of bestaande uitleg");
}
{
  const eerste = { site: "Telegraaf", href: "https://www.telegraaf.nl/video/eerste" };
  const tweede = { site: "Telegraaf", href: "https://www.telegraaf.nl/buitenland/tweede" };
  const dubbel = { ...bron("NOS"), href: bron("NOS").href + "?utm_source=test" };
  const bronnen = [eerste, tweede, bron("NOS"), dubbel, bron("Nieuwsuur")];
  const r = await draai({ bronnen, leesbaar: [tweede.href, bron("NOS").href, bron("Nieuwsuur").href] });
  assert.deepEqual(r.invoer[0].map((b) => b.site), ["NOS", "Nieuwsuur", "Telegraaf"]);
  assert.equal(r.meer?.perBron?.find((b) => b.site === "Telegraaf")?.href, tweede.href);
  assert.equal(r.fetches.filter((f) => f.kind === "art" && normLink(f.url) === normLink(bron("NOS").href)).length, 1);
  console.log("ok - dubbele links vervallen en tweede artikel van dezelfde uitgever houdt zijn eigen link");
}
