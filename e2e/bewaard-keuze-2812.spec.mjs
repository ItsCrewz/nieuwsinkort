import "../tests/regressie/1667-bewaard-tabs.mjs";
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const SLEUTEL = "nieuwsinkort-bewaard-v3";
const MAP = process.env.BEWAARD_SCREENSHOTS;
const begin = new Date("2026-12-27T20:00:00+01:00");

function maakData(nu = begin) {
  return {
    datum: "2026-12-27", gegenereerd: nu.toISOString(), dag_samenvatting: "",
    items: Array.from({ length: 12 }, (_, i) => ({
      geverifieerd: true, id: i.toString(16).padStart(8, "0"), cat: i % 2 ? "tech" : "nl",
      kop: i === 0 ? "Treinen rijden weer na de storing" : "Bericht over de ontwikkelingen van vandaag " + i,
      ai: "Het treinverkeer komt weer op gang na een storing.",
      samenvatting: "De storing is verholpen en reizigers kunnen weer vertrekken.",
      punten: ["Reizigers moeten nog rekening houden met vertraging."],
      tijd: "12:30", t: nu.getTime() - i * 60000, meer: "meer-" + i,
      bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/" + i }],
    })),
    filmpjes: [], dumpert: [],
  };
}

async function bereid(page, { breedte = 1440, thema = "light", bewaard } = {}) {
  await page.setViewportSize({ width: breedte, height: breedte < 600 ? 844 : 1000 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: thema });
  await page.clock.install({ time: begin });
  const staat = { data: maakData(), meer: true };
  await page.addInitScript(({ thema, bewaard, SLEUTEL }) => {
    if (sessionStorage.getItem("test-init")) return;
    sessionStorage.setItem("test-init", "1");
    localStorage.setItem("nieuwsinkort-thema", thema);
    if (bewaard) localStorage.setItem(SLEUTEL, JSON.stringify(bewaard));
  }, { thema, bewaard, SLEUTEL });
  await page.route(new RegExp("^https?://(?!127\\.0\\.0\\.1:)"), (r) => r.abort());
  await page.route("**/data.json**", (r) => r.fulfill({ json: staat.data }));
  await page.route("**/meer?**", (r) => staat.meer
    ? r.fulfill({ json: { uitleg: ["Dit is de uitgebreide uitleg die bewaard moet blijven."] } })
    : r.fulfill({ status: 404, json: {} }));
  return staat;
}

for (const breedte of [1440, 390]) {
  for (const thema of ["light", "dark"]) {
    test("bewaard en één voor één lezen (" + breedte + "px, " + thema + ")", async ({ page }) => {
      const fouten = [];
      page.on("pageerror", (e) => fouten.push(e.message));
      await bereid(page, { breedte, thema });
      await page.goto("/#/");
      await expect(page.locator(".redactie :is(.held,.held-tekst)")).toBeVisible();
      await page.locator(":is(.held,.held-tekst) .bewaar").click();
      await expect(page.locator(":is(.held,.held-tekst) .bewaar")).toHaveAttribute("aria-pressed", "true");
      const foto = async (naam) => {
        await page.mouse.move(0, 0);
        await page.clock.runFor(3000);
        if (MAP) await page.screenshot({ path: MAP + "/" + (breedte === 1440 ? "desktop" : "mobiel") + "-" + (thema === "light" ? "licht" : "donker") + "-" + naam + ".png" });
      };
      await page.evaluate(() => window.scrollTo(0, 0));
      const kopBewaard = page.locator("header .kop-bewaard");
      if (breedte === 1440) {
        await expect(kopBewaard).toBeVisible();
        await expect(kopBewaard).toHaveAttribute("aria-label", "Bewaard: 1 bewaard bericht");
        await expect(kopBewaard).toHaveText("1");
      } else {
        await expect(kopBewaard).toBeVisible();
        await expect(kopBewaard).toHaveAttribute("aria-label", "Bewaard: 1 bewaard bericht");
        await expect(page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Bewaard", exact: true })).toBeVisible();
      }
      await foto("header");

      await expect(page.locator(".redactie-keuze")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /Lees kaart voor kaart/ })).toHaveCount(0);
      const rij = page.locator(".leesrij-sectie");
      await rij.scrollIntoViewIfNeeded();
      const start = rij.getByRole("button", { name: "Eén voor één lezen" });
      await expect(start).toBeVisible();
      await expect(start.locator("svg")).toBeVisible();
      const h = await rij.getByRole("heading", { name: "Verder vandaag" }).boundingBox();
      const k = await start.boundingBox();
      expect(k.x).toBeGreaterThan(h.x + h.width - 1);
      expect(Math.abs((k.y + k.height / 2) - (h.y + h.height / 2))).toBeLessThan(12);
      await foto("een-voor-een");

      await start.click();
      const terug = page.getByRole("button", { name: "Terug naar overzicht" });
      await expect(terug).toBeVisible();
      await expect(page.locator(".nf")).toBeVisible();
      const tb = await terug.boundingBox();
      const fb = await page.locator(".nf").boundingBox();
      expect(tb.y).toBeLessThan(fb.y + 1);
      await foto("terug");
      await terug.click();
      await expect(page.locator(".redactie :is(.held,.held-tekst)")).toBeVisible();

      if (breedte === 1440) await kopBewaard.click();
      else await page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Bewaard", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Bewaard voor later", level: 1 })).toBeVisible();
      await expect(page.getByText("Je bewaarde berichten staan alleen in deze browser. Wis je je browsergegevens, dan verdwijnen ze.", { exact: true })).toBeVisible();
      await expect(page.locator(".redactie-raster .verhaal")).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await foto("bewaard");
      expect(fouten).toEqual([]);
    });
  }
}

test("bewaard blijft leesbaar na 06:00 en volgt correcties en intrekkingen", async ({ page }) => {
  const d = maakData();
  const staat = await bereid(page, { bewaard: [{ item: d.items[0], dag: "2026-12-27" }, d.items[1].id, { item: d.items[2], dag: "2026-12-27" }] });
  await page.goto("/#/bewaard");
  await expect(page.locator(".redactie-raster .verhaal")).toHaveCount(3);
  await expect.poll(async () => page.evaluate((s) => JSON.parse(localStorage.getItem(s))[0].uitgebreid?.uitleg?.[0] ?? "", SLEUTEL)).toContain("uitgebreide uitleg");

  staat.data = { ...staat.data, items: staat.data.items.map((it, i) => i === 0 ? { ...it, kop: "Gecorrigeerde kop over de treinen", ai: "Dit is de gecorrigeerde samenvatting." } : it), ingetrokken: [d.items[2].id] };
  await page.reload();
  await expect(page.locator(".redactie-raster")).toContainText("Gecorrigeerde kop over de treinen");
  await expect(page.locator(".redactie-raster")).toContainText("Dit bericht is gecorrigeerd.");
  await expect(page.locator(".redactie-raster")).toContainText("Dit bericht is ingetrokken en niet meer beschikbaar.");

  const morgen = new Date("2026-12-28T06:01:00+01:00");
  await page.clock.setSystemTime(morgen);
  const nieuw = maakData(morgen);
  staat.data = { ...nieuw, datum: "2026-12-28", items: nieuw.items.map((it, i) => ({ ...it, id: (100 + i).toString(16).padStart(8, "0") })) };
  staat.meer = false;
  await page.reload();
  await expect(page.locator(".redactie-raster .verhaal")).toHaveCount(3);
  await page.locator(".redactie-raster .verhaal").first().locator(".verhaal-link").click();
  await expect(page.locator(".detail .d-title")).toHaveText("Gecorrigeerde kop over de treinen");
  await expect(page.locator(".detail")).toContainText("Dit is de gecorrigeerde samenvatting.");
  await expect(page.locator(".detail")).toContainText("Dit is de uitgebreide uitleg die bewaard moet blijven.");
  await expect(page.locator("#artikel-bronnen a")).toHaveAttribute("href", "https://nos.nl/artikel/0");
  await page.getByRole("button", { name: "Terug naar het nieuws" }).click();
  await page.locator(".redactie-raster .verhaal").nth(2).locator(".verhaal-link").click();
  await expect(page.locator(".detail")).toContainText("Dit bericht is ingetrokken en niet meer beschikbaar.");
});

test("bewaard: opslagfout geeft een melding en de header werkt ook vanaf een artikel", async ({ page }) => {
  await bereid(page);
  await page.goto("/#/bericht/00000000");
  await expect(page.locator(".detail .d-title")).toBeVisible();
  await expect(page.locator("header .kop-bewaard")).toHaveAttribute("aria-label", "Bewaard: 0 bewaarde berichten");
  await page.evaluate((s) => {
    const origineel = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === s) throw new DOMException("vol", "QuotaExceededError");
      return origineel.call(this, k, v);
    };
  }, SLEUTEL);
  await page.locator(".detail .bewaar").click();
  await expect(page.locator(".melding.zichtbaar")).toContainText("Opslaan is niet gelukt.");
  await expect(page.locator(".detail .bewaar")).toHaveAttribute("aria-pressed", "false");
  await page.locator("header .kop-bewaard").click();
  await expect(page.getByRole("heading", { name: "Bewaard voor later", level: 1 })).toBeVisible();
  await page.locator("header .brand").click();
  await expect(page.locator(".redactie :is(.held,.held-tekst)")).toBeVisible();
});

test("bewaard: één voor één lezen toont alleen bewaarde berichten", async ({ page }) => {
  const d = maakData();
  const oud = { ...d.items[0], id: "aaaa1111", kop: "Bewaard bericht van gisteren", t: begin.getTime() - 86400000 };
  await bereid(page, { bewaard: [{ item: oud, dag: "2026-12-26" }] });
  await page.goto("/#/bewaard");
  await page.getByRole("button", { name: "Eén voor één lezen" }).click();
  await expect(page.locator(".nf .nc-title a")).toHaveText(["Bewaard bericht van gisteren"]);
  await page.locator(".nf .nc-title a").click();
  await expect(page.locator(".detail .d-title")).toHaveText("Bewaard bericht van gisteren");
  await page.getByRole("button", { name: "Terug naar het nieuws" }).click();
  await expect(page.getByRole("heading", { name: "Bewaard voor later", level: 1 })).toBeVisible();
});

test("bewaard: opgehaalde uitgebreide tekst toont de redactionele correctie", async ({ page }) => {
  const fx = JSON.parse(readFileSync(new URL("../tests/fixtures/brandweer-0900-0904-2812.json", import.meta.url), "utf8"));
  fx.item.geverifieerd = true;
  const staat = await bereid(page, { bewaard: [{ item: fx.item, dag: "2026-12-27" }] });
  staat.data = { ...staat.data, items: [fx.item, ...staat.data.items] };
  await page.route("**/meer?**", (r) => r.fulfill({ json: { uitleg: ["Inwonners kunnen 0900-0904 bellen voor de brandweer in plaats van 112."] } }));
  await page.goto("/#/bewaard");
  await page.locator(".redactie-raster .verhaal-link").first().click();
  await expect(page.locator(".detail .d-meer")).toContainText("In Haarlem vraagt de brandweer om 0900-0904 alleen te bellen");
  await expect(page.locator(".detail")).not.toContainText("in plaats van 112");
});
