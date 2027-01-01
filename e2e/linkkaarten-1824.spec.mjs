import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { ARTIKEL } from "./hulp.mjs";

const nu = Date.parse("2026-12-30T12:00:00Z");
const datum = "2026-12-30";
const fixture = (naam) => JSON.parse(readFileSync(new URL(`../tests/regressie/fixtures/${naam}.json`, import.meta.url), "utf8"));
const heeswijk = { ...fixture("1683-heeswijk-dinther"), t: nu - 60e3, geverifieerd: true };
const { site, href, ...bngTekst } = fixture("1683-herzien-bng");
const bng = { ...bngTekst, tijd: "12:58", t: nu - 120e3, punten: [], bronnen: [{ site, href }], geverifieerd: true };
const dag = { datum, gegenereerd: new Date(nu).toISOString(), items: [bng], filmpjes: [] };
const bewaardSleutel = "nieuwsinkort-bewaard-v3";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(nu);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
});

for (const breedte of [390, 1440]) for (const thema of ["light", "dark"]) {
  test.describe(`${breedte} px, ${thema}`, () => {
    test.use({ viewport: { width: breedte, height: 900 }, colorScheme: thema });

    test("bij een live-storing toont de oude cache alleen samengevat nieuws", async ({ page }) => {
      const linkkaart = { ...heeswijk, geverifieerd: false, alleenLink: true, ai: "Lees bij NOS", samenvatting: "", punten: [] };
      await page.addInitScript((data) => {
        localStorage.setItem("nieuwsinkort-laatste-data", JSON.stringify({ tijd: Date.now() - 60e3, data }));
      }, { ...dag, items: [linkkaart, bng] });
      await page.route("**/data.json**", (route) => route.fulfill({ status: 503 }));
      await page.goto("/#/alles");
      await expect(page.getByText(/Bijwerken lukt even niet/)).toBeVisible();
      await expect(page.locator(ARTIKEL).filter({ hasText: bng.kop })).toBeVisible();
      await expect(page.locator(ARTIKEL).filter({ hasText: heeswijk.kop })).toHaveCount(0);
    });

    test("een bewaard bericht in hercontrole verschijnt niet in gewone zoekresultaten", async ({ page }) => {
      await page.addInitScript(({ sleutel, item, dag }) => {
        localStorage.setItem(sleutel, JSON.stringify([{ item, dag }]));
      }, { sleutel: bewaardSleutel, item: heeswijk, dag: datum });
      await page.route("**/data.json", (route) => route.fulfill({ json: { ...dag, hercontrole: [heeswijk.id] } }));
      await page.goto("/#/alles");
      await expect.poll(() => page.evaluate((sleutel) => JSON.parse(localStorage.getItem(sleutel))[0].item.alleenLink, bewaardSleutel)).toBe(true);
      await page.getByRole("button", { name: breedte === 390 ? "Zoek" : "Zoeken", exact: true }).click();
      await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).fill("Lees bij NOS");
      await expect(page.locator(".zoek-status")).toHaveText(/^0 resultaten\b/);
      await page.goto("/#/bewaard");
      await expect(page.getByRole("heading", { name: "Lees bij NOS", exact: true })).toBeVisible();
    });
  });
}
