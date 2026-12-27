// Video-samenvattingen vooraf maken, zodat het onderblad "Samenvatting" meteen klaar is.
// Draait als alarm van de Runner-DO ná de uurrun (het uurnieuws gaat dus altijd voor) en roept per filmpje
// de Pages Function /samenvatting aan met pre:true. Die bewaakt het gedeelde dagbudget (max 85%, 600 marge,
// boven 70% klein model + korter luisteren) en bewaart de uitkomst in KV (vs:<id>, vs2:v-<hash>).
// Volgorde: wat bovenaan staat eerst, om en om Shorts / Journaals / Dumpert; goedkope YouTube-ondertiteling vóór
// Whisper. Per alarm hooguit MAX_CALLS verzoeken (free plan: 50 subrequests) en PER_ALARM neuronen; daarna
// eventueel een volgend alarm (max 3 per uur) zodat het werk over het uur verspreid wordt.
import { svSleutel, videoSlug } from "../../src/slug";
import { haal } from "./haal";
import { UA_VOORAF } from "./ua";
import { soortVan } from "./videos";

const MAX_CALLS = 30;
const PER_ALARM_MS = 8 * 60e3;
export const MAX_ALARMS_PER_UUR = 3;

type V = { gisteren?: boolean; titel: string; href: string; embed?: string; bron?: string; soort?: string };
const isYT = (v: V) => /youtube\.com|youtu\.be/.test(`${v.embed || ""} ${v.href}`);

/** Filmpjes in de volgorde waarin de site ze toont (eerste kaart van elke feed eerst). */
export function volgorde(d: any): V[] {
  const f: V[] = (d?.filmpjes || []).filter((v: V) => !v.gisteren).map((v: V) => ({ ...v, soort: soortVan(v) }));
  const feeds = [f.filter((v) => v.soort !== "journaal"), f.filter((v) => v.soort === "journaal"), ((d?.dumpert || []) as V[]).filter((v) => !v.gisteren)];
  const out: V[] = [], gezien = new Set<string>();
  for (let i = 0; feeds.some((l) => i < l.length); i++)
    for (const l of feeds) { const v = l[i]; if (v?.href && !gezien.has(videoSlug(v as any))) { gezien.add(videoSlug(v as any)); out.push(v); } }
  // goedkoop eerst (ondertiteling ±5 neuronen), daarna Whisper (±45–140); binnen elk: feedvolgorde
  return [...out.filter(isYT), ...out.filter((v) => !isYT(v))];
}

const sha1 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** `vorig` = hash en tijd van de laatst geschreven `sv-klaar` (bewaart de Runner in DO-opslag); de nieuwe hash komt terug in `svKlaar`. */
export async function vooraf(env: { NIEUWS: KVNamespace; SITE: string; BUDGET?: string; RUN_KEY?: string }, perAlarm: number, vorig?: { h: string; at: number } | null) {
  const T0 = Date.now();
  const d: any = await (await haal(`${env.SITE}/data.json?vooraf=${T0}`, { timeout: 15000 })).json();
  const lijst = volgorde(d);
  const ids = lijst.map((v) => videoSlug(v as any));
  const cache = await Promise.all(ids.map((id) => env.NIEUWS.get(svSleutel(id), "json").catch(() => { console.error("vooraf: KV samenvatting lezen mislukt"); return null; })));
  const todo = lijst.map((v, i) => ({ v, id: ids[i] })).filter((_, i) => !cache[i]);
  let neur = 0, calls = 0, gemaakt = 0, stop = "";
  const fouten: string[] = [];
  let ytDicht = false; // YouTube weigert ondertiteling: rest van YouTube dit alarm overslaan
  for (const { id } of todo) {
    if (ytDicht && id.startsWith("yt-")) continue;
    if (calls >= MAX_CALLS) { stop = "max-verzoeken"; break; }
    if (neur >= perAlarm) { stop = "run-budget"; break; }
    if (Date.now() - T0 > PER_ALARM_MS) { stop = "tijd"; break; }
    calls++;
    try {
      const r = await haal(`${env.SITE}/samenvatting`, { method: "POST", headers: { "Content-Type": "application/json", ...(env.RUN_KEY ? { Authorization: `Bearer ${env.RUN_KEY}` } : {}) }, ua: UA_VOORAF, body: JSON.stringify({ id, pre: true }), timeout: 90000 });
      const j: any = await r.json().catch(() => { console.error("vooraf: samenvattingantwoord onleesbaar"); return {}; });
      neur += +j.neuronen || 0;
      if (j.ok) { gemaakt++; cache[ids.indexOf(id)] = j; }
      else if (j.code === "budget-pre" || j.code === "budget") { stop = "dagbudget"; break; }
      else if (j.code !== "bezig") { fouten.push(`${id}: ${j.code}`); if (j.code === "geblokkeerd" && id.startsWith("yt-")) ytDicht = true; }
    } catch (e: any) { fouten.push(`${id}: ${String(e?.message || e).slice(0, 40)}`); }
  }
  // klaar-lijst voor /data.json: punten van alle getoonde filmpjes met een samenvatting. Alleen schrijven als de lijst
  // inhoudelijk anders is (zonder `at`) of de vorige write 24 uur of ouder is (TTL is 2 dagen)
  const klaar: Record<string, any> = {};
  ids.forEach((id, i) => { const c: any = cache[i]; if (c?.ok) klaar[id] = { punten: c.punten, bron: c.bron, sec: c.sec || 0 }; });
  const h = await sha1(JSON.stringify(klaar));
  const schrijf = !vorig || vorig.h !== h || Date.now() - vorig.at >= 24 * 3600e3 || vorig.at > Date.now();
  if (schrijf) await env.NIEUWS.put("sv-klaar", JSON.stringify({ at: new Date().toISOString(), klaar }), { expirationTtl: 2 * 86400 });
  const rest = todo.length - calls;
  return { svKlaar: { h, geschreven: schrijf }, totaal: ids.length, klaar: Object.keys(klaar).length, nogTeDoen: rest, verzoeken: calls, gemaakt, neuronen: Math.round(neur), stop, fouten: fouten.slice(0, 10), ms: Date.now() - T0 };
}
