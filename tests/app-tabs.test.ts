import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { Tabs } from "../src/app-tabs";
import type { Data, Item } from "../src/types";


const data = { items: [{ cat: "nl" }, { cat: "tech" }] as Item[] } as Data;
const tabs = (view: "alles" | "nl" | "sport") => renderToStaticMarkup(createElement(Tabs, { data, view, onChange: () => {} }));
const html = tabs("nl");
assert.match(html, /<nav class="tabs horizontaal" aria-label="Rubrieken">/);
assert.match(html, /role="tablist" aria-label="Rubrieken"/);
assert.match(html, /id="rubriek-tab-nl"[^>]*aria-controls="rubriek-paneel" aria-selected="true" tabindex="0"/);
assert.match(html, /id="rubriek-tab-alles"[^>]*aria-selected="false" tabindex="-1"/);
assert.match(html, /id="rubriek-tab-nl"[^>]*>Nederland<\/button>/);
assert.match(html, /id="rubriek-tab-tech"[^>]*>Tech &amp; AI<\/button>/);
assert.match(html, /id="rubriek-tab-filmpjes" data-video-tab=""/);
assert.doesNotMatch(html, /rubriek-tab-dumpert/);
assert.doesNotMatch(html, /id="rubriek-tab-sport"/);
assert.match(tabs("sport"), /id="rubriek-tab-sport"[^>]*aria-selected="true"/);

// Bewaard (#1667): niets gemarkeerd, wel nog precies één tabstop.
const geen = renderToStaticMarkup(createElement(Tabs, { data, view: "alles", geen: true, onChange: () => {} }));
assert.doesNotMatch(geen, /aria-selected="true"/);
assert.equal(geen.match(/tabindex="0"/g)?.length, 1);
