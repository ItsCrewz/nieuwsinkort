// #2812: geen tweede sprong bij het openen van een artikel. .page-in werd tijdens de View Transition uitgezet (data-overgang) en startte
// pas na afloop opnieuw (8px omlaag + fade). Nu bepaalt PaginaIn eenmalig bij het monteren of de intro-animatie hoort; CSS zet haar nooit uit.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { PaginaIn } from "../../src/app-frame";
import { feedModus, markeerFeed } from "../../src/app-route";

let fouten = 0;
const t = (naam: string, f: () => void) => { try { f(); console.log("ok", naam); } catch (e) { fouten++; console.error("FOUT", naam, e); } };
const g = globalThis as unknown as Record<string, unknown>;
const dataset: Record<string, string> = {};
g.document = { documentElement: { dataset } };
const klasse = () => /class="([^"]*)"/.exec(renderToStaticMarkup(createElement(PaginaIn, null, "x")))![1];

t("zonder overgang (eerste laden, deeplink, geen View Transition) blijft de intro-animatie", () => {
  delete dataset.overgang;
  assert.equal(klasse(), "wrap page-in");
});
t("verminderde beweging krijgt helemaal geen intro, ook niet één eerste frame", () => {
  g.window = { matchMedia: () => ({ matches: true }) };
  assert.equal(klasse(), "wrap");
  delete g.window;
});
t("tijdens een View Transition (open/terug/thema) krijgt de pagina geen .page-in", () => {
  for (const soort of ["open", "terug", "thema", "wissel"]) { dataset.overgang = soort; assert.equal(klasse(), "wrap", soort); }
  delete dataset.overgang;
});
t("CSS zet .page-in niet meer uit via data-overgang (dat startte de animatie opnieuw bij het weghalen)", () => {
  const css = readFileSync("src/uitgesteld.css", "utf8") + readFileSync("src/index.css", "utf8");
  assert.ok(!/data-overgang\][^{]*\.page-in/.test(css), "geen data-overgang-regel op .page-in");
  assert.match(css, /\.page-in\{animation:up/, "fallback-animatie blijft");
  assert.match(css, /prefers-reduced-motion:reduce\)\{[\s\S]*--pg:\.01ms/, "reduced motion verkort ook de intro tot .01ms");
});
t("history.scrollRestoration wordt handmatig gezet", () => {
  assert.match(readFileSync("src/main.tsx", "utf8"), /history\.scrollRestoration = "manual"/);
});
t("terugkeer naar Lees kaart voor kaart: merkteken alleen in feedmodus, anders gewist", () => {
  let state: Record<string, unknown> | null = { binnen: true, x: 1 };
  g.window = { history: { get state() { return state; }, replaceState: (s: Record<string, unknown>) => { state = s; } } };
  feedModus.aan = true; markeerFeed("a1");
  assert.deepEqual(state, { binnen: true, x: 1, feed: "a1" });
  feedModus.aan = false; markeerFeed("a2");
  assert.deepEqual(state, { binnen: true, x: 1 }, "overzicht zonder feed wist het merkteken");
  state = null; markeerFeed("a3");
  assert.equal(state, null, "geen state: niets te wissen");
});
t("artikel sluiten zonder merkteken gaat nooit naar de feed (tabs/Home maken een nieuwe regel)", () => {
  const src = readFileSync("src/app-route.ts", "utf8");
  assert.match(src, /feedModus\.terug = back && window\.history\.state\?\.feed === back \? back : null/);
  assert.match(readFileSync("src/redactie.tsx", "utf8"), /feedModus\.terug \? "feed" : "vandaag"/);
});
if (fouten) process.exit(1);
