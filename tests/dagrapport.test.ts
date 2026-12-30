// Dagrapport (#1616): draait het script op fixtures en op afgeleide randgevallen; geen netwerk.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { feitGroepen, type MeetKaart } from "../src/feitdubbelmeting";

const t = (naam: string, f: () => void) => { f(); console.log(`ok ${naam}`); };
const F = "tests/fixtures/1616";
const draai = (manifest: string, ...extra: string[]) => execFileSync(process.execPath, ["scripts/dagrapport.mjs", manifest, ...extra], { encoding: "utf8", maxBuffer: 64e6 });
const rapport = (manifest: string) => JSON.parse(draai(manifest, "--json"));

const tmp = mkdtempSync(join(tmpdir(), "dagrapport-test-"));
const schrijf = (naam: string, data: unknown) => { const pad = join(tmp, naam); writeFileSync(pad, typeof data === "string" ? data : JSON.stringify(data)); return pad; };
const basis = JSON.parse(readFileSync(`${F}/respons-2912-1745.json`, "utf8"));
const tijd = "2026-12-29T17:45:13+01:00";
const manifest = (naam: string, opnamen: object[]) => schrijf(naam, { versie: 1, opnamen });

try {
  t("twee runs geven identieke uitvoer", () => {
    for (const m of ["manifest-0412.json", "manifest-2912.json"]) {
      assert.equal(draai(`${F}/${m}`), draai(`${F}/${m}`));
      assert.equal(draai(`${F}/${m}`, "--json"), draai(`${F}/${m}`, "--json"));
    }
  });

  t("elke kaart is verantwoord en Home gelijk aan de browseropname", () => {
    for (const m of ["manifest-0412.json", "manifest-2912.json"]) for (const o of rapport(`${F}/${m}`).opnamen) {
      assert.equal(o.verantwoording.verantwoord, o.verantwoording.invoer, o.naam);
      assert.equal(o.kaarten.length, o.verantwoording.invoer);
      assert.equal(o.browser.status, "vergeleken");
      assert.deepEqual([o.browser.mobiel.afwijkingen, o.browser.desktop.afwijkingen], [[], []], o.naam);
      assert.equal(o.home.mobiel.length, 15);
      assert.equal(o.dedup1608, undefined);
      assert.equal(o.oppervlakken.dagfeed.dedup1608, "niet beschikbaar");
    }
  });

  t("bankuitval telt op dagfeed en Nederland, de oude teller niet", () => {
    for (const o of rapport(`${F}/manifest-2912.json`).opnamen) {
      assert.ok(o.oppervlakken.nederland.dubbeleFeiten.overbodig >= 2, o.naam);
      assert.equal(o.oppervlakken.nederland.oudeTellerIndicatie.overbodig, 0);
      const bank = o.dubbelgroepen.find((g: { soort: string }) => g.soort === "bankuitval");
      assert.ok(bank.ids.includes("47rnyg36"));
      for (const g of o.dubbelgroepen) for (const id of ["cwvpmv1s", "89dgmw7q"]) assert.ok(!g.ids.includes(id), `${id} is een ander feit`);
    }
  });

  t("ontbrekende KV en ontbrekende respons zijn nooit geslaagd", () => {
    const o = rapport(`${F}/manifest-2912.json`).opnamen[0];
    assert.equal(o.kv.uur.status, "ontbreekt");
    assert.notEqual(o.oordeel, "gemeten");
    schrijf("vooraf.txt", `${basis.gegenereerd}\nW/"x"\n${JSON.stringify(basis)}`);
    schrijf("respons.json", basis);
    const [a, b] = rapport(manifest("kv.json", [
      { naam: "kv", tijd, respons: "respons.json", commit: "abc", kv: { uur: "bestaat-niet.json", "data-vooraf": "vooraf.txt" } },
      { naam: "weg", tijd: "2026-12-29T21:00:00+01:00", respons: "bestaat-niet.json" },
    ])).opnamen;
    assert.equal(a.kv.uur.status, "ontbreekt");
    assert.deepEqual([a.kv["data-vooraf"].status, a.kv["data-vooraf"].zelfdeGeneratie, a.kv["data-vooraf"].alleenKv], ["gelezen", true, []]);
    assert.equal(b.oordeel, "onbekend");
    assert.equal(b.oppervlakken, undefined);
    assert.equal(b.rubrieken, null);
    assert.equal(o.rubrieken.lagen.worker.doel98, "onbekend");
    assert.equal(o.rubrieken.lagen.api.totaal, o.verantwoording.invoer);
  });

  t("rubrieken koppelen Worker en frontend alleen bij passende uuruitvoer", () => {
    const later = "2026-12-29T17:46:00+01:00";
    const [item] = basis.items;
    schrijf("rubriek-respons.json", basis);
    schrijf("rubriek-uur.json", { gegenereerd: basis.uur.gegenereerd, items: [{ ...item, cat: item.cat === "nl" ? "tech" : "nl" }] });
    schrijf("rubriek-andere-generatie.json", { gegenereerd: "2026-12-29T15:00:00Z", items: [item] });
    const [a, b] = rapport(manifest("rubriek.json", [
      { naam: "passend", tijd: later, respons: "rubriek-respons.json", kv: { uur: "rubriek-uur.json" } },
      { naam: "andere generatie", tijd: "2026-12-29T17:47:00+01:00", respons: "rubriek-respons.json", kv: { uur: "rubriek-andere-generatie.json" } },
    ])).opnamen;
    const p = a.rubrieken.laagverschillen.workerFrontend;
    assert.deepEqual([p.vergeleken, p.verschillend, p.ids], [1, 1, [item.id]]);
    assert.equal(b.rubrieken.laagverschillen.workerFrontend.vergeleken, 0);
    assert.equal(b.rubrieken.lagen.worker.doel98, "onbekend");
  });

  t("Home volledig telt de bankuitval die na de eerste 15 staat", () => {
    for (const o of rapport(`${F}/manifest-2912.json`).opnamen) for (const [naam, smal] of [["Mobiel", "mobiel"], ["Desktop", "desktop"]]) {
      const eerste = o.oppervlakken[`home${naam}`], volledig = o.oppervlakken[`homeVolledig${naam}`];
      assert.equal(eerste.kaarten, 15);
      assert.equal(eerste.dubbeleFeiten.overbodig, 0, o.naam);
      assert.equal(volledig.kaarten, o.homeVolledig[smal].length);
      assert.ok(volledig.dubbeleFeiten.overbodig >= 1, o.naam);
      const laat = o.kaarten.find((k: { id: string }) => k.id === (o.naam.includes("1745") ? "47rnyg36" : "0jkcp39h"));
      assert.ok(laat.in.includes(`homeVolledig${naam}`) && !laat.in.includes(`home${naam}`), o.naam);
    }
  });

  t("verouderde respons en lege selectie geven onbekend", () => {
    schrijf("leeg.json", { ...basis, hoofdselectie: { items: [], tekort: 10, woorden: 0, leestijd: 0 } });
    schrijf("respons.json", basis);
    const [leeg, oud] = rapport(manifest("oud.json", [
      { naam: "leeg", tijd, respons: "leeg.json" },
      { naam: "oud", tijd: "2026-12-30T12:00:00+01:00", respons: "respons.json" },
    ])).opnamen;
    assert.equal(leeg.oordeel, "onbekend");
    assert.ok(leeg.redenen.includes("lege selectie"));
    assert.deepEqual([leeg.oppervlakken.api.eenBron.teller, leeg.oppervlakken.api.dubbeleFeiten], [null, null]);
    assert.equal(oud.oordeel, "onbekend");
    assert.ok(oud.redenen.includes("verouderde respons"));
    assert.equal(oud.oppervlakken.dagfeed.kaarten, 0);
    assert.equal(oud.verantwoording.verantwoord, oud.verantwoording.invoer);
  });

  t("dubbel meettijdstip telt niet mee", () => {
    schrijf("respons.json", basis);
    const r = rapport(manifest("dubbel.json", [
      { naam: "a", tijd, respons: "respons.json" },
      { naam: "b", tijd: "2026-12-29T16:45:13Z", respons: "respons.json" },
    ]));
    assert.deepEqual(r.opnamen.map((o: { naam: string }) => o.naam), ["a"]);
    assert.equal(r.overgeslagen[0].naam, "b");
  });

  t("uitkomst van #1608 wordt overgenomen", () => {
    schrijf("respons.json", basis);
    schrijf("dedup.json", { versie: "test-1", opnamen: { a: { groepen: [["4emnoqdw", "47rnyg36"]] } } });
    const pad = schrijf("m1608.json", { versie: 1, dedup1608: "dedup.json", opnamen: [{ naam: "a", tijd, respons: "respons.json" }] });
    assert.equal(rapport(pad).opnamen[0].oppervlakken.dagfeed.dedup1608.overbodig, 1);
  });

  t("ontbrekende #1608-sleutel, browserafwijking en KV-verschil staan in het oordeel en de tekst", () => {
    schrijf("respons.json", basis);
    schrijf("dedup.json", { versie: "test-1", opnamen: {} });
    schrijf("uur.json", { ...basis, gegenereerd: "2026-12-29T16:00:00Z", items: basis.items.slice(1) });
    const browser = JSON.parse(readFileSync(`${F}/browser-2912-1745.json`, "utf8"));
    browser.responsSha256 = createHash("sha256").update(readFileSync(join(tmp, "respons.json"))).digest("hex");
    browser.mobiel = browser.mobiel.slice(1);
    schrijf("browser.json", browser);
    const pad = schrijf("m.json", { versie: 1, dedup1608: "dedup.json", opnamen: [{ naam: "a", tijd, respons: "respons.json", commit: "abc", kv: { uur: "uur.json", "data-vooraf": "uur.json" }, browseropname: "browser.json" }] });
    const o = rapport(pad).opnamen[0];
    assert.deepEqual(o.ontbrekend, ["#1608-uitkomst (niet voor deze opname)"]);
    assert.equal(o.oordeel, "gemeten met ontbrekende invoer en browserafwijkingen");
    assert.match(draai(pad), /KV uur: \d+ items, andere generatie .*alleen respons: \w/);
  });

  t("uitkering telt ondanks herstel van een andere bank", () => {
    const kaart = (id: string, kop: string): MeetKaart => ({ id, kop, t: Date.parse(tijd) });
    const eerste = kaart("a", "Gemeenten betalen uitkeringen later door probleem bij BNG Bank");
    const groepen = (kop: string) => feitGroepen([eerste, kaart("b", kop)]).length;
    assert.equal(groepen("Geen uitkeringen door beveiligingsincident bij BNG Bank, NIBC weer in de lucht"), 1);
    assert.equal(groepen("Uitkeringen niet meer vertraagd: BNG Bank weer online"), 0);
    assert.equal(groepen("BNG Bank: uitkeringen die niet aankwamen worden weer betaald, NIBC weer online"), 0);
  });

  t("ongeldig manifest wordt geweigerd", () => {
    assert.throws(() => execFileSync(process.execPath, ["scripts/dagrapport.mjs", manifest("fout.json", [{ naam: "a", tijd: "2026-12-29T12:00:00", respons: "x" }])], { stdio: "pipe" }));
  });

  t("tabel uit #1608: alle samen-gevallen, apart-gevallen op drie bekende na", () => {
    const tabel: Record<"samen" | "apart", { naam: string; kaarten: MeetKaart[] }[]> = JSON.parse(readFileSync(resolve(F, "dubbel-tabel.json"), "utf8"));
    for (const { naam, kaarten } of tabel.samen) {
      for (const invoer of [kaarten, [...kaarten].reverse()]) {
        assert.deepEqual(feitGroepen(invoer).map((g) => g.ids.length), [kaarten.length], naam);
      }
    }
    // Hier verbiedt #1608 het samenvoegen uit voorzichtigheid; als meting is het wel dezelfde uitval.
    const bekend = ["Een tweede bank in een cyberoverzicht", "Generiek cyberincident naast uitval zonder oorzaak", "Geen nieuwe indeling van NIBC zonder gedeelde oorzaak"];
    assert.deepEqual(tabel.apart.filter(({ kaarten }) => feitGroepen(kaarten).length).map((r) => r.naam), bekend);
    for (const { naam, kaarten } of tabel.apart) assert.deepEqual(feitGroepen([...kaarten].reverse()).length, feitGroepen(kaarten).length, naam);
  });

  t("echte bankkaarten: directe uitval in één groep, gevolgen en België apart", () => {
    const items: MeetKaart[] = JSON.parse(readFileSync(`${F}/bankkaarten-1608-1215.json`, "utf8")).items;
    assert.deepEqual(feitGroepen(items).map((g) => [...g.ids].sort()), [["0jkcp39h", "47rnyg36", "9v7viuib", "9wngs7m2", "alun5j1l"]]);
  });
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
