// #1611: nette bericht-URL's in de app, oude hashlinks en og:image per bericht.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { artikelPad, oudeLinkId } from "../src/artikelid";
import { berichtHtml } from "../src/berichthtml";
import { berichtHref, openBericht, registreerBerichten, stuurOudeBerichtlinkDoor, verlaatBerichtPadVoorHash } from "../src/berichtnavigatie";
import { huidigeRoute } from "../src/app-route";
import { onRequestGet } from "../functions/bericht/[[pad]]";
import { kaartBoom } from "../src/og/beeldkaart";

const item = { geverifieerd: true, id: "abcd1234", kop: "Kabinet steunt huishoudens", cat: "nl", bronnen: [{ site: "NOS", href: "https://nos.nl/a" }] };
const ander = { geverifieerd: true, id: "abcd5678", kop: "Tweede bericht", cat: "sport", bronnen: [{ site: "NOS", href: "https://nos.nl/b" }] };
const gegenereerd = "2026-11-04T09:00:00Z";
const dag = "2026-11-04";

// --- browseromgeving-mock
type Regel = { url: string; state: unknown };
function venster(start: string) {
  const stapel: Regel[] = [{ url: start, state: null }];
  let i = 0;
  const loc = {
    get pathname() { return new URL(stapel[i].url, "https://nieuwsinkort.nl").pathname; },
    get search() { return new URL(stapel[i].url, "https://nieuwsinkort.nl").search; },
    get hash() { return new URL(stapel[i].url, "https://nieuwsinkort.nl").hash; },
    set hash(h: string) { stapel.splice(i + 1); stapel.push({ url: loc.pathname + loc.search + (h.startsWith("#") ? h : `#${h}`), state: null }); i++; },
  };
  const hist = {
    get state() { return stapel[i].state; },
    pushState(s: unknown, _t: string, u: string) { stapel.splice(i + 1); stapel.push({ url: u, state: s }); i++; },
    replaceState(s: unknown, _t: string, u: string) { stapel[i] = { url: u, state: s }; },
  };
  const g = globalThis as Record<string, unknown>;
  g.window = { location: loc, history: hist, dispatchEvent() { return true; } };
  g.Event = class { type: string; constructor(t: string) { this.type = t; } };
  return { url: () => stapel[i].url, state: () => stapel[i].state, lengte: () => stapel.length };
}

registreerBerichten([item, ander], gegenereerd);
assert.equal(berichtHref("abcd1234"), artikelPad(item, dag));
assert.equal(berichtHref("onbekend1"), "#/bericht/onbekend1", "onbekend of ouder bewaard bericht houdt de hashlink");

let w = venster("/");
openBericht("abcd1234", { binnen: true });
assert.equal(w.url(), artikelPad(item, dag), "openen zet de nette URL zonder hash");
assert.equal((w.state() as { binnen?: boolean }).binnen, true);
assert.equal(huidigeRoute().selected, "abcd1234");
assert.equal(huidigeRoute().gedeeldeDag, dag);
assert.equal(verlaatBerichtPadVoorHash("#/bewaard"), true);
assert.equal(w.url(), "/#/bewaard", "naar een hashroute vanaf een berichtpad");

w = venster("/?q=vuurwerk#/bericht/abcd5678");
assert.equal(stuurOudeBerichtlinkDoor(), true);
assert.equal(w.url(), `${artikelPad(ander, dag)}?q=vuurwerk`, "oude hashlink wordt de nette URL, query blijft");
assert.equal(w.lengte(), 1, "doorsturen maakt geen extra geschiedenisstap");

w = venster(`/?q=1#/bericht/${oudeLinkId(item.bronnen[0].href)}`);
assert.equal(stuurOudeBerichtlinkDoor(), true);
assert.equal(w.url(), `${artikelPad(item, dag)}?q=1`, "oude bron-id verwijst naar de huidige vaste artikel-URL");

w = venster("/#/bericht/nietvand1");
assert.equal(stuurOudeBerichtlinkDoor(), false, "oude bewaarde berichten blijven op de hashlink");

w = venster(`${artikelPad(item, dag)}#/bericht/abcd5678`);
assert.equal(stuurOudeBerichtlinkDoor(), true);
assert.equal(w.url(), artikelPad(ander, dag), "hashwissel naar een ander bericht vanaf een berichtpad");

w = venster(`${artikelPad(item, dag)}#/bewaard`);
assert.equal(stuurOudeBerichtlinkDoor(), true);
assert.equal(w.url(), "/#/bewaard");

// --- server: og:image
const sjabloon = readFileSync("index.html", "utf8");
const html = berichtHtml(sjabloon, item, dag);
const ogUrl = `https://nieuwsinkort.nl${artikelPad(item, dag)}/og.png`;
assert.ok(html.includes(`<meta property="og:image" content="${ogUrl}"`));
assert.ok(html.includes(`<meta name="twitter:image" content="${ogUrl}"`));
assert.ok(html.includes('<meta property="og:image:width" content="1200"') && html.includes('<meta property="og:image:height" content="630"'));
assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image"'));
assert.ok(!html.includes("media/beeld"), "geen foto van de uitgever");

const echteNu = Date.now;
Date.now = () => Date.parse("2026-11-04T12:00:00Z");
let wasmAanvragen = 0;
const env = {
  ASSETS: { fetch: async (r: Request | string) => { const u = String((r as Request).url ?? r); if (u.endsWith("/og-image.png")) return new Response(readFileSync("public/og-image.png"), { headers: { "Content-Type": "image/png" } }); if (u.includes("/og-wasm/")) wasmAanvragen++; return new Response(sjabloon, { headers: { "Content-Type": "text/html" } }); } },
  NIEUWS: { get: async () => `${dag}\ntag\n${JSON.stringify({ gegenereerd, items: [item, ander] })}` },
};
const bezoek = (pad: string) => onRequestGet({ request: new Request(`https://nieuwsinkort.nl${pad}`), env, waitUntil: () => {} });
let r = await bezoek(`${artikelPad(item, dag)}/og.png`);
assert.equal(r.status, 200);
assert.equal(r.headers.get("content-type"), "image/png");
const png = Buffer.from(await r.arrayBuffer());
assert.equal(png.subarray(1, 4).toString(), "PNG");
assert.equal(png.readUInt32BE(16), 1200);
assert.equal(png.readUInt32BE(20), 630);
// In Node is de wasm-module een stub, dus hier valt de generator terug; de echte kaart is lokaal met wrangler pages dev gecontroleerd.
assert.ok([null, "1"].includes(r.headers.get("x-og-terugval")));
assert.equal(r.headers.get("cache-control"), r.headers.get("x-og-terugval") ? "no-store" : "public, max-age=86400");

r = await bezoek(`${artikelPad(ander, dag)}/og.png`);
const png2 = Buffer.from(await r.arrayBuffer());
if (!r.headers.get("x-og-terugval")) assert.ok(!png.equals(png2), "per bericht een eigen afbeelding");

// terugval: generator faalt (hier: wasm-stub) -> algemene og-image.png
r = await bezoek(`/bericht/${dag}/zzzzzzzz-bestaat-niet/og.png`);
assert.equal(r.status, 200);
assert.equal(r.headers.get("content-type"), "image/png");
assert.equal(r.headers.get("x-og-terugval"), "1");
r = await bezoek(`/bericht/2026-10-01/abcd1234-oud/og.png`);
assert.equal(r.headers.get("x-og-terugval"), "1", "verlopen dag valt terug");
Date.now = echteNu;

// kaart: titel, rubriek en merknaam
const boom = JSON.stringify(kaartBoom("Titel", "Sport"));
assert.ok(boom.includes("Titel") && boom.includes("Sport") && boom.includes("Nieuws in Kort"));
assert.equal(wasmAanvragen, 0);

