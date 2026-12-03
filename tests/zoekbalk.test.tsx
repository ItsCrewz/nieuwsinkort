import assert from "node:assert/strict";
import React, { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { scopeTekst, verborgenTekst } from "../src/zoek";
import { readFileSync } from "node:fs";
import { Zoekbalk, ZoekActief, ZoekFormulier, ZoekLeeg, focusResultaten } from "../src/zoekbalk";

const leeg = renderToStaticMarkup(createElement(ZoekLeeg, { query: "niets", onWis: () => {} }));
assert.match(leeg, /Niets gevonden voor “niets”/);
assert.match(leeg, /Wis zoekopdracht/);
assert.match(renderToStaticMarkup(createElement(ZoekLeeg, { query: "C++", onWis: () => {} })), /Niets gevonden voor “C\+\+”/);
for (const query of ["!!!", "😀", "\u200b", "\u200c", "\u200d", "\ufeff", "\u2060", " \u200b\ufeff "]) {
  const melding = renderToStaticMarkup(createElement(ZoekLeeg, { query, onWis: () => {} }));
  const balk = renderToStaticMarkup(createElement(Zoekbalk, { query, onChange: () => {}, aantal: 0, invoer: createRef<HTMLInputElement>() }));
  assert.match(melding, /Voer letters of cijfers in om te zoeken/);
  assert.match(balk, /aria-live="polite">Voer letters of cijfers in om te zoeken/);
  assert.doesNotMatch(balk, /resultaten?/);
}
for (const query of ["", " ", "\t", "\u00a0", "café"]) {
  const balk = renderToStaticMarkup(createElement(Zoekbalk, { query, onChange: () => {}, aantal: 1, invoer: createRef<HTMLInputElement>() }));
  assert.doesNotMatch(balk, /Voer letters of cijfers in om te zoeken/);
}
for (const aantal of [0, 1, 2]) {
  // Een nieuwe mount simuleert terugkeer uit een bericht met behouden zoekterm.
  const balk = renderToStaticMarkup(createElement(Zoekbalk, { query: "tekst", onChange: () => {}, aantal, invoer: createRef<HTMLInputElement>() }));
  assert.match(balk, /aria-expanded="true"/);
  assert.match(balk, /value="tekst"/);
  const verwijzing = /aria-controls="([^"]+)"/.exec(balk)?.[1];
  assert.ok(verwijzing);
  assert.ok(balk.includes(`<form id="${verwijzing}"`));
  assert.ok(balk.includes(`aria-live="polite"></span>`));
}
// Zoekscope (#613): zichtbaar, gekoppeld aan het veld, en filters wissen vanuit de zoekinterface.
{
  let gewist = 0;
  const scope = { tekst: scopeTekst({ rubriek: "Home", zonderPolitiek: true, tijd: "Vandaag", bronnenUit: 3 }), verborgen: 2, wisFilters: () => { gewist++; } };
  assert.equal(scope.tekst, "Zoekt in Home (zonder Politiek) · Vandaag · 3 bronnen uit");
  const balk = renderToStaticMarkup(createElement(Zoekbalk, { query: "tekst", onChange: () => {}, aantal: 0, invoer: createRef<HTMLInputElement>(), scope }));
  assert.match(balk, /aria-describedby="zoek-scope"/);
  assert.match(balk, /id="zoek-scope"[\s\S]*Tip: zet een minteken voor een woord om het uit te sluiten/);
  assert.match(balk, /id="zoek-scope"[^>]*><span>Zoekt in Home \(zonder Politiek\) · Vandaag · 3 bronnen uit · 2 treffers verborgen door filters<\/span><button[^>]*>Wis filters<\/button>/);
  const zonder = renderToStaticMarkup(createElement(Zoekbalk, { query: "", onChange: () => {}, aantal: 0, invoer: createRef<HTMLInputElement>(), scope: { tekst: scope.tekst, verborgen: 0 } }));
  assert.doesNotMatch(zonder, /Wis filters|verborgen/);
  const leegMet = renderToStaticMarkup(createElement(ZoekLeeg, { query: "niets", onWis: () => {}, verborgen: 1, onWisFilters: scope.wisFilters }));
  assert.match(leegMet, /Niets gevonden voor “niets” · 1 treffer verborgen door filters/);
  assert.match(leegMet, /Wis filters en zoek opnieuw/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ZoekLeeg, { query: "niets", onWis: () => {} })), /verborgen|Wis filters/);
  assert.equal(verborgenTekst(1), "1 treffer verborgen door filters");
  assert.equal(scopeTekst({ rubriek: "Sport", zonderPolitiek: false, tijd: "Alles", bronnenUit: 0 }), "Zoekt in Sport · Alles");
  assert.equal(gewist, 0);
}
const geslotenBalk = renderToStaticMarkup(createElement(Zoekbalk, { query: "", onChange: () => {}, aantal: 0, invoer: createRef<HTMLInputElement>() }));
assert.match(geslotenBalk, /aria-expanded="false"/);
assert.match(geslotenBalk, /aria-label="Zoeken"/);
assert.doesNotMatch(geslotenBalk, /aria-controls/);
assert.match(geslotenBalk, /<button type="button" class="zoek-knop"[^>]*><svg[^>]*><use href="#i-search"><\/use><\/svg><\/button>/);
assert.ok(!/>Zoek</.test(geslotenBalk));
// De dispatcher maakt de compositieref beschikbaar zonder browser-DOM.
const dispatcher = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;
const vorige = dispatcher.current;
let ingekortWaarde: unknown = false;
dispatcher.current = { useRef: (waarde: boolean) => ({ current: waarde }), useState: () => [ingekortWaarde, (w: unknown) => { ingekortWaarde = w; }] };
try {
  let gesloten = 0;
  let geblurd = 0;
  const ref = createRef<HTMLInputElement>();
  (ref as { current: unknown }).current = { blur: () => { geblurd++; } };
  const formulier = ZoekFormulier({ query: "東京", onChange: () => {}, sluit: () => { gesloten++; }, invoer: ref });
  const veld = formulier.props.children[0];
  const knop = formulier.props.children[1];
  assert.equal(veld.props["aria-label"], "Zoek in het nieuws");
  const toets = (key: string, isComposing = false, keyCode = 0) => {
    let verhinderd = false;
    veld.props.onKeyDown({ key, nativeEvent: { isComposing, keyCode }, preventDefault() { verhinderd = true; }, stopPropagation() {} });
    return verhinderd;
  };
  veld.props.onCompositionStart();
  assert.equal(toets("Enter"), true);
  formulier.props.onSubmit({ preventDefault() {} });
  assert.equal(geblurd, 0);
  veld.props.onCompositionEnd();
  assert.equal(toets("Enter", false, 229), true);
  assert.equal(toets("Enter", true), true);
  assert.equal(toets("Enter"), false);
  formulier.props.onSubmit({ preventDefault() {} });
  assert.equal(geblurd, 0);
  const venster = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { matchMedia: () => ({ matches: true }) } });
  try {
    veld.props.onCompositionStart();
    formulier.props.onSubmit({ preventDefault() {} });
    assert.equal(geblurd, 0);
    veld.props.onCompositionEnd();
    formulier.props.onSubmit({ preventDefault() {} });
    assert.equal(geblurd, 1);
  } finally {
    if (venster) Object.defineProperty(globalThis, "window", venster);
    else Reflect.deleteProperty(globalThis, "window");
  }
  veld.props.onCompositionStart();
  veld.props.onBlur();
  assert.equal(toets("Enter"), false);
  assert.equal(toets("Escape"), true);
  knop.props.onClick();
  assert.equal(gesloten, 2);
  // Melding alleen bij echt afkappen (#1051): 199 tekens + emoji wordt ingekort, exact 200 niet.
  const meldingBij = (invoerTekst: string) => {
    ingekortWaarde = false;
    let doorgegeven = "";
    const f = ZoekFormulier({ query: "", onChange: (q) => { doorgegeven = q; }, sluit: () => {}, invoer: ref });
    f.props.children[0].props.onChange({ target: { value: invoerTekst } });
    const na = ZoekFormulier({ query: doorgegeven, onChange: () => {}, sluit: () => {}, invoer: ref });
    return na.props.children[2].props.children;
  };
  assert.match(meldingBij("a".repeat(199) + "😀" + "bc"), /ingekort tot 200/);
  assert.equal(meldingBij("a".repeat(200)), "");
  assert.match(meldingBij("a".repeat(250)), /ingekort tot 200/);
} finally {
  dispatcher.current = vorige;
}
// Link naar resultaten (#1014): alleen bij een zoekbare term en minstens één resultaat.
{
  const html = (query: string, aantal: number) => renderToStaticMarkup(createElement(ZoekFormulier, { query, onChange: () => {}, sluit: () => {}, invoer: createRef<HTMLInputElement>(), aantal }));
  assert.match(html("fiets", 3), /<a href="#zoek-resultaten"[^>]*>Ga naar resultaten \(3\)<\/a>/);
  assert.ok(!html("fiets", 0).includes("Ga naar resultaten"));
  assert.ok(!html("", 3).includes("Ga naar resultaten"));
}
// Echte focusbestemming (#1014): eerste kaartlink, nooit .nc-head; zonder kaart het gebied zelf.
{
  const gefocust: string[] = [];
  const el = (naam: string, kinderen: Record<string, unknown> = {}) => ({ focus: () => { gefocust.push(naam); }, querySelector: (s: string) => (kinderen[s] ?? null) as never });
  const link = el("link");
  const kaart = el("kaart", { "a[href]": link });
  focusResultaten({ getElementById: (id) => id === "zoek-resultaten" ? el("gebied", { ".nc": kaart, ".nc-head a[href]": el("weer") }) : null });
  assert.deepEqual(gefocust, ["link"]);
  gefocust.length = 0;
  focusResultaten({ getElementById: () => el("gebied") });
  assert.deepEqual(gefocust, ["gebied"]);
  focusResultaten({ getElementById: () => null });
}
// De veldkeuze heeft een toegankelijk label en toont de geselecteerde modus.
{
  const html = (alleenKoppen: boolean) => renderToStaticMarkup(createElement(ZoekFormulier, { query: "cafe", onChange: () => {}, sluit: () => {}, invoer: createRef<HTMLInputElement>(), alleenKoppen, onAlleenKoppen: () => {} }));
  assert.match(html(false), /Zoeken in <select[^>]*><option value="alles" selected="">Alle velden<\/option>/);
  assert.match(html(true), /<option value="koppen" selected="">Alleen koppen<\/option>/);
}
console.log("zoekbalk: tests geslaagd");
// Actieve zoekopdracht in de filmpjesweergave (#1317).
{
  const { ZoekActief } = await import("../src/zoekbalk");
  const actief = renderToStaticMarkup(createElement(ZoekActief, { query: "wolf", onWis: () => {} }));
  assert.match(actief, /Zoekopdracht “wolf” staat nog aan voor het nieuws; filmpjes worden niet gefilterd/);
  assert.match(actief, /<button type="button" class="textbtn">Wis zoekopdracht<\/button>/);
  for (const q of ["", "  ", "!!!"]) assert.equal(renderToStaticMarkup(createElement(ZoekActief, { query: q, onWis: () => {} })), "");
  let gewist = 0;
  const el = ZoekActief({ query: "wolf", onWis: () => { gewist++; } }) as any;
  el.props.children[1].props.onClick();
  assert.equal(gewist, 1);
}
// #1317: op touch bedekt de feed het overzicht; de melding staat dan in de feed zelf (Filmpjes én Dumpert).
{
  const feed = readFileSync("src/feed.tsx", "utf8");
  const video = readFileSync("src/video.tsx", "utf8");
  const app = readFileSync("src/App.tsx", "utf8");
  assert.match(feed, /\{zoek\}\s*<\/div>\s*<\/div>\s*<div className="feed-nav"/);
  assert.match(video, /<Feed[^>]*\n(?:[^\n]*\n)*?\s*zoek=\{zoek\}/);
  assert.match(app, /zoek=\{<ZoekActief query=\{zoekterm\} onWis=\{\(\) => wijzigZoekterm\(""\)\} klasse="feed-zoek" \/>\}/);
  const html = renderToStaticMarkup(createElement(ZoekActief, { query: "tekst", onWis: () => {}, klasse: "feed-zoek" }));
  assert.match(html, /class="feed-zoek"[^>]*role="status"[\s\S]*Wis zoekopdracht/);
  assert.equal(renderToStaticMarkup(createElement(ZoekActief, { query: " ", onWis: () => {}, klasse: "feed-zoek" })), "");
}

// Bronkeuze (#1364): lijst, wisknop, melding bij uitgezette bron en lege uitkomst.
{
  const bron = { opties: [{ sleutel: "nl|nos", label: "NOS", aantal: 3 }], gekozen: "nl|nos", label: "NOS", onKies: () => {} };
  const balk = renderToStaticMarkup(createElement(Zoekbalk, { query: "x", onChange: () => {}, aantal: 0, invoer: createRef<HTMLInputElement>(), scope: { tekst: "Zoekt in Home", verborgen: 0, bron } }));
  assert.match(balk, /<option value="">Alle bronnen<\/option><option value="nl\|nos" selected="">NOS \(3\)<\/option>/);
  assert.match(balk, /Wis bronkeuze/);
  const uit = renderToStaticMarkup(createElement(Zoekbalk, { query: "x", onChange: () => {}, aantal: 2, invoer: createRef<HTMLInputElement>(), scope: { tekst: "Zoekt in Home", verborgen: 0, bron: { ...bron, gekozen: "", label: undefined, gewist: "NOS" } } }));
  assert.match(uit, /Bron NOS is uitgezet; er wordt nu in alle bronnen gezocht/);
  assert.doesNotMatch(uit, /Wis bronkeuze/);
  const leegBron = renderToStaticMarkup(createElement(ZoekLeeg, { query: "x", bron: "NOS", onWisBron: () => {}, onWis: () => {} }));
  assert.match(leegBron, /Niets gevonden voor “x” in bron NOS/);
  assert.match(leegBron, /Wis bronkeuze en zoek opnieuw/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ZoekLeeg, { query: "x", onWis: () => {} })), /in bron/);
}

// Hele woorden (#1362): toegankelijke checkbox, standaard uit, zichtbaar in de melding zolang aan.
{
  const balk = (heleWoorden: boolean) => renderToStaticMarkup(createElement(Zoekbalk, { query: "kat", onChange: () => {}, aantal: 2, invoer: createRef<HTMLInputElement>(), heleWoorden, onHeleWoorden: () => {} }));
  assert.match(balk(false), /<label[^>]*><input type="checkbox"\/> Alleen hele woorden<\/label>/);
  assert.match(balk(true), /<input type="checkbox" checked=""\/> Alleen hele woorden/);
  assert.doesNotMatch(balk(false), /hele woorden<\/span>|· hele woorden/);
  assert.match(balk(true), /2 resultaten · alle zoektermen · hele woorden/);
}
