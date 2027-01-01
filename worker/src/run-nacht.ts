import { linkId } from "../../src/artikelid";
import { ams } from "../../src/tijd";
import { magPubliceren } from "../../src/publicatie";
import { dataVerouderd } from "../../src/vandaag";
import { laadOfficieleStand, type OfficieleStand } from "./officieel-run";
import { normLink, type Cluster } from "./cluster";
import { bewaarKvStand, leesKvDag, moetPubliceren, moetSchrijven, publiceerInterval, uurInhoudVandaag, type KvStand } from "./opslag";
import type { Env } from "./basis";
import type { RunCtx } from "./run-ctx";
import { budget, voorafArtikels, samenvattingen } from "./run-samenvatten";
import { fotos } from "./run-media";
import { voorbereiden } from "./run-voorbereiden";
import { bewaarRunVerbruik, bewaarRunState } from "./run-opslaan";
import { linkkaarten, type Uur } from "./samenvat-wachtrij";
import { externeUrl } from "./url";
import { hash } from "./state";
import { berekenBody, etag, voorafTekst } from "../../functions/data.json";

const looptAchter = (ks: KvStand) => ks.uur && (ks["data-vooraf"]?.at || 0) < ks.uur.at;
const uurHash = (uur: Uur) => hash(`${ams(Date.parse(uur.gegenereerd)).iso}\n${uurInhoudVandaag(uur)}`);

async function herstelDataVooraf(c: RunCtx, uur: Uur, ks: KvStand) {
  if (!c.stat || !looptAchter(ks)) return;
  const { now, opslag, env } = c;
  const dag = ams(Date.parse(uur.gegenereerd)).iso;
  // KV kan nog de oude uurversie leveren. Wacht dan op de versie die de Runner heeft geschreven.
  if (ks.uur.h !== await uurHash(uur)) return;
  const sv = await env.NIEUWS.get("sv-klaar", "json");
  const body = await berekenBody(c.stat, uur, sv, now);
  const tag = await etag(body), h = `${dag}|${tag}`;
  if (ks["data-vooraf"]?.h !== h) await env.NIEUWS.put("data-vooraf", voorafTekst(dag, tag, body, now));
  await bewaarKvStand(opslag, { "data-vooraf": { h, at: now } });
}

export async function nachtSamenvatten(c: RunCtx, bindings: Env) {
  const uur = await c.tel.kv.get("uur", "json") as Uur | null;
  const nu = Date.now();
  if (!uur || dataVerouderd(uur, nu) || !Array.isArray(uur.items)) return { ok: true, kandidaten: 0, overgeslagen: "geen actuele uurdata" };
  const wachtrij = linkkaarten(uur, nu);
  const ks = (await c.tel.opslag.get("kvstand") as KvStand | undefined) || {};
  const nachtUur = ks["uur-nacht"];
  // Bevestig de publicatie pas als KV de aangekondigde uurversie teruggeeft.
  if (nachtUur && (!ks.uur || nachtUur.at > ks.uur.at) && nachtUur.h === await uurHash(uur)) {
    ks.uur = nachtUur;
    await bewaarKvStand(c.tel.opslag, { uur: nachtUur });
  }
  const overgeslagen = { ok: true, kandidaten: 0, overgeslagen: "geen linkkaarten met RSS-invoer" };
  // Oudere linkkaarten missen de oorspronkelijke RSS-tekst. De eerstvolgende dagrun leest hun feeds opnieuw.
  const kaarten = wachtrij.kaarten.filter((i) => i.id && uur.linkkaartBronnen?.[i.id]?.length);
  if (!kaarten.length && !looptAchter(ks)) return overgeslagen;

  c.nacht = true;
  c.linkkaarten = wachtrij;
  await voorbereiden(c, bindings);
  if (!kaarten.length) {
    await herstelDataVooraf(c, uur, ks);
    return overgeslagen;
  }

  const { st, now, opslag, env, U } = c;
  const sleutels = new Map([...Object.keys(st.somAfgekeurd || {}), ...Object.keys(st.herzien || {})].map((k) => [linkId(k), k]));
  const clusters = new Map<Cluster, Uur["items"][number]>();
  for (const i of kaarten) {
    if (!i.id || !magPubliceren(i)) continue;
    const cat = i.cat === "buitenland" ? "nl" : i.cat;
    const bronnen = uur.linkkaartBronnen![i.id].filter((b) => externeUrl(b.href)).map((b) => ({ ...b, cat }));
    if (!bronnen.length || bronnen[0].href !== i.bronnen[0].href) continue;
    const key = sleutels.get(i.id) || normLink(bronnen[0].href);
    clusters.set({ key, cat, c: bronnen, tok: new Set<string>(), tokS: new Set<string>(), leden: [] }, i);
  }
  if (!clusters.size) {
    await herstelDataVooraf(c, uur, ks);
    return overgeslagen;
  }
  c.clusters = [...clusters.keys()];
  c.cands = c.clusters.flatMap((k) => k.c);
  c.statItems = [];
  c.buitenL = new Set();
  await samenvattingen(c);
  // Laat de bestaande artikel-fetcher zo nodig aanvullende tekst ophalen.
  st.art ||= {};
  for (const k of c.todo.slice(0, c.CAP)) st.art[normLink(k.c[0].href)] ||= [];
  await voorafArtikels(c);
  laadOfficieleStand(c, await opslag.get<OfficieleStand>("officieel").catch(() => undefined));
  await budget(c);

  c.shown = c.clusters.filter((k) => !c.geweigerd.has(k.key) && c.sumOf(k));
  c.voegYtToe = () => {};
  c.verwerkYt = () => {};
  if (c.shown.length) await fotos(c);
  bewaarRunVerbruik(c);
  await bewaarRunState(c, async () => {
    await env.NIEUWS.put("state", JSON.stringify(st));
    await bewaarKvStand(opslag, { state: { at: now } });
  }, moetSchrijven(ks.state, undefined, now), () => { c.runner.llmBewaar = null; });

  // De dag, video's, het weer en andere kaarten volgen de bestaande publicatie.
  const nieuw = new Map((c.items || []).map((i) => [i.id, i]));
  const vervang = new Map(c.shown.map((k) => {
    const oud = clusters.get(k)!;
    const id = linkId(st.links[normLink(k.c[0].href)] || k.key);
    const kaart = nieuw.get(id);
    if (kaart?.geverifieerd !== true || kaart.alleenLink) return [oud, oud];
    // De dagrun kan bronlinks hebben toegevoegd om oudere routinekaarten te vervangen.
    const nieuweBronnen: Uur["items"][number]["bronnen"] = kaart.bronnen;
    const links = new Set(nieuweBronnen.map((b) => normLink(b.href)));
    const bronnen = [...nieuweBronnen, ...oud.bronnen.filter((b) => !links.has(normLink(b.href)))];
    return [oud, { ...kaart, id: oud.id || id, bronnen, nachtPromotie: true as const }];
  }));
  const items = uur.items.map((i) => vervang.get(i) || i);
  const gewijzigd = items.filter((i, idx) => i !== uur.items[idx]).length;
  if (gewijzigd) {
    const linkkaartBronnen = Object.fromEntries(items.filter((i) => i.alleenLink && uur.linkkaartBronnen?.[i.id]).map((i) => [i.id, uur.linkkaartBronnen![i.id]]));
    const uit = { ...uur, items, linkkaartBronnen };
    const max = publiceerInterval(await leesKvDag(opslag, U));
    const h = await uurHash(uit);
    if (moetPubliceren(ks.uur, h, now, max)) {
      const stand = { h, at: now };
      await bewaarKvStand(opslag, { "uur-nacht": stand });
      await env.NIEUWS.put("uur", JSON.stringify(uit));
      ks.uur = stand;
      await bewaarKvStand(opslag, { uur: ks.uur });
      await herstelDataVooraf(c, uit, ks);
      return { ok: true, kandidaten: clusters.size, gewijzigd, aiCalls: c.usage.calls };
    }
  }
  await herstelDataVooraf(c, uur, ks);
  return { ok: true, kandidaten: clusters.size, gewijzigd: 0, aiCalls: c.usage.calls };
}
