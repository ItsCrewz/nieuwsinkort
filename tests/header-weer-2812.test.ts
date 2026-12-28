import assert from "node:assert/strict";
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { NodeMock, doc } from "./dom-mock";
import { hoogLaag, regenkans, WeerStrook, weerActueel, weerDagen, windVoluit } from "../src/app-weer";
import { buildWeer } from "../worker/src/weer";
import type { Weer } from "../src/types";

const g = globalThis as any;
const T = Date.parse("2026-12-28T09:50:00Z"); // 10:50 Nederlandse tijd
const gegenereerd = "2026-12-28T09:45:13.431Z";
const weer: Weer = {
  plaats: "Nederland", bijgewerkt: "10:45", verwachting: "", waarschuwing: "",
  nu: { temp: 10, omschrijving: "Bewolkt" },
  vandaag: { min: 6, max: 11, neerslagkans: 90, wind: "W 5 Bft" },
  dagen: [
    { dag: "di", min: 5, max: 9, omschrijving: "Regen" },
    { dag: "wo", min: -1, max: 4, omschrijving: "Zonnig" },
    { dag: "do", min: 3, max: 6, omschrijving: "Half bewolkt" },
  ],
  bronnen: [{ site: "Buienradar", href: "https://www.buienradar.nl/weer/nederland" }],
};

// Windrichtingen voluit, met behoud van Beaufort.
assert.equal(windVoluit("W 5 Bft"), "west 5 Bft");
assert.equal(windVoluit("ZW 3 Bft"), "zuidwest 3 Bft");
assert.equal(windVoluit("nno 2 Bft"), "noordnoordoost 2 Bft");
assert.equal(windVoluit("OZO 0 Bft"), "oostzuidoost 0 Bft");
assert.equal(windVoluit("VR 1 Bft"), "variabel 1 Bft");
assert.equal(windVoluit("X 3 Bft"), "");
assert.equal(windVoluit("W 15 Bft"), "");
assert.equal(windVoluit(undefined), "");

// Altijd hoogste / laagste, ook bij negatieve of gedeeltelijke waarden.
assert.equal(hoogLaag({ min: 6, max: 11 }), "11° / 6°");
assert.equal(hoogLaag({ min: -5, max: -1 }), "-1° / -5°");
assert.equal(hoogLaag({ min: 0, max: 3 }), "3° / 0°");
assert.equal(hoogLaag({ min: 2 }), "– / 2°");
assert.deepEqual(weerDagen(weer, T).map((d) => d.naam), ["Vandaag", "Dinsdag", "Woensdag", "Donderdag"]);
assert.deepEqual(weerDagen({ ...weer, dagen: weer.dagen.slice(1) }, T).map((d) => d.naam), ["Vandaag", "Woensdag", "Donderdag"]);

// 90% is de regenkans van Buienradar, niet de luchtvochtigheid.
const uit = buildWeer(
  {
    actual: { stationmeasurements: [{ stationname: "De Bilt", regio: "Utrecht", temperature: 10, humidity: 79, weatherdescription: "Bewolkt" }] },
    forecast: { fivedayforecast: [{ day: "2026-12-28T00:00:00", mintemperature: "6", maxtemperature: "11", rainChance: 90, windDirection: "w", wind: 5 }] },
  },
  null, null, "2026-12-28", "10:45",
).weer as Weer;
assert.equal(uit.vandaag?.neerslagkans, 90);
assert.equal(regenkans(uit), 90);
const terugval = buildWeer(null, {
  current: { temperature_2m: 10, relative_humidity_2m: 82 },
  daily: { time: ["2026-12-28"], temperature_2m_min: [6], temperature_2m_max: [11], precipitation_probability_max: [35] },
}, null, "2026-12-28", "10:45").weer as Weer;
assert.equal(regenkans(terugval), 35);
assert.equal(regenkans({ ...weer, vandaag: { neerslagkans: 0 } }), 0);
const alleenVocht = { ...weer, vandaag: { min: 6, max: 11, luchtvochtigheid: 90 } } as Weer;
assert.equal(regenkans(alleenVocht), undefined);

// Ontbrekende en verouderde data.
assert.equal(weerActueel(weer, gegenereerd, T), true);
assert.equal(weerActueel(undefined, gegenereerd, T), false);
assert.equal(weerActueel({} as Weer, gegenereerd, T), false);
assert.equal(weerActueel({ ...weer, nu: {} }, gegenereerd, T), false);
assert.equal(weerActueel(weer, undefined, T), false);
assert.equal(weerActueel(weer, "ongeldig", T), false);
assert.equal(weerActueel({ ...weer, bijgewerkt: "" }, gegenereerd, T), false);
assert.equal(weerActueel(weer, gegenereerd, Date.parse("2026-12-28T11:45:00Z")), false);
assert.equal(weerActueel({ ...weer, bijgewerkt: "07:00" }, gegenereerd, T), false, "oud weerveld in nieuwere dataset");
assert.equal(weerActueel(weer, gegenereerd, Date.parse("2026-12-28T09:00:00Z")), false, "data uit de toekomst");
const laat = { ...weer, bijgewerkt: "23:50" };
assert.equal(weerActueel(laat, "2026-12-28T22:50:00Z", Date.parse("2026-12-28T22:59:00Z")), true);
assert.equal(weerActueel(laat, "2026-12-28T22:50:00Z", Date.parse("2026-12-28T23:01:00Z")), false, "na middernacht is vandaag een andere dag");

// Interacties in een kleine DOM-dubbel met echte eventlisteners.
const echteNow = Date.now;
let klok = T;
Date.now = () => klok;
const events = new EventTarget();
doc.addEventListener = events.addEventListener.bind(events);
doc.removeEventListener = events.removeEventListener.bind(events);
doc.querySelector = () => null;
const proto = NodeMock.prototype as any;
proto.contains = function (n: NodeMock | null) { while (n) { if (n === this) return true; n = n.parentNode; } return false; };
proto.closest = () => null;
let focus = 0;
proto.focus = function () { focus++; };
g.window.setTimeout = setTimeout;
g.window.clearTimeout = clearTimeout;
let geo = 0;
Object.defineProperty(g, "navigator", { configurable: true, value: { userAgent: "", geolocation: { getCurrentPosition: () => { geo++; }, watchPosition: () => { geo++; } } } });

const zoek = (n: NodeMock, cls: string): NodeMock | undefined => {
  if ((n.attrs.class || "").split(" ").includes(cls)) return n;
  for (const c of n.children) { const r = zoek(c, cls); if (r) return r; }
  return undefined;
};
const props = (n: NodeMock): any => (n as any)[Object.keys(n).find((k) => k.startsWith("__reactProps$"))!];
const stuur = async (type: string, pad: unknown[], extra: object = {}) => {
  const e = new Event(type);
  Object.defineProperty(e, "composedPath", { value: () => pad });
  Object.assign(e, extra);
  await act(async () => { events.dispatchEvent(e); });
};

const { createRoot } = await import("react-dom/client");
const c = new NodeMock("div", doc);
const root = createRoot(c as unknown as Element);
try {
  await act(async () => root.render(createElement(WeerStrook, { W: weer, gegenereerd })));
  const vak = zoek(c, "wx")!;
  const knop = zoek(c, "wx-knop")!;
  const paneel = zoek(c, "wx-paneel")!;
  assert.ok(vak && knop && paneel);
  assert.equal(props(knop)["aria-controls"], props(paneel).id);
  assert.equal(props(knop)["aria-expanded"], false);
  assert.equal(props(paneel).hidden, true);

  const open = async () => {
    await act(async () => props(knop).onClick());
    assert.equal(props(zoek(c, "wx-knop")!)["aria-expanded"], true);
    assert.equal(props(zoek(c, "wx-paneel")!).hidden, false);
  };
  await open();
  await stuur("pointerdown", [paneel, vak]);
  assert.equal(props(zoek(c, "wx-paneel")!).hidden, false, "klik binnen het paneel sluit niet");
  await stuur("keydown", [], { key: "Escape" });
  assert.equal(props(zoek(c, "wx-paneel")!).hidden, true);
  assert.equal(focus, 1, "Escape zet focus terug op de knop");

  await open();
  await stuur("pointerdown", [new NodeMock("main", doc)]);
  assert.equal(props(zoek(c, "wx-paneel")!).hidden, true, "klik buiten sluit");
  await open();
  await stuur("click", [new NodeMock("button", doc)]);
  assert.equal(props(zoek(c, "wx-paneel")!).hidden, true, "activeren buiten het paneel sluit");

  await open();
  await act(async () => props(zoek(c, "wx")!).onBlur({ currentTarget: vak, relatedTarget: new NodeMock("a", doc) }));
  assert.equal(props(zoek(c, "wx-paneel")!).hidden, true, "wegtabben sluit");

  const html = renderToStaticMarkup(createElement(WeerStrook, { W: weer, gegenereerd }));
  assert.match(html, /Regenkans vandaag<\/dt><dd class="tnum">90%/);
  assert.doesNotMatch(html, /luchtvochtigheid/i);
  const vochtHtml = renderToStaticMarkup(createElement(WeerStrook, { W: alleenVocht, gegenereerd }));
  assert.doesNotMatch(vochtHtml, /90%/);
  assert.match(vochtHtml, /Regenkans vandaag<\/dt><dd class="tnum">Onbekend/);

  await open();
  klok = Date.parse("2026-12-28T12:00:00Z");
  await stuur("visibilitychange", []);
  assert.equal(c.children.length, 0, "verouderd weer verdwijnt volledig, ook als het paneel open is");
  await act(async () => root.render(createElement(WeerStrook, { W: undefined, gegenereerd })));
  assert.equal(c.children.length, 0);
  assert.equal(geo, 0, "geen automatische locatievraag");
} finally {
  await act(async () => root.unmount());
  Date.now = echteNow;
}
console.log("✓ headerweer: wind, temperaturen, regenkans, actualiteit en bediening");
