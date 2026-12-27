import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test.use({ timezoneId: "UTC" });
const bron = JSON.parse(readFileSync("public/data.json", "utf8"));

test.beforeEach(async ({ page }) => {
  const nu = Date.parse("2026-10-28T12:00:00Z");
  await page.clock.install({ time: nu });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (route) => route.abort());
  const data = structuredClone(bron);
  data.gegenereerd = new Date(nu).toISOString();
  const koppen = ["Alpha nieuws", "Alphabeta nieuws", "Ander nieuws", "Alpha oud"];
  data.items = koppen.map((kop, i) => ({ ...data.items[i], cat: "nl", kop, ai: i === 2 ? "Alpha." : `${kop}.`, samenvatting: i === 2 ? "Alpha." : `${kop}.`, punten: [], tijd: i === 3 ? "09:00" : "10:00", t: Date.parse(`2026-10-28T${i === 3 ? "09" : "10"}:00:00Z`), bronnen: [{ site: "AD", href: `https://example.com/${i}` }], beelden: [] }));
  await page.route("**/data.json", (route) => route.fulfill({ json: data }));
  await page.goto("/#/alles");
  await page.getByRole("button", { name: "Zoeken", exact: true }).click();
  await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).fill("Alpha");
  await page.locator(".zoek-filters-knop").click(); // filters staan achter de knop Filters
  await page.getByLabel("Vanaf").fill("2026-10-28T10:00");
});

test("publicatietijd met alleen koppen", async ({ page }) => {
  await expect(page.locator(".zoek-status")).toContainText("3 resultaten");
  await page.getByRole("combobox", { name: /Zoeken in/ }).selectOption("koppen");
  await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
});

test("publicatietijd met hele woorden", async ({ page }) => {
  await expect(page.locator(".zoek-status")).toContainText("3 resultaten");
  await page.getByLabel("Alleen hele woorden").check();
  await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
});

test("publicatietijd met OF-zoektermen", async ({ page }) => {
  await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).fill("Alpha Ander");
  await expect(page.locator(".zoek-status")).toContainText("1 resultaat");
  await page.getByLabel("Vind één van de zoektermen (OF)").check();
  await expect(page.locator(".zoek-status")).toContainText("3 resultaten");
});
