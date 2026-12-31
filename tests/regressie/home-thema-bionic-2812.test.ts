// #2812: Home toont alle rubrieken (ook Politiek) op belangrijkheid; standaard licht zonder OS-voorkeur; directe thema- en Bionic-knop in de kopbalk.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { TopBar } from "../../src/app-topbar";
import { leesFocusKeuze } from "../../src/focuslezen";
import { sortBelang } from "../../src/nieuws-hulp";
import { scopeTekst } from "../../src/zoek";
import type { Item } from "../../src/types";

const bron = (site: string) => ({ site, naam: site, link: "https://" + site + ".nl/a" });
const it = (kop: string, tijd: string, sites: string[], cat = "nl") => ({ kop, tijd, cat, bronnen: sites.map(bron) }) as unknown as Item;

// Home: belangrijkste (meeste verschillende bronnen) eerst, bij gelijk aantal het nieuwste.
const lijst = [it("nieuw klein", "2026-12-25T12:00:00Z", ["a"]), it("politiek groot", "2026-12-25T08:00:00Z", ["a", "b", "c"], "politiek"), it("middel", "2026-12-25T10:00:00Z", ["a", "b"]), it("nieuw klein 2", "2026-12-25T11:00:00Z", ["a"])];
assert.deepEqual(sortBelang(lijst).map((i) => i.kop), ["politiek groot", "middel", "nieuw klein", "nieuw klein 2"]);
console.log("✓ Home sorteert op belangrijkheid, politiek telt mee");

// De zoekscope noemt Home zonder "(zonder Politiek)".
assert.equal(scopeTekst({ rubriek: "Home", tijd: "Vandaag", bronnenUit: 0 }), "Zoekt in Home · Vandaag");
const app = readFileSync("src/App.tsx", "utf8");
assert.doesNotMatch(app, /cat !== "politiek"/, "Home sluit Politiek niet meer uit");
assert.doesNotMatch(readFileSync("src/app-tabs.tsx", "utf8"), /Voor jou/);
console.log("✓ Home sluit politiek niet uit en heet Home");

// Licht is de standaard: geen OS-voorkeur in het vroege script, de hook of de theme-color.
const html = readFileSync("index.html", "utf8");
assert.doesNotMatch(html, /prefers-color-scheme/);
const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
const draai = (opgeslagen: string | null, os: boolean) => {
  const doc = { getElementById: () => ({ textContent: "" }), documentElement: { dataset: {} as Record<string, string> } };
  const w = { matchMedia: () => ({ matches: os }) };
  new Function("window", "document", "localStorage", "matchMedia", "fetch", "AbortController", script)(w, doc, { getItem: () => opgeslagen }, w.matchMedia, () => Promise.resolve(), AbortController);
  return doc.documentElement.dataset.theme;
};
assert.equal(draai(null, true), "light", "donker OS zonder keuze: licht");
assert.equal(draai("kapot", true), "light");
assert.equal(draai("dark", false), "dark", "expliciete keuze blijft");
assert.equal(draai("light", true), "light");
assert.doesNotMatch(readFileSync("src/app-thema.ts", "utf8"), /prefers-color-scheme/);
console.log("✓ standaard licht, ook bij donker OS");

// Bionic standaard uit; expliciet aan blijft.
assert.equal(leesFocusKeuze(null, null), false);
assert.equal(leesFocusKeuze({ getItem: () => null, setItem() {}, removeItem() {} }), false);
console.log("✓ Bionic standaard uit");

// Directe knoppen in de kopbalk, met aria-pressed.
const kop = (theme: "light" | "dark", bionic: boolean) => renderToStaticMarkup(createElement(TopBar, { theme, onTheme() {}, bionic, onBionic() {}, onHome() {}, onSources() {}, filtered: 0 }));
const uit = kop("light", false), aan = kop("dark", true);
assert.match(uit, /<button[^>]*class="iconbtn tema"[^>]*aria-pressed="false"[^>]*aria-label="Donkere modus"/);
assert.match(uit, /<button[^>]*class="iconbtn bionic-knop"[^>]*aria-pressed="false"[^>]*aria-label="Bionic reader \(focuslezen\)"/);
assert.match(aan, /class="iconbtn tema"[^>]*aria-pressed="true"/);
assert.match(aan, /class="iconbtn bionic-knop"[^>]*aria-pressed="true"/);
assert.ok(uit.indexOf("iconbtn tema") < uit.indexOf("leesinstellingen"), "knoppen staan buiten het menu");
assert.doesNotMatch(uit.slice(uit.indexOf("leesmenu")), /Donkere modus|Bionic|Focus-lezen/);
console.log("✓ thema- en Bionic-knop direct in de topbar");

// Alleen iconen: geen zichtbare tekst in de directe knoppen en de samenvatting van het leesmenu; wel label + tooltip.
{
  const knop = (re: RegExp) => (uit.match(re) ?? [""])[0];
  for (const html of [knop(/<button[^>]*class="iconbtn tema"[\s\S]*?<\/button>/), knop(/<button[^>]*class="iconbtn bionic-knop"[\s\S]*?<\/button>/), knop(/<summary[\s\S]*?<\/summary>/)]) {
    assert.ok(html.length > 0);
    assert.equal(html.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "").trim(), "", "geen zichtbare tekst: " + html.slice(0, 60));
    assert.match(html, /aria-label="[^"]+"/);
  }
  assert.match(uit, /class="iconbtn tema"[^>]*title="/);
  assert.match(uit, /class="iconbtn bionic-knop"[^>]*title="/);
  assert.match(uit, /<summary aria-label="Leesinstellingen" title="Leesinstellingen">/);
  assert.match(uit, /href="#i-bionic"/);
  const css = readFileSync("src/index.css", "utf8");
  assert.doesNotMatch(css, /zoek-knop::after|bionic-glyph/);
  console.log("✓ topbar alleen iconen");
}
