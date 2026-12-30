import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { artikelPad } from "../src/artikelid";
import { onRequestGet } from "../functions/bericht/[[pad]]";

const oorspronkelijk = Date.now;
const oudeCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
Date.now = () => Date.parse("2026-11-04T12:00:00Z");
try {
  const item = { geverifieerd: true, kop: "Nieuws", ai: "Korte uitleg bij het nieuws.", bronnen: [{ site: "Bron", href: "https://bron.nl/a" }] };
  const pad = artikelPad(item, "2026-11-04");
  const sjabloon = readFileSync("index.html", "utf8");
  const env = { NIEUWS: { get: async () => `2026-11-04\ntag\n${JSON.stringify({ gegenereerd: new Date(Date.now()).toISOString(), items: [item] })}` }, ASSETS: { fetch: async () => new Response(sjabloon, { headers: { "Content-Type": "text/html" } }) } };
  const opgeslagen = new Map<string, Response>();
  Object.defineProperty(globalThis, "caches", { configurable: true, value: { default: { match: async (r: Request) => opgeslagen.get(r.url)?.clone(), put: async (r: Request, res: Response) => { opgeslagen.set(r.url, res.clone()); } } } });
  const bezoek = async (headers: Record<string, string> = {}) => {
    const taken: Promise<unknown>[] = [];
    const response = await onRequestGet({ request: new Request(`https://nieuwsinkort.nl${pad}`, { headers }), env, waitUntil: (p) => { taken.push(p); } });
    await Promise.all(taken);
    return response;
  };
  const eerste = await bezoek();
  assert.equal(eerste.status, 200);
  const tag = eerste.headers.get("ETag")!;
  assert.ok(tag);
  for (const cacheHit of [false, true]) {
    for (const [validator, status] of [[`"anders", ${tag}`, 304], [`W/${tag.replace(/^W\//, "")}`, 304], ["*", 304], ['"anders"', 200], [`ongeldig${tag}`, 200], [`${tag}ongeldig`, 200]]) {
      if (!cacheHit) opgeslagen.clear();
      else if (!opgeslagen.size) await bezoek();
      const r = await bezoek({ "If-None-Match": validator as string, "If-Modified-Since": "Wed, 01 Jan 2099 00:00:00 GMT" });
      assert.equal(r.status, status, `${cacheHit ? "cache" : "vers"}: ${validator}`);
      assert.equal(r.headers.get("ETag"), tag);
      assert.ok(r.headers.get("Cache-Control"));
      if (status === 304) assert.equal(await r.text(), "");
    }
  }
} finally {
  Date.now = oorspronkelijk;
  if (oudeCaches) Object.defineProperty(globalThis, "caches", oudeCaches);
  else Reflect.deleteProperty(globalThis, "caches");
}
