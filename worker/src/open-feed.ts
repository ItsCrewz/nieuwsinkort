import { openBron, OPEN_UA, PRORAIL_SITEMAP } from "../../src/open-bronnen";
import { publicatieTijd, vanVandaag } from "../../src/vandaag";
import { haal } from "./haal";
import { controleerRobots, paginaBeperking, retryTijd } from "./open-robots";
import { parseOpenFeed } from "./open-regels";
import type { Res } from "./ophalen";

const MAX_BYTES = 4_000_000;

export { retryTijd };

/** Eén verzoek per ronde, herkenbaar en zonder herhaling bij een weigering. */
export async function haalOpenFeed(url: string, t0 = Date.now()): Promise<Res> {
  const p = openBron(url);
  const fout = (status: number, err: string, extra: Partial<Res> = {}): Res => ({ url, ok: false, status, err, ms: Date.now() - t0, code: status && (status < 200 || status >= 300) ? "SRC_HTTP" : "SRC_PARSE", ...extra });
  if (!p) return fout(0, "onbekende open bron");
  const robots = await controleerRobots(url);
  if (!robots.artikel) return fout(0, robots.reden || "robots.txt", robots.wachtTot && robots.wachtTot > Date.now() ? { openWachtTot: robots.wachtTot } : {});
  const r = await haal(url, {
    ua: OPEN_UA, accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
    headers: { "Accept-Language": "nl-NL,nl;q=0.9" }, timeout: 15000, extern: true,
    weigerRedirect: async (u) => openBron(u)?.id !== p.id || !(await controleerRobots(u)).artikel,
  });
  if (!r.ok) {
    r.body?.cancel().catch(() => {});
    const wacht = retryTijd(r);
    return fout(r.status, "HTTP " + r.status, wacht ? { openWachtTot: wacht } : {});
  }
  if (r.url && openBron(r.url)?.id !== p.id) { r.body?.cancel().catch(() => {}); return fout(r.status, "feed verwijst naar een andere bron"); }
  if (r.headers.get("tdm-reservation")?.trim() === "1" || r.headers.get("cf-mitigated") === "challenge") {
    r.body?.cancel().catch(() => {});
    return fout(r.status, "feed niet toegestaan");
  }
  let body = "";
  if (r.body) {
    const reader = r.body.getReader(), dec = new TextDecoder();
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) { reader.cancel().catch(() => {}); return fout(r.status, "feed te groot"); }
      body += dec.decode(value, { stream: true });
    }
    body += dec.decode();
  }
  if (!body.trim()) return { ...fout(r.status, "lege respons"), code: "SRC_EMPTY" };
  if (/^\s*<!doctype html|^\s*<html/i.test(body.slice(0, 300))) return fout(r.status, paginaBeperking(r, body) || "HTML i.p.v. feed");
  const now = Date.now();
  const signalen = { uitgeslotenLinks: [] as string[], ingetrokkenLinks: [] as string[], ingetrokkenRefs: [] as string[] };
  const all = parseOpenFeed(body, url, now, signalen);
  const afwijkendeDatumLinks: string[] = [];
  const entries = url === PRORAIL_SITEMAP ? all : all.flatMap((e) => {
    const d = publicatieTijd(e.d, now);
    if (d != null && vanVandaag(d, now)) return [{ ...e, d }];
    if (afwijkendeDatumLinks.length < 500) afwijkendeDatumLinks.push(e.l);
    return [];
  });
  const newest = all.reduce<number | null>((m, e) => (e.d && e.d <= now && (m == null || e.d > m) ? e.d : m), null);
  return { url, ok: true, status: r.status, ms: Date.now() - t0, total: all.length, newest, entries,
    ...(signalen.uitgeslotenLinks.length ? { uitgeslotenLinks: signalen.uitgeslotenLinks.slice(0, 500) } : {}),
    ...(afwijkendeDatumLinks.length ? { afwijkendeDatumLinks } : {}),
    ...(signalen.ingetrokkenLinks.length ? { ingetrokkenLinks: signalen.ingetrokkenLinks } : {}),
    ...(signalen.ingetrokkenRefs.length ? { ingetrokkenRefs: signalen.ingetrokkenRefs } : {}),
  };
}
