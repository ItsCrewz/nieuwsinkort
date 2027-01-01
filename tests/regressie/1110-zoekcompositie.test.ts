import assert from "node:assert/strict";
import React, { createRef } from "react";
import { ZoekFormulier } from "../../src/zoekbalk";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { Zoekbalk } from "../../src/zoekbalk";
import { naarResultaat, navTekst } from "../../src/zoek-extra";

// Japanse zoektekst blijft behouden wanneer Escape de IME-kandidaat annuleert.
const dispatcher = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;
const vorige = dispatcher.current;
dispatcher.current = { useRef: (waarde: boolean) => ({ current: waarde }), useState: () => [false, () => {}] };
try {
  let query = "東京";
  let gesloten = 0;
  const formulier = ZoekFormulier({ query, onChange: (tekst) => { query = tekst; }, sluit: () => { gesloten++; query = ""; }, invoer: createRef<HTMLInputElement>() });
  const veld = formulier.props.children[0];
  const escape = (isComposing = false, keyCode = 0) => {
    let verhinderd = false;
    let gestopt = false;
    veld.props.onKeyDown({ key: "Escape", nativeEvent: { isComposing, keyCode }, preventDefault() { verhinderd = true; }, stopPropagation() { gestopt = true; } });
    return { verhinderd, gestopt };
  };
  veld.props.onCompositionStart();
  assert.deepEqual(escape(), { verhinderd: false, gestopt: true });
  assert.equal(query, "東京");
  assert.equal(gesloten, 0);
  veld.props.onCompositionEnd();
  assert.deepEqual(escape(true), { verhinderd: false, gestopt: true });
  assert.deepEqual(escape(false, 229), { verhinderd: false, gestopt: true });
  assert.equal(gesloten, 0);
  veld.props.onChange({ target: { value: "東京 nieuws" } });
  assert.equal(query, "東京 nieuws");
  assert.deepEqual(escape(), { verhinderd: true, gestopt: true });
  assert.equal(gesloten, 1);
  assert.equal(query, "");
} finally {
  dispatcher.current = vorige;
}

// ---- samengevoegd uit tests/regressie/1337-terug-naar-zoekveld.test.ts (eigen scope) ----
{
const artikelen = JSON.parse(readFileSync("tests/fixtures/wolf-bram-feeds.json", "utf8")) as { t: string }[];
const term = artikelen[0].t.split(" ")[0];
const ref = createRef<HTMLInputElement>();
const props = { query: term, aantal: artikelen.length, invoer: ref, onChange: () => {} };
const html = renderToStaticMarkup(React.createElement(Zoekbalk, props));
assert.match(html, /<button type="button" class="zoek-terug">Terug naar zoekveld<\/button>/);
assert.match(html, /aria-label="Zoeken"/);
assert.match(html, /aria-controls=/);
assert.doesNotMatch(renderToStaticMarkup(React.createElement(Zoekbalk, { ...props, query: "" })), /Terug naar zoekveld/);
}

// ---- samengevoegd uit tests/regressie/1342-zoekresultaat-navigatie.test.ts (eigen scope) ----
{
const gefocust: string[] = [];
const maakKaart = (naam: string, link: boolean) => {
  const k = { scroll: 0, querySelector: () => (link && k.scroll >= 0 ? { focus: () => { gefocust.push(naam); } } : null), scrollIntoView: () => { k.scroll++; link = true; } };
  return k;
};
const kaarten = [maakKaart("a", true), maakKaart("b", true), maakKaart("c", false)];
const doc = { getElementById: (id: string) => (id === "zoek-resultaten" ? { querySelectorAll: () => kaarten } : null) };
let wachtend: (() => void) | null = null;
const wacht = (f: () => void) => { wachtend = f; };

assert.equal(naarResultaat(doc, 1, wacht), true);
assert.deepEqual(gefocust, ["b"]);
// kaart buiten het venster: eerst scrollen, dan opnieuw proberen
assert.equal(naarResultaat(doc, 2, wacht), false);
assert.ok(wachtend);
(wachtend as () => void)();
assert.deepEqual(gefocust, ["b", "c"]);
assert.equal(naarResultaat(doc, 9, wacht), false);
assert.equal(navTekst(2, 10), "Resultaat 3 van 10");
assert.equal(navTekst(0, 10, "eerste"), "Eerste resultaat");
assert.equal(navTekst(9, 10, "laatste"), "Laatste resultaat");
console.log("1342 zoekresultaat-navigatie: tests geslaagd");
}
