import { linkId } from "../../src/artikelid";
import { ams } from "../../src/tijd";
import { magPubliceren } from "../../src/publicatie";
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

export async function nachtSamenvatten(c: RunCtx, bindings: Env) {
  const uur = await c.tel.kv.get("uur", "json") as Uur | null;
  const wachtrij = linkkaarten(uur, Date.now());
  if (!uur || !wachtrij.kaarten.length) return { ok: true, kandidaten: 0, overgeslagen: "geen linkkaarten" };

  c.nacht = true;
  c.linkkaarten = wachtrij;
  await voorbereiden(c, bindings);
  const { st, now, opslag, env, U } = c;
  const sleutels = new Map([...Object.keys(st.somAfgekeurd || {}), ...Object.keys(st.herzien || {})].map((k) => [linkId(k), k]));
  const clusters = new Map<Cluster, Uur["items"][number]>();
  const nachtRss = new Map<Cluster, NonNullable<Uur["linkkaartRss"]>[string]>();
  c.nachtRss = nachtRss;
  for (const i of wachtrij.kaarten) {
    if (!magPubliceren(i)) continue;
    const c = i.bronnen.filter((b) => externeUrl(b.href)).map((b, idx) => ({
      href: b.href, site: b.site, t: b.ft || (idx === 0 ? i.kop : ""), s: b.fd || "", d: i.t || 0,
      cat: i.cat === "buitenland" ? "nl" : i.cat,
    }));
    if (!c.length || c[0].href !== i.bronnen[0].href) continue;
    const cluster = { key: sleutels.get(i.id || "") || normLink(c[0].href), cat: c[0].cat, c, tok: new Set<string>(), tokS: new Set<string>(), leden: [] };
    clusters.set(cluster, i);
    const rss = i.id && uur.linkkaartRss?.[i.id];
    if (rss) nachtRss.set(cluster, rss);
  }
  c.clusters = [...clusters.keys()];
  c.cands = c.clusters.flatMap((k) => k.c);
  c.statItems = [];
  c.buitenL = new Set();
  await samenvattingen(c);
  // Linkkaarten bewaren alleen uitgever en URL. Laat de bestaande artikel-fetcher ontbrekende tekst ophalen.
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
  const ks = (await opslag.get<KvStand>("kvstand")) || {};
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
    return [oud, kaart?.geverifieerd === true && !kaart.alleenLink ? { ...kaart, id: oud.id || id } : oud];
  }));
  const items = uur.items.map((i) => vervang.get(i) || i);
  const gewijzigd = items.filter((i, idx) => i !== uur.items[idx]).length;
  const uit = { ...uur, items };
  const max = publiceerInterval(await leesKvDag(opslag, U));
  const dag = ams(Date.parse(uur.gegenereerd)).iso;
  if (gewijzigd) {
    const h = await hash(`${dag}\n${uurInhoudVandaag(uit)}`);
    if (!moetPubliceren(ks.uur, h, now, max)) return { ok: true, kandidaten: clusters.size, gewijzigd: 0 };
    await env.NIEUWS.put("uur", JSON.stringify(uit));
    await bewaarKvStand(opslag, { uur: { h, at: now } });
  }
  if (c.stat) {
    const sv = await env.NIEUWS.get("sv-klaar", "json");
    const body = await berekenBody(c.stat, uit, sv, now);
    const tag = await etag(body), h = `${dag}|${tag}`;
    if ((gewijzigd || ks.uur && (ks["data-vooraf"]?.at || 0) < ks.uur.at) && ks["data-vooraf"]?.h !== h) {
      await env.NIEUWS.put("data-vooraf", voorafTekst(dag, tag, body, now));
      await bewaarKvStand(opslag, { "data-vooraf": { h, at: now } });
    }
  }
  return { ok: true, kandidaten: clusters.size, gewijzigd, aiCalls: c.usage.calls };
}
