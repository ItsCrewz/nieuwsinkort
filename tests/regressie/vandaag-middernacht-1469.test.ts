import assert from "node:assert/strict";
import { berekenBody } from "../../src/dagdata";
import { midnight } from "../../src/tijd";

const origineel = Date.now;
try {
  for (const datum of ["2026-03-29T12:00:00Z", "2026-10-25T12:00:00Z", "2026-12-03T12:00:00Z"]) {
    const nu = Date.parse(datum), begin = midnight(nu);
    Date.now = () => nu;
    const items = Array.from({ length: 160 }, (_, i) => ({ kop: `Bericht ${i}`, ai: `Korte samenvatting bij bericht ${i}.`, t: begin + i * 1000, bronnen: [{ href: `https://voorbeeld.test/${i}` }] }));
    items.push({ kop: "Bericht gisteren", ai: "Korte samenvatting van gisteren.", t: begin - 1, bronnen: [{ href: "https://voorbeeld.test/gisteren" }] });
    const out = JSON.parse(await berekenBody(null, { gegenereerd: datum, items }, null, nu));
    assert.equal(out.items.length, 160);
    assert.ok(out.items.some((i: any) => i.t === begin));
    assert.ok(out.items.every((i: any) => i.t >= begin));
  }
} finally { Date.now = origineel; }
console.log("✓ Vandaag bewaart alle berichten vanaf Amsterdamse middernacht, ook bij klokwisselingen");
