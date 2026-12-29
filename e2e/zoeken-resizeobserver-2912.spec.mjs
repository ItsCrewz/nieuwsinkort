import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { frames } from "./hulp.mjs";

const fixture = JSON.parse(readFileSync("public/data.json", "utf8"));
test.use({ reducedMotion: "reduce", serviceWorkers: "block" });

for (const breedte of [390, 1440]) {
  test(`Zoeken op ${breedte}px geeft geen console- of paginafouten`, async ({ page }) => {
    const fouten = [];
    page.on("console", (m) => { if (m.type() === "error") fouten.push(m.text()); });
    page.on("pageerror", (e) => fouten.push(e.message));
    await page.exposeFunction("noteerZoekfout", (m) => fouten.push(m));
    await page.addInitScript(() => {
      window.addEventListener("error", (e) => {
        if (e.message) window.noteerZoekfout(e.message);
      });
    });

    const tijd = new Date("2026-12-28T09:50:00Z");
    await page.clock.setFixedTime(tijd);
    const items = fixture.items.map((it, i) => ({
      ...it,
      kop: i === 0 ? "Testrubriek Haarlem vernieuwt het station" : it.kop,
      t: tijd.getTime() - 60000,
      beelden: [],
      ...("beeld" in it ? { beeld: "" } : {}),
    }));
    const data = {
      ...fixture,
      gegenereerd: "2026-12-28T09:45:00Z",
      items,
      filmpjes: [],
      weer: {
        plaats: "Nederland", bijgewerkt: "10:45", verwachting: "Droog.", waarschuwing: "",
        nu: { temp: 10, omschrijving: "Bewolkt" },
        vandaag: { min: 6, max: 11, neerslagkans: 90, wind: "W 5 Bft" },
        dagen: [], bronnen: [],
      },
    };
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (r) => r.fulfill({ status: 204, body: "" }));
    await page.route(/\/data\.json(?:\?.*)?$/, (r) => r.fulfill({ json: data }));
    await page.setViewportSize({ width: breedte, height: 900 });
    await page.goto("/");
    await expect(page.locator("header .wx-knop")).toBeVisible();
    await expect(page.locator("article.verhaal").first()).toBeVisible();
    await frames(page, 3);

    const knop = breedte <= 1020
      ? page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true })
      : page.getByRole("button", { name: "Zoeken", exact: true });
    await knop.click();
    const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
    await invoer.fill("Testrubriek");
    await expect(page.locator("#zoek-resultaten article.verhaal").first()).toBeVisible();
    await frames(page, 5);
    await invoer.fill("onvindbarezoekterm2912");
    await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(0);
    await frames(page, 5);
    await invoer.fill("");
    await frames(page, 5);
    await page.getByRole("button", { name: "Sluiten", exact: true }).click();
    await expect(page.locator("header .wx-plaats")).toHaveJSProperty("hidden", breedte === 390);
    await frames(page, 5);
    expect(fouten).toEqual([]);
  });
}
