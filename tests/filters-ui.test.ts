import assert from "node:assert/strict";
import React from "react";
import { FilterBalk, STANDAARD, useFilters, volgOpslag, type Filters } from "../src/filters";
import { FilterBlad } from "../src/filters-blad";
import type { Item } from "../src/types";

const g = globalThis as any;
const opslag = new Map<string, string>();
const store = { getItem: (k: string) => opslag.get(k) ?? null, setItem: (k: string, v: string) => opslag.set(k, v) };
g.localStorage = store;
g.sessionStorage = store;
const venster = new EventTarget() as any;
venster.matchMedia = () => ({ matches: true });
g.window = venster;
g.document = Object.assign(new EventTarget(), { body: { nodeType: 1 }, activeElement: { focus() {} }, visibilityState: "hidden" });
const dispatcher = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;
let effect: (() => void | (() => void)) | undefined;
const updaters: ((o: Filters) => Filters)[] = [];
dispatcher.current = {
  useState: (v: any) => [typeof v === "function" ? v() : v, (fn: any) => { if (typeof fn === "function") { updaters.push(fn); fn(STANDAARD); } }],
  useRef: (v: any) => ({ current: v }),
  useCallback: (fn: any) => fn,
  useMemo: (fn: any) => fn(),
  useEffect: (fn: any) => { effect = fn; },
};
opslag.set("nieuwsinkort-filters", JSON.stringify({ tijd: "1u", cats: null, regio: null }));
opslag.set("nieuwsinkort-laatste-bezoek", "123");
function TestFilters() { return useFilters(); }
const hook = TestFilters();
assert.equal(hook.f.tijd, "1u");
assert.deepEqual(hook.f.cats, []);
assert.equal(hook.vorig, 123);
const echteInterval = g.setInterval, echteClear = g.clearInterval, echteNu = Date.now;
let tik: (() => void) | undefined, ms = 0, gewist: unknown;
g.setInterval = (fn: () => void, t: number) => { tik = fn; ms = t; return 42; };
g.clearInterval = (id: unknown) => { gewist = id; };
let nu = 5_000_000;
Date.now = () => nu;
const opruimen = effect!();
g.setInterval = echteInterval;
assert.equal(ms, 60_000);
assert.equal(opslag.get("nieuwsinkort-laatste-bezoek"), "5000000");
nu += 60_000;
tik!(); // tabblad verborgen: geen schrijfactie
assert.equal(opslag.get("nieuwsinkort-laatste-bezoek"), "5000000");
g.document.visibilityState = "visible";
tik!();
assert.equal(opslag.get("nieuwsinkort-laatste-bezoek"), String(nu));
assert.equal(hook.vorig, 123); // sessiereferentie blijft vast
g.document.visibilityState = "hidden";
const voorWissel = opslag.get("nieuwsinkort-laatste-bezoek");
nu += 30_000;
g.document.dispatchEvent(new Event("visibilitychange"));
assert.equal(opslag.get("nieuwsinkort-laatste-bezoek"), voorWissel, "tabwissel schrijft geen bezoektijd");
venster.dispatchEvent(new Event("pagehide"));
assert.equal(opslag.get("nieuwsinkort-laatste-bezoek"), voorWissel, "pagehide van een verborgen tab schrijft niets");
g.document.visibilityState = "visible";
venster.dispatchEvent(new Event("pagehide"));
assert.equal(opslag.get("nieuwsinkort-laatste-bezoek"), String(nu), "pagehide van een zichtbare tab sluit het bezoek af");
Date.now = echteNu;
hook.set({ video: true });
assert.equal(JSON.parse(opslag.get("nieuwsinkort-filters")!).video, true);
hook.reset();
assert.deepEqual(JSON.parse(opslag.get("nieuwsinkort-filters")!), STANDAARD);
if (typeof opruimen === "function") opruimen();
g.clearInterval = echteClear;
assert.equal(gewist, 42);

// Synchronisatie tussen tabbladen (#1062): storage-events uit andere tabbladen, nooit terugschrijven.
{
  const ontvangen: Filters[] = [];
  const stop = volgOpslag((f) => ontvangen.push(f));
  const stuur = (key: string | null) => venster.dispatchEvent(Object.assign(new Event("storage"), { key }));
  const schrijfsels: string[] = [];
  const echteSet = store.setItem;
  store.setItem = (k: string, v: string) => { schrijfsels.push(k); return echteSet(k, v); };
  opslag.set("nieuwsinkort-filters", JSON.stringify({ tijd: "1u", cats: ["sport"], video: true }));
  stuur("nieuwsinkort-filters");
  assert.equal(ontvangen.length, 1);
  assert.equal(ontvangen[0].video, true);
  assert.deepEqual(ontvangen[0].cats, ["sport"]);
  stuur("iets-anders");
  assert.equal(ontvangen.length, 1); // andere sleutel negeren
  opslag.delete("nieuwsinkort-filters");
  stuur(null); // localStorage.clear() elders
  assert.equal(ontvangen.length, 2);
  assert.deepEqual(ontvangen[1], STANDAARD);
  opslag.set("nieuwsinkort-filters", "{kapot");
  stuur("nieuwsinkort-filters");
  assert.deepEqual(ontvangen[2], STANDAARD); // kapotte JSON
  const echteGet = store.getItem;
  store.getItem = () => { throw new Error("geblokkeerd"); };
  stuur("nieuwsinkort-filters");
  assert.deepEqual(ontvangen[3], STANDAARD); // geblokkeerde opslag
  store.getItem = echteGet;
  assert.deepEqual(schrijfsels, []); // geen terugschrijflus
  store.setItem = echteSet;
  stop();
  stuur("nieuwsinkort-filters");
  assert.equal(ontvangen.length, 4); // opgeruimd
  const echteAdd = venster.addEventListener;
  venster.addEventListener = () => { throw new Error("geen events"); };
  assert.doesNotThrow(() => volgOpslag(() => {})());
  venster.addEventListener = echteAdd;
}

// Race (#1062): opslag verandert tussen render en effect, zonder storage-event; de effect leest opnieuw.
{
  opslag.set("nieuwsinkort-filters", JSON.stringify({ tijd: "1u", cats: null, regio: null }));
  const raceHook = TestFilters();
  opslag.set("nieuwsinkort-filters", JSON.stringify({ tijd: "3u", cats: ["sport"], video: true })); // ander tabblad, vóór de effect
  const schrijfsels: string[] = [];
  const echteSet = store.setItem;
  store.setItem = (k: string, v: string) => { schrijfsels.push(k); return echteSet(k, v); };
  updaters.length = 0;
  const echteInt = g.setInterval, echteCl = g.clearInterval;
  g.setInterval = () => 1;
  g.clearInterval = () => {};
  const stopEffect = effect!();
  g.setInterval = echteInt;
  g.clearInterval = echteCl;
  assert.equal(updaters.length, 1);
  const nieuw = updaters[0](raceHook.f);
  assert.equal(nieuw.tijd, "3u");
  assert.equal(nieuw.video, true);
  assert.deepEqual(nieuw.cats, ["sport"]);
  assert.equal(updaters[0](nieuw), nieuw); // gelijke inhoud: zelfde referentie, geen extra render
  assert.equal(schrijfsels.filter((k) => k === "nieuwsinkort-filters").length, 0); // niet teruggeschreven
  store.setItem = echteSet;
  if (typeof stopEffect === "function") stopEffect();
}

function vind(n: any, pred: (n: any) => boolean): any[] {
  if (!n || typeof n !== "object") return [];
  return [...(pred(n) ? [n] : []), ...React.Children.toArray(n.children ?? n.props?.children).flatMap((x) => vind(x, pred))];
}
function tekst(n: any): string {
  return typeof n === "string" || typeof n === "number" ? String(n) : !n ? "" : React.Children.toArray(n.children ?? n.props?.children).map(tekst).join("");
}
const item: Item = { kop: "Haarlem", tijd: "", cat: "haarlem", ai: "", samenvatting: "", punten: [], bronnen: [{ site: "NOS", href: "https://nos.nl/video/1" }, { site: "RTL", href: "https://rtl.nl/1" }] };
const wijzigingen: Partial<Filters>[] = [];
let gesloten = 0, resets = 0;
const u = { items: [item], tijd: "vandaag" as const, auto: true, per: { sinds: 1, vandaag: 1, "1u": 1, "3u": 1, alles: 1 }, nieuwSinds: 1 };
const props = { f: STANDAARD, set: (p: Partial<Filters>) => wijzigingen.push(p), reset: () => resets++, u, bron: [item], catBron: [item], vorig: 123, alles: true, onClose: () => gesloten++ };
const blad = FilterBlad(props) as any;
const dubbel = { ...item, bronnen: [item.bronnen[0], item.bronnen[0]] };
const leeg = { ...item, bronnen: [item.bronnen[0], { site: "", href: "" }] };
const telBlad = FilterBlad({ ...props, bron: [item, dubbel, leeg, { ...item, bronnen: [] }] }) as any;
assert.equal(vind(telBlad, (n) => typeof n.type === "function" && n.type.name === "Chip" && tekst(n) === "Uit meerdere bronnen")[0].props.n, 1);
const chips = vind(blad, (n) => typeof n.type === "function" && n.type.name === "Chip");
for (const label of ["Laatste uur", "Haarlem", "Met video", "Uit meerdere bronnen", "Oudste eerst"]) {
  const chip = chips.find((n) => tekst(n).includes(label));
  assert.ok(chip, label);
  chip.props.onClick();
}
assert.deepEqual(wijzigingen, [{ tijd: "1u" }, { cats: ["haarlem"] }, { video: true }, { samen: true }, { sort: "oud", sortGekozen: true }]);
const regio = chips.filter((n) => tekst(n) === "Haarlem")[1];
regio.props.onClick();
assert.deepEqual(wijzigingen.at(-1), { regio: ["haarlem"] });
const knoppen = vind(blad, (n) => n.type === "button");
knoppen.find((n) => tekst(n) === "Standaard").props.onClick();
assert.equal(resets, 1);
knoppen.find((n) => n.props.className === "scrim").props.onClick();
assert.equal(gesloten, 1);
const videoBlad = FilterBlad({ ...props, video: true, vorig: 0, u: null }) as any;
assert.doesNotMatch(tekst(videoBlad), /Rubriek|Regio|Sinds je laatste bezoek/);
let geopend = 0;
const balk = FilterBalk({ u, f: { ...STANDAARD, video: true }, alles: true, onOpen: () => geopend++ });
assert.match(tekst(balk), /Vandaag1\+1 filter/);
vind(balk, (n) => n.type === "button")[0].props.onClick();
assert.equal(geopend, 1);
assert.match(tekst(FilterBalk({ u: null, f: STANDAARD, alles: false, onOpen() {} })), /Tijd: automatisch/);
dispatcher.current = null;
console.log("filterblad en opgeslagen keuzes: geslaagd");
