import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const SLEUTEL = "nieuwsinkort-bewaard-v3";
const MAP = process.env.BEWAARD_SCREENSHOTS;
const nu = new Date("2026-12-28T09:50:00+01:00");

function artikel(id, kop) {
  return {
    id, cat: "nl", kop, ai: "Samenvatting van " + kop + ".",
    samenvatting: "Volledige tekst van " + kop + ".",
    punten: ["Dit is een belangrijk punt."], tijd: "09:30", t: nu.getTime() - 60000,
    bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/" + id }],
  };
}
const vandaag = artikel("aaaa0001", "Actueel bericht van vandaag");
const oud = artikel("aaaa0002", "Oud bewaard bericht over Haarlem");
const tweede = artikel("aaaa0003", "Tweede oud bewaard bericht");
const weer = {
  plaats: "Nederland", bijgewerkt: "09:45", verwachting: "Droog.", waarschuwing: "",
  nu: { temp: -10, omschrijving: "Bewolkt" },
  vandaag: { min: -11, max: 2, neerslagkans: 90, wind: "W 5 Bft" },
  dagen: [], bronnen: [{ site: "KNMI", href: "https://www.knmi.nl/" }],
};

async function bereid(page, { bewaard, breedte = 390, thema = "light" } = {}) {
  await page.setViewportSize({ width: breedte, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: thema });
  await page.clock.install({ time: nu });
  await page.addInitScript(({ bewaard, thema, SLEUTEL }) => {
    if (sessionStorage.getItem("joey-test-init")) return;
    sessionStorage.setItem("joey-test-init", "1");
    localStorage.setItem("nieuwsinkort-thema", thema);
    if (bewaard) localStorage.setItem(SLEUTEL, JSON.stringify(bewaard));
  }, { bewaard, thema, SLEUTEL });
  await page.route(new RegExp("^https?://(?!127\\.0\\.0\\.1:)"), (r) => r.abort());
  await page.route("**/data.json**", (r) => r.fulfill({ json: {
    datum: "2026-12-28", gegenereerd: nu.toISOString(), dag_samenvatting: "",
    items: [vandaag], filmpjes: [], dumpert: [], weer,
  } }));
  await page.route("**/meer?**", (r) => r.fulfill({ status: 404, json: {} }));
  // Er bestaat nog geen archief: oude openbare artikeladressen sturen door naar de voorpagina.
  const archiefVerzoeken = [];
  await page.route(/\/(bericht|archief)\//, (r) => {
    archiefVerzoeken.push(r.request().url());
    return r.fulfill({ status: 301, headers: { location: "/" }, body: "" });
  });
  return archiefVerzoeken;
}

test("bestaande bewaarde artikelen blijven na de update en opnieuw laden behouden", async ({ page }) => {
  // Formaat van vóór deze update: alleen { item, dag }, zonder uitgebreide tekst, datum of adres.
  const eerder = [
    { item: vandaag, dag: "2026-12-28" },
    { item: oud, dag: "2026-12-20" },
    { item: tweede, dag: "2026-12-27" },
  ];
  await bereid(page, { bewaard: eerder });
  await page.goto("/#/bewaard");
  const kaarten = page.locator(".redactie-raster .verhaal");
  await expect(kaarten).toHaveCount(3);
  const lees = () => page.evaluate((s) => JSON.parse(localStorage.getItem(s)), SLEUTEL);
  await expect.poll(async () => (await lees()).every((b) => typeof b.adres === "string")).toBe(true);
  for (let ronde = 0; ronde < 2; ronde++) {
    const opgeslagen = await lees();
    expect(opgeslagen.map((b) => b.item.id)).toEqual(eerder.map((b) => b.item.id));
    for (let i = 0; i < eerder.length; i++) {
      expect(opgeslagen[i].dag).toBe(eerder[i].dag);
      for (const veld of ["kop", "ai", "samenvatting", "punten", "bronnen"]) expect(opgeslagen[i].item[veld]).toEqual(eerder[i].item[veld]);
      expect(opgeslagen[i].status).toBeUndefined();
      await expect(kaarten.nth(i)).toContainText(eerder[i].item.kop);
    }
    await expect(page.locator("header .kop-bewaard")).toHaveAttribute("aria-label", "Bewaard: 3 bewaarde berichten");
    if (ronde === 0) {
      await page.reload();
      await expect(kaarten).toHaveCount(3);
    }
  }
});

for (const thema of ["light", "dark"]) {
  test("weer en Bewaard passen samen in de header op 390 px (" + thema + ")", async ({ page }) => {
    const bewaard = Array.from({ length: 100 }, (_, i) => ({
      item: artikel((1000 + i).toString(16).padStart(8, "0"), "Bewaard bericht nummer " + i), dag: "2026-12-20",
    }));
    await bereid(page, { bewaard, thema });
    await page.goto("/#/");
    const bewaar = page.locator("header .kop-bewaard");
    await expect(bewaar).toBeVisible();
    await expect(bewaar).toHaveAttribute("aria-label", "Bewaard: 100 bewaarde berichten");
    // Het headerweer komt uit de voorafgaande PR #1580. Tot die is samengevoegd, simuleert deze test alleen de ruimte die het inneemt.
    const echtWeer = readFileSync(new URL("../src/app-topbar.tsx", import.meta.url), "utf8").includes("{weer}");
    if (!echtWeer) {
      await page.evaluate(() => {
        const el = document.createElement("div");
        el.className = "wx";
        el.dataset.simulatie = "true";
        el.style.cssText = "position:relative;flex:none";
        el.innerHTML = '<button type="button" class="srcbtn wx-knop" aria-label="Weer"><svg class="wx-icon" width="18" height="18"></svg><span>-10°</span></button>';
        document.querySelector("header .ctrls").prepend(el);
      });
    }
    await page.evaluate(() => document.fonts.ready);
    await page.clock.runFor(500);
    const weerKnop = page.locator("header .wx-knop");
    await expect(weerKnop).toBeVisible();
    const m = await page.evaluate(() => {
      const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
      const header = document.querySelector("header.topbar");
      const brand = header.querySelector(".brand");
      const controles = [...header.querySelectorAll(".ctrls > *, .ctrls .kop-bewaard")].filter((el) => {
        const cs = getComputedStyle(el);
        return cs.display !== "none" && cs.display !== "contents" && cs.visibility !== "hidden" && el.getBoundingClientRect().width > 0;
      });
      return {
        header: rect(header), brand: rect(brand), brandScroll: brand.scrollWidth,
        controles: controles.map((el) => ({ naam: el.className, ...rect(el) })),
        scrollWidth: document.documentElement.scrollWidth,
      };
    });
    expect(m.scrollWidth).toBeLessThanOrEqual(390);
    expect(m.brand.left).toBeGreaterThanOrEqual(0);
    expect(m.brandScroll).toBeLessThanOrEqual(Math.ceil(m.brand.width) + 1);
    const alle = [{ naam: "brand", ...m.brand }, ...m.controles].sort((a, b) => a.left - b.left);
    expect(alle.some((e) => String(e.naam).includes("wx"))).toBe(true);
    expect(alle.some((e) => String(e.naam).includes("kop-bewaard"))).toBe(true);
    for (let i = 0; i < alle.length; i++) {
      const e = alle[i];
      expect(e.left, e.naam).toBeGreaterThanOrEqual(-0.5);
      expect(e.right, e.naam).toBeLessThanOrEqual(390.5);
      expect(e.top, e.naam).toBeGreaterThanOrEqual(m.header.top - 0.5);
      expect(e.bottom, e.naam).toBeLessThanOrEqual(m.header.bottom + 0.5);
      if (i > 0) expect(e.left, alle[i - 1].naam + " overlapt " + e.naam).toBeGreaterThanOrEqual(alle[i - 1].right - 0.5);
    }
    if (MAP) await page.locator("header.topbar").screenshot({ path: MAP + "/header-390-" + thema + ".png" });
    await bewaar.click();
    await expect(page.getByRole("heading", { name: "Bewaard voor later", level: 1 })).toBeVisible();
  });
}

for (const breedte of [390, 1440]) {
  test("oud bewaard artikel opent zonder archief de lokale kopie (" + breedte + " px)", async ({ page, context }) => {
    const bewaard = [{ item: { ...oud, meer: "meer-oud" }, dag: "2026-12-20", datum: "2026-12-20",
      adres: "/bericht/2026-12-20/aaaa0002-oud-bewaard-bericht-over-haarlem",
      uitgebreid: { uitleg: ["Lokaal bewaarde uitgebreide uitleg."] } }];
    const verzoeken = await bereid(page, { bewaard, breedte });
    const controleer = async (p) => {
      await expect(p.locator(".detail .d-title")).toHaveText(oud.kop);
      await expect(p.locator(".detail")).toContainText(oud.ai);
      await expect(p.locator(".detail")).toContainText("Lokaal bewaarde uitgebreide uitleg.");
      await expect(p.locator("#artikel-bronnen a")).toHaveAttribute("href", oud.bronnen[0].href);
      const u = new URL(p.url());
      expect(u.pathname).toBe("/");
      expect(u.hash).toMatch(/^#\/(bewaard|bericht\/aaaa0002)$/);
    };
    await page.goto("/#/bewaard");
    const link = page.locator(".redactie-raster .verhaal-link").first();
    await expect(link).toHaveAttribute("href", "#/bericht/aaaa0002");
    await link.click();
    await controleer(page);
    await page.getByRole("button", { name: "Terug naar het nieuws" }).click();
    await expect(page.getByRole("heading", { name: "Bewaard voor later", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Eén voor één lezen" }).click();
    const kaart = page.locator(".nf .nc-title a");
    await expect(kaart).toHaveAttribute("href", "#/bericht/aaaa0002");
    await kaart.click();
    await controleer(page);

    // Dezelfde link rechtstreeks openen, zoals vanuit een nieuw tabblad.
    const nieuw = await context.newPage();
    const nieuweVerzoeken = await bereid(nieuw, { bewaard, breedte });
    await nieuw.goto("/#/bericht/aaaa0002");
    await controleer(nieuw);
    await nieuw.reload();
    await controleer(nieuw);
    await nieuw.getByRole("button", { name: "Terug naar het nieuws" }).click();
    await expect(nieuw.getByRole("heading", { name: "Bewaard voor later", level: 1 })).toBeVisible();
    await expect(nieuw).toHaveURL(/#\/bewaard$/);
    expect(verzoeken).toEqual([]);
    expect(nieuweVerzoeken).toEqual([]);
  });
}
