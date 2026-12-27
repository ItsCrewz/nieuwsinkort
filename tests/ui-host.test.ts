import assert from "node:assert/strict";
import { host } from "../src/ui";
import { GroupToggle, Switch } from "../src/ui";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { BionicText } from "../src/ui";

assert.equal(host("https://voorbeeld.nl/artikel?bron=test"), "voorbeeld.nl");
assert.equal(host("https://www.voorbeeld.nl/artikel"), "voorbeeld.nl");
assert.equal(host("https://nieuws.voorbeeld.nl/artikel"), "nieuws.voorbeeld.nl");
assert.equal(host("https://www.nieuws.voorbeeld.nl/artikel"), "nieuws.voorbeeld.nl");
assert.equal(host("geen geldige url"), "geen geldige url");
assert.equal(host("/artikel/123"), "/artikel/123");
console.log("host: URL-tests geslaagd");

// ---- samengevoegd uit tests/regressie/938-groepsstatus-a11y.test.ts (eigen scope) ----
{
// Groepsbediening: geldige ARIA-status voor aan, uit en gedeeltelijk; Switch blijft strikt aan/uit.
const label = "Alle bronnen in Nederland";
const calls: boolean[] = [];
for (const [c, aria, kl, na] of [[true, true, "sw on", false], [false, false, "sw ", true], ["mixed", "mixed", "sw mixed", true]] as const) {
  const el: any = GroupToggle({ checked: c, label, onChange: (v) => calls.push(v) });
  assert.equal(el.type, "button");
  assert.equal(el.props.role, "checkbox");
  assert.equal(el.props["aria-checked"], aria);
  assert.equal(el.props["aria-label"], label);
  assert.equal(el.props.className, kl);
  el.props.onClick();
  assert.equal(calls.at(-1), na);
}
for (const c of [true, false]) {
  const el: any = Switch({ checked: c, label: "A", onChange: () => {} });
  assert.equal(el.props.role, "switch");
  assert.equal(el.props["aria-checked"], c);
  assert.notEqual(el.props["aria-checked"], "mixed");
}
console.log("938 groepsstatus a11y: tests geslaagd");
}

// ---- samengevoegd uit tests/regressie/focus-unicode-842.test.ts (eigen scope) ----
{
for (const [tekst, verwacht] of [
  ["𐐀bc", "<b>𐐀</b>bc"],
  ["e\u0301ten", "<b>e\u0301t</b>en"],
  ["Het Nederlandse nieuws", "<b>H</b>et <b>Neder</b>landse <b>nie</b>uws"],
]) {
  const render = (on: boolean) => renderToStaticMarkup(createElement(BionicText, { text: tekst, on }));
  assert.equal(render(true), verwacht);
  assert.equal(render(true).replace(/<\/?b>/g, ""), tekst);
  assert.equal(render(false), tekst);
}
}
