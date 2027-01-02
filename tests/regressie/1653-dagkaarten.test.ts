// #1653: gepubliceerde kaarten verdwenen zodra ze uit hun bronfeed vielen. Echte publicatie van 29-12 (11:30 en 17:45).
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dagkaarten } from "../../worker/src/dagkaarten";
import { meetVandaag, type VandaagHistorie } from "../../src/vandaagmeting";
import { magPubliceren } from "../../src/publicatie";
import { normLink } from "../../worker/src/cluster";
import type { RunCtx } from "../../worker/src/run-ctx";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });
const lees = (u: string) => JSON.parse(readFileSync(`tests/fixtures/1616/respons-2912-${u}.json`, "utf8"));
const ochtend = lees("1130"), middag = lees("1745");
const kopie = <T>(x: T): T => structuredClone(x);

function ctx(opties: { items?: any[]; vorig?: any; entries?: any[]; bronnen?: string[]; meer?: unknown } = {}) {
  const vorig = opties.vorig ?? kopie(ochtend);
  const namen = opties.bronnen ?? [...new Set<string>(vorig.items.flatMap((i: any) => i.bronnen.map((b: any) => b.site)))];
  return {
    A: { iso: "2026-12-29" }, vorigUur: vorig, items: opties.items ?? kopie(middag.items), statItems: [], shown: [], clusters: [], st: {},
    srcFeeds: namen.map((naam, n) => ({ s: { naam }, urls: n ? [] : ["feed"] })), R: new Map([["feed", { entries: opties.entries ?? [] }]]),
    meer: {}, meerKeys: [], env: { NIEUWS: { get: async () => opties.meer ?? null } },
  } as unknown as RunCtx;
}
const heeft = (c: RunCtx, id: string) => c.items.some((i) => i.id === id);
const reden = (c: RunCtx, id: string) => c.dagVervangen?.find((v) => v.id === id)?.reden;
const ruil = () => kopie(ochtend.items.find((i: any) => i.id === "ddqe0nge"));
const vorigMet = (...items: any[]) => ({ gegenereerd: ochtend.gegenereerd, items });

test("kaarten die uit de feed vielen komen terug; elk verlies heeft een reden", async () => {
  const c = ctx();
  await dagkaarten(c);
  for (const id of ["ddqe0nge", "7qcp9j8e", "0iw27jcf"]) assert.ok(heeft(c, id), id);
  assert.equal(new Set(c.items.map((i) => i.id)).size, c.items.length, "geen dubbele id's");
  const links = c.items.flatMap((i) => [...new Set<string>(i.bronnen.map((b: any) => normLink(b.href)))]);
  const oudeLinks = new Set(middag.items.flatMap((i: any) => i.bronnen.map((b: any) => normLink(b.href))));
  for (const i of c.items.filter((k) => !middag.items.some((m: any) => m.id === k.id)))
    for (const b of i.bronnen) assert.ok(!oudeLinks.has(normLink(b.href)) && links.filter((l) => l === normLink(b.href)).length === 1, `link dubbel: ${b.href}`);
  // puzzels en promotie vallen onder de bestaande publicatieregels
  for (const i of ochtend.items.filter((k: any) => k.geverifieerd && !k.alleenLink && magPubliceren(k))) assert.ok(heeft(c, i.id) || reden(c, i.id), `onverklaard: ${i.id}`);
  // dezelfde gebeurtenis onder een andere id of kop komt niet nog eens terug
  for (const id of ["3baon39m", "cgxbnhiw", "0jkcp39h", "1mwf77q7"]) { assert.ok(!heeft(c, id), id); assert.match(reden(c, id)!, /andere kaart/); }
  assert.deepEqual(c.items.map((i) => i.t), c.items.map((i) => i.t).sort((a, b) => b - a));
});

test("een tweede run houdt de teruggezette kaarten en redenen vast", async () => {
  const eerste = ctx();
  await dagkaarten(eerste);
  const tweede = ctx({ vorig: { gegenereerd: middag.gegenereerd, items: kopie(eerste.items), dagVervangen: eerste.dagVervangen } });
  await dagkaarten(tweede);
  assert.deepEqual(new Set(tweede.items.map((i) => i.id)), new Set(eerste.items.map((i) => i.id)));
  assert.deepEqual(tweede.dagVervangen, eerste.dagVervangen);
});

test("gewijzigde of ingetrokken bron, verwijderde bron en gisteren komen niet terug", async () => {
  const k = ruil();
  k.bronnen = [{ ...k.bronnen[0], ft: "Oude kop", fd: "Oude tekst" }];
  const entry = (t: string, s: string) => ({ l: k.bronnen[0].href, t, s });
  const proef = async (o: Parameters<typeof ctx>[0]) => { const c = ctx({ items: [], ...o }); await dagkaarten(c); return heeft(c, k.id); };
  const vorig = () => vorigMet(kopie(k));
  assert.equal(await proef({ vorig: vorig() }), true, "uit de feed");
  assert.equal(await proef({ vorig: vorig(), entries: [entry("Oude kop", "Oude tekst")] }), true, "ongewijzigd onder het feedmaximum");
  assert.equal(await proef({ vorig: vorig(), entries: [entry("Rectificatie", "Oude tekst")] }), false);
  assert.equal(await proef({ vorig: vorig(), entries: [entry("Oude kop", "Aangevulde tekst")] }), false);
  assert.equal(await proef({ vorig: vorigMet({ ...k, ingetrokken: true }) }), false);
  assert.equal(await proef({ vorig: vorig(), bronnen: ["Andere bron"] }), false);
  assert.equal(await proef({ vorig: vorigMet({ ...k, t: k.t - 86400e3 }) }), false);
  assert.equal(await proef({ vorig: { ...vorig(), gegenereerd: "2026-12-28T20:00:00Z" } }), false);
  assert.equal(await proef({ vorig: vorigMet({ ...k, geverifieerd: false }) }), false);
  const afgekeurd = ctx({ items: [], vorig: vorig() });
  afgekeurd.clusters = [{ key: "x", c: [{ href: k.bronnen[0].href }] }] as any;
  afgekeurd.geweigerd = new Set(["x"]);
  await dagkaarten(afgekeurd);
  assert.equal(heeft(afgekeurd, k.id), false);
});

test("Lees verder van een teruggezette kaart blijft bestaan", async () => {
  const k = { ...ruil(), meer: "sleutel" };
  const c = ctx({ items: [], vorig: vorigMet(k), meer: { items: { sleutel: { uitleg: ["a"] } } } });
  await dagkaarten(c);
  assert.deepEqual(c.meerKeys, ["sleutel"]);
  assert.deepEqual(c.meer.sleutel, { uitleg: ["a"] });
  const zonder = ctx({ items: [], vorig: vorigMet(kopie(k)) });
  await dagkaarten(zonder);
  assert.equal(zonder.items[0].meer, undefined);
});

test("het dagrapport verklaart een niet teruggezette kaart met de reden van de Worker", () => {
  const nu = Date.parse("2026-12-29T17:46:00+01:00");
  const weg = kopie(ochtend.items.find((i: any) => i.id === "3baon39m"));
  const uur = { gegenereerd: middag.gegenereerd, items: middag.items, dagVervangen: [{ id: weg.id, reden: "zelfde verhaal staat op een andere kaart", naar: ["2ern5qiu"] }] };
  const historie: VandaagHistorie = [];
  meetVandaag("1130", Date.parse("2026-12-29T11:30:13+01:00"), kopie(ochtend), { uur: null, "data-vooraf": null, statisch: null }, ochtend.items, historie, new Map());
  const m = meetVandaag("1745", nu, { ...kopie(middag), routine_gegenereerd: null }, { uur: JSON.stringify(uur), "data-vooraf": null, statisch: null }, middag.items, historie, new Map(), "uurmerge");
  assert.deepEqual(m.sindsVorige!.respons.verschillen.find((v) => v.id === weg.id)?.soort, "uitgesloten");
  assert.match(m.sindsVorige!.respons.verschillen.find((v) => v.id === weg.id)!.reden, /^Worker: zelfde verhaal/);
});
