import { test, expect } from "@playwright/test";
import { build } from "esbuild";

const nu = Date.now();
const tegenwoordigeDag = new Date(nu).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
const item = {
  cat: "haarlem", kop: "Gemeente opent bibliotheek in Haarlem",
  ai: "Inwoners kunnen er vanaf volgende week boeken lenen.",
  samenvatting: "De gemeente organiseert op de openingsdag een rondleiding door het gebouw.",
  punten: [], tijd: "10:00", geverifieerd: true, t: nu, bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/1603" }],
};
let onRequestGet;
test.beforeAll(async () => {
  const { outputFiles } = await build({ entryPoints: ["functions/[rubriek].ts"], bundle: true, platform: "browser", format: "esm", write: false });
  ({ onRequestGet } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`));
});

async function serveer(context, basis) {
  const data = { gegenereerd: new Date(nu).toISOString(), items: [item],
    datum: tegenwoordigeDag, filmpjes: [] };
  const env = {
    ASSETS: { fetch: (req) => fetch(new URL(req.url).href) },
    NIEUWS: { get: async () => `${tegenwoordigeDag}\ntag\n${JSON.stringify(data)}` },
  };
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort("blockedbyclient"));
  await context.route("**/data.json", (route) => route.fulfill({ json: data }));
  await context.route(`${basis}/haarlem`, async (route) => {
    const r = await onRequestGet({ request: new Request(route.request().url()), env, waitUntil() {} });
    await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
  });
}

async function controleerKop(page, basis) {
  expect((await page.goto(`${basis}/haarlem`)).status()).toBe(200);
  await expect(page).toHaveURL(`${basis}/haarlem`);
  await expect(page).toHaveTitle("Haarlem · Nieuws in Kort");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://nieuwsinkort.nl/haarlem");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "max-image-preview:large");
}

test.describe("zonder JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("Haarlem bevat links en metadata in de server-HTML", async ({ page, context, baseURL }) => {
    await serveer(context, baseURL);
    await controleerKop(page, baseURL);
    await expect(page.locator("h1")).toHaveText("Haarlem");
    await expect(page.getByRole("link", { name: item.kop })).toHaveAttribute("href", /^\/bericht\//);
  });
});

for (const breedte of [390, 1440]) {
  for (const thema of ["light", "dark"]) {
    test(`Haarlem in de app op ${breedte}px (${thema})`, async ({ page, context, baseURL }) => {
      await page.setViewportSize({ width: breedte, height: 900 });
      await page.addInitScript((waarde) => localStorage.setItem("nieuwsinkort-thema", waarde), thema);
      await serveer(context, baseURL);
      await controleerKop(page, baseURL);
      await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
      await expect(page.locator(".topbar")).toBeVisible();
      await expect(page.getByRole("heading", { name: item.kop, exact: true })).toBeVisible();
      await expect(page.locator("h1")).toHaveText("Haarlem");
      await expect(page.locator(".rubriek-server")).toHaveCount(0);
      await page.getByRole("tab", { name: "Home" }).click();
      await expect(page).toHaveURL(`${baseURL}/#/`);
      await page.goBack();
      await expect(page).toHaveURL(`${baseURL}/haarlem`);
      await expect(page).toHaveTitle("Haarlem · Nieuws in Kort");
    });
  }
}
