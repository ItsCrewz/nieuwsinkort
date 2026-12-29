import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const fixture = JSON.parse(readFileSync("tests/regressie/fixtures/zoeken-1629.json", "utf8"));
const basis = JSON.parse(readFileSync("public/data.json", "utf8"));
const items = fixture.items.map((i) => ({ ai: "", samenvatting: "", punten: [], ...i }));

test("#1629: zoeken vanuit Showbizz doorzoekt alles; filters alleen zelfgekozen en wisbaar", async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.clock.install({ time: Date.parse(fixture.gegenereerd) });
  await page.route("**/data.json", (route) => route.fulfill({ json: { ...basis, gegenereerd: fixture.gegenereerd, items, filmpjes: [] } }));
  await page.goto("/#/showbizz");
  await expect(page.locator("article.verhaal").first()).toBeVisible();
  const smal = page.viewportSize().width <= 1020;
  await (smal ? page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true }) : page.getByRole("button", { name: "Zoeken", exact: true })).click();
  // Leeg zoekscherm: niets van de pagina eronder.
  await expect(page.locator("main")).toBeHidden();
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await invoer.fill("vuurwerk");
  await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(7);
  await expect(page.locator("#zoek-resultaten mark").first()).toBeVisible();
  await expect(page.locator(".zoek-chip")).toHaveCount(0);
  await page.locator(".zoek-filters-knop").click();
  await page.getByRole("combobox", { name: "Rubriek" }).selectOption("showbizz");
  await expect(page.locator(".zoek-leeg")).toContainText("Controleer de spelling");
  await page.getByRole("button", { name: "Wis filter Showbizz" }).click();
  await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(7);
  await page.locator(".zoek-filters-knop").click();
  // Een resultaat openen toont alleen het artikel; terug toont weer de resultaten.
  await page.locator("#zoek-resultaten article.verhaal a.verhaal-link").first().click();
  await expect(page.locator(".zoek-formulier")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(7);
});

test("#1629: ook een bewaard bericht van een eerdere dag is vindbaar en terug komt bij de resultaten", async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.clock.install({ time: Date.parse(fixture.gegenereerd) });
  await page.route("**/data.json", (route) => route.fulfill({ json: { ...basis, gegenereerd: fixture.gegenereerd, items, filmpjes: [] } }));
  const oud = { cat: "nl", kop: "Vuurwerkshow van vorige week", ai: "Een show.", samenvatting: "Een show.", punten: [], tijd: "20:00", id: "abcd1234", geverifieerd: true, bronnen: [{ site: "NOS", href: "https://nos.nl/a" }] };
  await page.addInitScript((b) => localStorage.setItem("nieuwsinkort-bewaard-v3", b), JSON.stringify([{ item: oud, dag: "2026-12-22" }]));
  await page.goto("/#/");
  await expect(page.locator("article.verhaal").first()).toBeVisible();
  const smal = page.viewportSize().width <= 1020;
  await (smal ? page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true }) : page.getByRole("button", { name: "Zoeken", exact: true })).click();
  await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).fill("vuurwerk");
  await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(8);
  const resultaat = page.locator("#zoek-resultaten article.verhaal").filter({ hasText: "vorige week" });
  await expect(resultaat).toContainText("22 december 2026");
  await resultaat.locator("a.verhaal-link").click();
  await expect(page.locator(".detail .d-title")).toHaveText(oud.kop);
  await page.locator(".detail .back").first().click();
  await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(8);
});
