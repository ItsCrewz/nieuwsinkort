// Echte fallbackberichten uit public/data.json worden door de browserspec aangeboden.
import { expect } from "@playwright/test";

export async function controleerOverNavigatie(page, fixture) {
  await page.goto("/?q=nieuws#/");
  const bewaard = page.locator("header .kop-bewaard");
  await expect(bewaard).toBeVisible();
  // Een documentkenmerk verdwijnt bij herladen, maar blijft staan bij hashnavigatie.
  await page.evaluate(() => { document.documentElement.dataset.zoekcontext = "behouden"; });
  let documentVerzoeken = 0;
  const telDocument = (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentVerzoeken++; };
  page.on("request", telDocument);
  await bewaard.click();
  await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
  await expect(page).toHaveURL(/\/\?q=nieuws#\/bewaard$/);
  await expect(page.locator("html")).toHaveAttribute("data-zoekcontext", "behouden");
  expect(documentVerzoeken).toBe(0);
  page.off("request", telDocument);

  // build-over.mjs levert de app op /over; Vite serveert hier anders de losse HTML-fallback.
  await page.route(/\/over(?:\.html|\/)?$/, async (route) => {
    const response = await route.fetch({ url: new URL("/", route.request().url()).href });
    await route.fulfill({ response });
  });
  for (const pad of ["/over", "/over/", "/over.html"]) {
    await page.goto(pad);
    await expect(page.locator(".over")).toBeVisible();
    await page.locator("header .kop-bewaard").click();
    await expect(page).toHaveURL(/\/#\/bewaard$/);
    await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
    await expect(page.locator(".over")).toHaveCount(0);
  }
  for (const naam of ["Vandaag", "Rubrieken", "Bewaard"]) {
    await page.goto("/over");
    await page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: naam, exact: true }).click();
    await expect(page).toHaveURL(naam === "Vandaag" ? /\/#\/$/ : naam === "Rubrieken" ? /\/#\/rubrieken$/ : /\/#\/bewaard$/);
    await expect(page.locator(".over")).toHaveCount(0);
  }
  for (const selector of ["header .brand", "footer .brand", ".over-terug a"]) {
    await page.goto("/over");
    await page.locator(selector).click();
    await expect(page.locator(".redactie")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/");
  }
  await page.goto("/over");
  await page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true }).click();
  await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).fill(fixture.items[0].kop);
  await expect(page.locator("#zoek-resultaten article.verhaal").first()).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");
  await expect(page.locator(".over")).toHaveCount(0);
}
