import { begrens, dagdata, wacht } from "../src/dagdata";
import { homeNoscript } from "../src/homehtml";
import { ams } from "../src/tijd";

interface Env { NIEUWS?: { get(key: string, opts: { type: "json" | "text"; cacheTtl?: number }): Promise<any> }; ASSETS: { fetch(req: Request | string): Promise<Response> } }
interface Ctx { request: Request; env: Env; waitUntil(p: Promise<unknown>): void }
type CacheMetDefault = CacheStorage & { default?: Cache };

async function buildSleutel(assets: Env["ASSETS"], origin: string): Promise<Request | undefined> {
  try {
    const afbreken = new AbortController();
    const lees = async () => {
      const r = await assets.fetch(new Request(`${origin}/version.json`, { signal: afbreken.signal }));
      return r.ok ? await r.json() as { commit?: string; datum?: string } : {};
    };
    const { commit, datum } = await begrens(lees(), wacht.asset, () => afbreken.abort());
    if (typeof commit !== "string" || !/^[a-f0-9]{40}$/.test(commit)
      || typeof datum !== "string" || !Number.isFinite(Date.parse(datum))) return;
    return new Request(`${origin}/?_home=1606-${commit}-${Date.parse(datum)}`);
  } catch {
    // Zonder versiegegevens is opnieuw renderen veiliger dan een gedeelde sleutel.
    return;
  }
}

export async function onRequestGet(ctx: Ctx): Promise<Response> {
  const u = new URL(ctx.request.url), cache = (globalThis.caches as CacheMetDefault | undefined)?.default;
  const sleutel = cache && await buildSleutel(ctx.env.ASSETS, u.origin);
  const bestaand = sleutel && await cache?.match(sleutel).catch(() => undefined); // cachefout mag de pagina niet breken
  const sjabloon = bestaand ?? await ctx.env.ASSETS.fetch(new Request(`${u.origin}/`));
  if (!sjabloon.ok) return sjabloon;
  const headers = new Headers(sjabloon.headers);
  headers.set("Cache-Control", "private, no-cache");
  headers.set("X-Content-Type-Options", "nosniff");
  if (bestaand) return new Response(bestaand.body, { headers });
  let blok = homeNoscript(), geldig = false;
  try {
    const antwoord = await dagdata({ request: new Request(`${u.origin}/data.json`), env: ctx.env }, false);
    if (antwoord.ok) {
      const data = await antwoord.json() as { gegenereerd?: string };
      const tijd = Date.parse(data.gegenereerd || ""), nu = ams();
      const gisteren = new Date(Date.UTC(nu.y, nu.m - 1, nu.d - 1)).toISOString().slice(0, 10);
      geldig = Number.isFinite(tijd) && (ams(tijd).iso === nu.iso || (nu.h < 6 && ams(tijd).iso === gisteren));
      if (geldig) blok = homeNoscript(data);
    }
  } catch { console.error("home: dagdata lezen mislukt"); }
  const html = (await sjabloon.text()).replace(/<noscript>[\s\S]*?<\/noscript>/, () => `<noscript>${blok}</noscript>`);
  headers.delete("Content-Length"); headers.delete("Content-Encoding"); headers.delete("ETag");
  if (geldig && cache && sleutel) {
    const edge = new Response(html, { headers });
    edge.headers.set("Cache-Control", "public, max-age=300");
    ctx.waitUntil(cache.put(sleutel, edge).catch(() => {})); // best-effort: een mislukte cache-write verandert het antwoord niet
  }
  if (!geldig) headers.set("Cache-Control", "no-store");
  return new Response(html, { headers });
}
