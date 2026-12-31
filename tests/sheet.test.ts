import assert from "node:assert/strict";
import React from "react";
import { SourcesSheet, sourceLine } from "../src/sheet";
import { GroupToggle, Switch } from "../src/ui";
import type { SourceGroup } from "../src/sources";

// De component wordt rechtstreeks gerenderd; effecten en timers zijn bestuurbaar.
const g = globalThis as any;
const echteDatum = Date;
const nu = new echteDatum("2026-10-30T12:00:00Z").valueOf();
g.Date = class extends echteDatum {
  constructor(...args: any[]) { super(...(args.length ? args : [nu]) as [any]); }
  static now() { return nu; }
};
const venster = new EventTarget() as EventTarget & { matchMedia: () => { matches: boolean }; setTimeout: (fn: () => void, ms: number) => number; clearTimeout: (id?: number) => void };
let minderBeweging = false;
let timer: { fn: () => void; ms: number } | undefined;
venster.matchMedia = () => ({ matches: minderBeweging });
venster.setTimeout = (fn, ms) => (timer = { fn, ms }, 1);
venster.clearTimeout = () => {};
g.window = venster;
const focus: string[] = [];
const vorig = { focus: () => focus.push("vorig") };
const body = { nodeType: 1, style: { overflow: "auto" } };
g.document = { body, activeElement: vorig };

const intern = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;
let closing = false;
let effect: (() => () => void) | undefined;
const paneel = {};
let refs: any[] = [];
let refIndex = 0;
intern.current = {
  useState: () => [closing, (v: boolean) => { closing = v; }],
  useRef: (initial: unknown) => { const i = refIndex++; return refs[i] ?? (refs[i] = { current: initial === null ? (i === 0 ? paneel : i === 1 ? { focus: () => focus.push("sluiten") } : null) : initial }); },
  useEffect: (fn: () => () => void) => { effect = fn; },
};
const groepen: SourceGroup[] = [{
  id: "nl", label: "Nederland", total: 5, published: 7, onvolledig: true,
  sources: [
    { id: "a", key: "a", naam: "A", count: 2, fromData: false },
    { id: "b", key: "b", naam: "B", count: 0, fromData: false, stat: { vandaag: 0, laatste: "2026-10-30T10:30:00Z", ok: "2026-10-30T11:00:00Z", fout: "fout" } },
    { id: "c", key: "c", naam: "C", count: 1, fromData: false, stat: { vandaag: null, ok: "2026-10-29T10:00:00Z" } },
    { id: "d", key: "d", naam: "D", count: 0, fromData: false, stat: { vandaag: 3 } },
    { id: "e", key: "e", naam: "E", count: 0, fromData: false, stat: { vandaag: 0, laatste: "2026-10-30T10:30:00Z", ok: "2026-10-30T11:00:00Z" } },
    { id: "f", key: "f", naam: "F", count: 0, fromData: false, stat: { vandaag: 0, storing: true } },
  ],
}];
const calls: unknown[] = [];
let gesloten = 0;
const props = { groups: groepen, weer: [{ site: "KNMI", href: "javascript:alert(1)" }], off: new Set(["b"]), setMany: (keys: string[], on: boolean) => calls.push([keys, on]), reset: () => calls.push("reset"), onClose: () => { gesloten++; } };
const render = () => { refIndex = 0; return SourcesSheet(props) as any; };
function vind(node: any, pred: (n: any) => boolean): any[] {
  if (node == null || typeof node !== "object") return [];
  return [...(pred(node) ? [node] : []), ...React.Children.toArray(node.children ?? node.props?.children).flatMap((kind) => vind(kind, pred))];
}
const nodes = (root: any, type: any) => vind(root, (n) => n.type === type);
const tekst = (node: any): string => typeof node === "string" || typeof node === "number" ? String(node) : node == null ? "" : React.Children.toArray(node.children ?? node.props?.children).map(tekst).join("");

const root = render();
assert.equal(root.containerInfo, body);
assert.match(tekst(root), /1 bron uit/);
assert.match(tekst(root), /6 bronnen · minstens 7 berichten vandaag \(onvolledig\)/);
assert.match(tekst(root), /2 in overzicht/);
assert.match(tekst(root), /Stand onvolledig · laatste 11:30 · bijgewerkt 12:00 · deels mislukt/);
assert.match(tekst(root), /Vandaag niets · laatste 11:30 · bijgewerkt 12:00(?! · deels)/);
assert.match(tekst(root), /Stand onvolledig · deels mislukt/);
assert.doesNotMatch(tekst(root), /Vandaag niets · deels/);
assert.match(tekst(root), /Ophalen mislukt · laatst gelukt do 29 okt · 1 in overzicht/);
assert.match(tekst(root), /3 vandaag/);
assert.equal(nodes(root, "a")[0].props.href, undefined);
assert.equal(nodes(root, "a")[0].props.rel, "noreferrer");
const groep = nodes(root, GroupToggle);
const switches = nodes(root, Switch);
assert.equal(groep[0].props.checked, "mixed");
assert.equal(switches.length, 6);
assert.equal(switches[1].props.checked, false);
groep[0].props.onChange(true);
switches[1].props.onChange(true);
assert.deepEqual(calls, [[['a', 'b', 'c', 'd', 'e', 'f'], true], [["b"], true]]);
const reset = nodes(root, "button").find((n) => tekst(n) === "Alles weer aan");
assert.equal(reset.props.disabled, false);
reset.props.onClick();
assert.equal(calls[2], "reset");
const opruimen = effect!();
assert.equal(body.style.overflow, "hidden");
assert.deepEqual(focus, ["sluiten"]);
venster.dispatchEvent(KeyboardEventStub("keydown", { key: "Escape" }));
function KeyboardEventStub(this: any, type: string, init: { key: string }) { const e = new Event(type); Object.defineProperty(e, "key", { value: init.key }); return e; }
assert.equal(closing, true);
assert.equal(timer?.ms, 360);
timer?.fn();
assert.equal(gesloten, 1);
const geslotenRoot = render();
const sheet = nodes(geslotenRoot, "div").find((n) => n.props.className === "sheet");
sheet.props.onAnimationEnd({ target: {} });
assert.equal(gesloten, 1);
sheet.props.onAnimationEnd({ target: paneel });
assert.equal(gesloten, 1);
opruimen();
assert.equal(body.style.overflow, "auto");
assert.deepEqual(focus, ["sluiten", "vorig"]);
minderBeweging = true;
refs = [];
closing = false;
const scrim = nodes(render(), "button").find((n) => n.props.className === "scrim");
scrim.props.onClick();
assert.equal(gesloten, 2);
refIndex = 0;
const volledig = SourcesSheet({ ...props, groups: [{ ...groepen[0], onvolledig: false }] }) as any;
assert.match(tekst(volledig), /6 bronnen · 7 berichten vandaag/);
assert.doesNotMatch(tekst(volledig), /minstens|\(onvolledig\)/);
// groep zonder bruikbare telling: dagtelling onbekend, geen "0 berichten"
refIndex = 0;
const onbekend = SourcesSheet({ ...props, groups: [{ ...groepen[0], published: null, onvolledig: false }] }) as any;
assert.match(tekst(onbekend), /5 in overzicht · dagtelling onbekend/);
assert.doesNotMatch(tekst(onbekend), /berichten vandaag/);
// NaN of negatieve telling per bron: ophalen mislukt; een echte nul blijft "Vandaag niets"
for (const slecht of [Number.NaN, -3]) {
  refIndex = 0;
  const bron = (id: string, vandaag: number) => ({ id, key: id, naam: id, count: 0, fromData: false, stat: { vandaag } });
  const r = SourcesSheet({ ...props, groups: [{ ...groepen[0], sources: [bron("x", slecht)] }] }) as any;
  assert.match(tekst(r), /Ophalen mislukt/);
  assert.doesNotMatch(tekst(r), /Vandaag niets|NaN|-3 vandaag/);
}
refIndex = 0;
const echteNul = SourcesSheet({ ...props, groups: [{ ...groepen[0], sources: [{ id: "z", key: "z", naam: "Z", count: 0, fromData: false, stat: { vandaag: 0 } }] }] }) as any;
assert.match(tekst(echteNul), /Vandaag niets/);
assert.doesNotMatch(tekst(echteNul), /Ophalen mislukt/);

// #1307: onderdelen met een tijd verschijnen alleen als de tijd weergegeven kan worden; aantallen en rest blijven.
const rij = (stat: any, count = 3) => ({ id: "r", key: "r", naam: "R", count, fromData: true, stat }) as any;
const geldig = "2026-10-30T10:15:00Z";
for (const slecht of [undefined, "", "geen-datum"]) {
  const ok = sourceLine(rij({ vandaag: 4, ok: slecht, fout: "x" }));
  assert.equal(ok, "4 vandaag · 3 in overzicht · deels mislukt");
  assert.equal(sourceLine(rij({ vandaag: 0, laatste: slecht, ok: slecht })), "Vandaag niets");
  assert.equal(sourceLine(rij({ vandaag: 0, laatste: slecht, fout: "x" })), "Stand onvolledig · deels mislukt");
  assert.equal(sourceLine(rij({ ok: slecht, laatste: slecht })), "Ophalen mislukt · 3 in overzicht");
}
assert.equal(sourceLine(rij({ vandaag: 4, ok: geldig })), "4 vandaag · 3 in overzicht · bijgewerkt 11:15");
assert.equal(sourceLine(rij({ vandaag: 0, laatste: geldig })), "Vandaag niets · laatste 11:15");
assert.equal(sourceLine(rij({ ok: geldig })), "Ophalen mislukt · laatst gelukt 11:15 · 3 in overzicht");
// Ongeldige ok bij mislukte ophaling valt terug op het laatste bericht.
assert.equal(sourceLine(rij({ ok: "kapot", laatste: geldig })), "Ophalen mislukt · laatste bericht 11:15 · 3 in overzicht");
// Datum van een eerdere dag: datum in plaats van kloktijd.
const eerder = sourceLine(rij({ ok: "2026-10-27T10:15:00Z" }));
assert.match(eerder, /^Ophalen mislukt · laatst gelukt \S+ 27 okt/);
assert.doesNotMatch(eerder, /11:15/);
console.log("sheet: tests geslaagd");
