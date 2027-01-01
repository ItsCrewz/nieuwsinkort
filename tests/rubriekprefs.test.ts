// Rubriekenpagina (#2612 fase 5): route, volgorde, favorieten en "gezien" zonder DOM. Draai: npm test
import assert from "node:assert/strict";
import { parseHash, viewHash } from "../src/route";
import { leesGezien, leesRubriekPrefs, markeerGezien, rubriekVolgorde, schrijfRubriekPrefs, verplaats, verplaatsBewaard, wissel } from "../src/rubriekprefs";

const t = (naam: string, fn: () => void) => { fn(); console.log("✓", naam); };
const opslag = (start: Record<string, string> = {}) => { const m = new Map(Object.entries(start)); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

t("#/rubrieken is een eigen route; andere hashes krijgen de vlag niet", () => {
  assert.deepEqual(parseHash("#/rubrieken"), { view: "alles", selected: null, video: null, rubrieken: true });
  assert.equal(parseHash("#/rubrieken/extra").rubrieken, undefined);
  assert.equal("rubrieken" in parseHash("#/"), false);
  assert.equal(parseHash("#/voetbal").view, "voetbal");
  assert.equal(viewHash("alles"), "#/");
});
t("standaardvolgorde zonder opgeslagen voorkeur; onbekende id's vallen weg, nieuwe komen achteraan", () => {
  const ids = ["nl", "tech", "sport", "haarlem"];
  assert.deepEqual(rubriekVolgorde(ids, []), ids);
  assert.deepEqual(rubriekVolgorde(ids, ["sport", "weg", "nl"]), ["sport", "nl", "tech", "haarlem"]);
  assert.deepEqual(rubriekVolgorde(ids, ["tech", "tech"]).length, 4);
});
t("verplaats geeft dezelfde array terug aan de randen en wisselt anders één plaats", () => {
  const l = ["a", "b", "c"];
  assert.equal(verplaats(l, "a", -1), l);
  assert.equal(verplaats(l, "c", 1), l);
  assert.equal(verplaats(l, "x", 1), l);
  assert.deepEqual(verplaats(l, "b", -1), ["b", "a", "c"]);
  assert.deepEqual(l, ["a", "b", "c"]);
  assert.deepEqual(wissel(["a"], "b"), ["a", "b"]);
  assert.deepEqual(wissel(["a", "b"], "a"), ["b"]);
});
t("voorkeuren: schrijven, lezen, kapotte of ontbrekende opslag", () => {
  const o = opslag();
  schrijfRubriekPrefs({ volgorde: ["sport", "nl"], fav: ["nl"] }, o);
  assert.deepEqual(leesRubriekPrefs(o), { volgorde: ["sport", "nl"], fav: ["nl"] });
  assert.deepEqual(leesRubriekPrefs(opslag({ "nieuwsinkort-rubrieken": "{kapot" })), { volgorde: [], fav: [] });
  assert.deepEqual(leesRubriekPrefs(opslag({ "nieuwsinkort-rubrieken": '{"volgorde":"x","fav":[1,"nl","nl"]}' })), { volgorde: [], fav: ["nl"] });
  assert.deepEqual(leesRubriekPrefs(null), { volgorde: [], fav: [] });
  assert.doesNotThrow(() => schrijfRubriekPrefs({ volgorde: [], fav: [] }, { getItem: () => null, setItem: () => { throw new Error("vol"); } }));
});
t("gezien: per rubriek bewaard, ongeldige waarden genegeerd", () => {
  const o = opslag();
  markeerGezien("nl", 1000, o); markeerGezien("tech", 2000, o);
  assert.deepEqual(leesGezien(o), { nl: 1000, tech: 2000 });
  assert.deepEqual(leesGezien(opslag({ "nieuwsinkort-rubrieken-gezien": '{"nl":"x","tech":5}' })), { tech: 5 });
  assert.deepEqual(leesGezien(opslag({ "nieuwsinkort-rubrieken-gezien": "null" })), {});
});

t("verplaatsBewaard: tijdelijk lege rubrieken houden hun opgeslagen plek", () => {
  const opgeslagen = ["a", "politiek", "b", "c", "dumpert"];
  assert.deepEqual(verplaatsBewaard(opgeslagen, ["a", "b", "c", "dumpert"], "c", -1), ["a", "politiek", "c", "b", "dumpert"]);
  assert.deepEqual(verplaatsBewaard(opgeslagen, ["a", "b", "c", "dumpert"], "a", 1), ["b", "politiek", "a", "c", "dumpert"]);
  assert.deepEqual(verplaatsBewaard(opgeslagen, ["a", "b", "c", "dumpert"], "c", -2), ["c", "politiek", "a", "b", "dumpert"]);
  // niets te verplaatsen: opgeslagen lijst ongewijzigd (zelfde array)
  assert.equal(verplaatsBewaard(opgeslagen, ["a", "b", "c", "dumpert"], "a", -1), opgeslagen);
  // zichtbare rubrieken die nog niet zijn opgeslagen komen achteraan; verborgen blijft staan
  assert.deepEqual(verplaatsBewaard(["x"], ["a", "b"], "b", -1), ["x", "b", "a"]);
  // na terugkeer van de lege rubriek staat hij weer op zijn plek
  const na = verplaatsBewaard(opgeslagen, ["a", "b", "c", "dumpert"], "c", -1);
  assert.deepEqual(rubriekVolgorde(["a", "politiek", "b", "c", "dumpert"], na), ["a", "politiek", "c", "b", "dumpert"]);
});
