import { testKaarttik } from "../tests/regressie/joey-kaarttik-1738.mjs";
import { testDelenFocus } from "../tests/regressie/joey-delen-focus-925.mjs";
import { testDeelactie } from "../tests/regressie/joey-deelactie-680.mjs";
// Gedeelde pagina /bericht/…: de echte Pages Function (met esbuild gebundeld) levert de app-HTML met eigen kop-tags;
// de app toont dan dezelfde artikelweergave als bij openen in de app, met de home erachter (#541). Geen netwerk buiten de dev-server, geen AI.
import { test, expect, devices } from "@playwright/test";
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const { defaultBrowserType, ...iphone } = devices["iPhone 15"];
const BASIS = `http://127.0.0.1:${Number(process.env.PW_PORT) || 4173}`;
const nu = new Date();
const dag = nu.toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
const item = { geverifieerd: true, kop: "Verdachten aangehouden voor mishandeling", ai: "Twee verdachten zijn aangehouden.", samenvatting: "De politie zocht al langer.", punten: ["Eerste punt over de zaak", "Tweede punt over de aanhouding"], cat: "nl", tijd: "10:00", t: nu.getTime(), bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/1" }, { site: "NU.nl", href: "https://nu.nl/artikel/2" }] };
let functie, lijstfunctie, artikelid, env;

test.beforeAll(async () => {
  const bundel = async (bestand) => {
    const { outputFiles } = await build({ entryPoints: [bestand], bundle: true, platform: "browser", format: "esm", write: false, plugins: [{ name: "wasm-stub", setup(b) { b.onResolve({ filter: /\.wasm$/ }, (a) => ({ path: a.path, namespace: "wasm-stub" })); b.onLoad({ filter: /.*/, namespace: "wasm-stub" }, () => ({ contents: "export default {};", loader: "js" })); } }], logLevel: "silent" });
    return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);
  };
  functie = await bundel("functions/bericht/[[pad]].ts");
  lijstfunctie = await bundel("functions/data.json.ts");
  artikelid = await bundel("src/artikelid.ts");
});

// Dagdata met ons testbericht vooraan; /bericht/… via de echte Function, met de dev-server als ASSETS (getransformeerde index.html).
async function serveer(page, bericht = item, pasLijstAan = (items) => items) {
  const statisch = await (await fetch(`${BASIS}/data.json`)).json();
  const data = { ...statisch, gegenereerd: nu.toISOString(), items: [bericht, ...pasLijstAan([{ ...statisch.items[0], t: nu.getTime() }, ...statisch.items.slice(1)])] };
  await page.context().route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort("blockedbyclient"));
  env = { // De Function vraagt het sjabloon op de gevraagde host (nieuwsinkort.nl) op; stuur dat naar de dev-server, nooit naar productie.
    ASSETS: { fetch: (req) => { const u = new URL(typeof req === "string" ? req : req.url); return fetch(BASIS + u.pathname + u.search); } }, NIEUWS: { get: async () => `${dag}\ntag\n${JSON.stringify(data)}` } };
  await page.route("**/data.json", async (route) => {
    if (bericht === item) return route.fulfill({ json: data });
    const r = await lijstfunctie.onRequestGet({ request: new Request(route.request().url()), env });
    await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
  });
  await page.context().route("**/bericht/**", async (route) => {
    const r = await functie.onRequestGet({ request: new Request(route.request().url()), env, waitUntil() {} });
    await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
  });
  return artikelid.artikelPad(bericht, dag);
}

const heeswijk = JSON.parse(readFileSync("tests/regressie/fixtures/1683-heeswijk-dinther.json", "utf8"));
for (const breedte of [390, 1440]) {
  for (const kleur of ["light", "dark"]) {
    test(`#1683 toont bijgewerkt artikel met foto op ${breedte}px (${kleur})`, async ({ page }) => {
      await page.setViewportSize({ width: breedte, height: 900 });
      await page.addInitScript((thema) => localStorage.setItem("nieuwsinkort-thema", thema), kleur);
      const kop = "Toch geen explosief in schuur Heeswijk-Dinther, omwonenden weer thuis";
      const pad = await serveer(page, { ...heeswijk, kop, t: nu.getTime() });
      await page.route("**/media/beeld/**", (route) => route.fulfill({ path: "public/icon-512.png" }));
      let dagdataVerzoeken = 0;
      page.on("request", (r) => { if (new URL(r.url()).pathname === "/data.json") dagdataVerzoeken++; });
      await page.goto(pad);
      await expect(page.locator("html")).toHaveAttribute("data-theme", kleur);
      const artikel = page.locator("article.detail");
      await expect(artikel.getByRole("heading", { name: kop })).toBeVisible();
      await expect(artikel.getByText(heeswijk.samenvatting, { exact: true })).toBeVisible();
      await expect.poll(() => artikel.locator("img").first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      expect(dagdataVerzoeken).toBe(0);
    });

    test(`#1683 toont bronnen terwijl de bijgewerkte samenvatting ontbreekt op ${breedte}px (${kleur})`, async ({ page }) => {
      await page.setViewportSize({ width: breedte, height: 900 });
      await page.addInitScript((thema) => localStorage.setItem("nieuwsinkort-thema", thema), kleur);
      const kop = "Toch geen explosief in schuur Heeswijk-Dinther, omwonenden weer thuis";
      const pad = await serveer(page, { ...heeswijk, kop, t: nu.getTime(), ai: "Lees bij NOS", alleenLink: true,
        geverifieerd: false, samenvatting: "", punten: [], beelden: [] });
      await page.goto(pad);
      await expect(page.locator("html")).toHaveAttribute("data-theme", kleur);
      const bronnenweergave = page.locator("section.detail");
      await expect(bronnenweergave.getByRole("heading", { name: kop })).toBeVisible();
      await expect(bronnenweergave.getByText("Er is nog geen gecontroleerde samenvatting.", { exact: false })).toBeVisible();
      await expect(bronnenweergave.locator(".srcrow").first()).toHaveAttribute("href", heeswijk.bronnen[0].href);
      await expect(page.locator("article.detail")).toHaveCount(0);
    });
  }
}

test("verlopen datum geeft 301 naar de voorpagina", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Playwright kan in WebKit geen 301 teruggeven met route.fulfill");
  await serveer(page);
  const statussen = [];
  page.on("response", (r) => { if (r.url().includes("/bericht/")) statussen.push(r.status()); });
  await page.goto("/bericht/2020-01-01/aaaaaaaa-oud");
  expect(statussen).toEqual([301]);
  await expect(page).toHaveURL(/127\.0\.0\.1:4173\/(#.*)?$/);
});

test.describe("zonder JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("artikel behoudt zijn URL, metadata en enige hoofdkop", async ({ page }) => {
    const pad = await serveer(page);
    expect((await page.goto(pad)).status()).toBe(200);
    await expect(page).toHaveURL(new URL(pad, BASIS).href);
    await expect(page).toHaveTitle(`${item.kop} – Nieuws in Kort`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://nieuwsinkort.nl${pad}`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "max-image-preview:large");
    await expect(page.locator("h1")).toHaveText(item.kop);
  });
});

test.describe("iPhone-emulatie", () => {
  test.use({ ...iphone });
  test.skip(({ browserName }) => browserName === "firefox", "isMobile wordt niet door Firefox ondersteund");

  test("serverpagina bevat title, canonical, OG en JSON-LD in de HTML", async ({ page }) => {
    const pad = await serveer(page);
    // ruwe HTML zoals een crawler hem ziet (geen JS)
    const r = await functie.onRequestGet({ request: new Request(`https://nieuwsinkort.nl${pad}`), env, waitUntil() {} });
    const html = await r.text();
    expect(r.status).toBe(200);
    expect(html).toContain(`<title>${item.kop} – Nieuws in Kort</title>`);
    expect(html).toContain(`<link rel="canonical" href="https://nieuwsinkort.nl${pad}" />`);
    expect(html).toContain(`<meta property="og:title" content="${item.kop}" />`);
    expect(html).toContain('"@type":"NewsArticle"');
    expect(html).toContain('<meta name="robots" content="max-image-preview:large"');
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain(`<h1>${item.kop}</h1>`);
  });

  test("gedeelde pagina toont dezelfde artikelweergave als in de app, met home erachter", async ({ page }) => {
    const pad = await serveer(page);
    // 1. in de app: open het artikel
    await page.goto("/#/");
    await expect(page.locator(".topbar")).toBeVisible();
    await page.evaluate((id) => { window.location.hash = `#/bericht/${id}`; }, artikelid.artikelId(item));
    await expect(page.locator("article.detail")).toBeVisible();
    await expect(page).toHaveTitle(`${item.kop} – Nieuws in Kort`);
    await expect(page.locator("article.detail .d-lead")).toBeVisible();
    const inApp = await page.locator("article.detail").evaluate((el) => ({ klasse: el.className, tekst: el.innerText, stijl: getComputedStyle(el.querySelector(".d-title")).fontSize + getComputedStyle(el).maxWidth, koppen: [...el.querySelectorAll("h1,h2")].map((h) => h.textContent) }));
    // 2. gedeelde pagina
    expect((await page.goto(pad)).status()).toBe(200);
    await expect(page.locator("article.detail")).toBeVisible();
    await expect(page).toHaveURL(new URL(pad, BASIS).href);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://nieuwsinkort.nl${pad}`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "max-image-preview:large");
    await expect(page).toHaveTitle(`${item.kop} – Nieuws in Kort`);
    await expect(page.locator("article.detail .d-lead")).toBeVisible();
    const gedeeld = await page.locator("article.detail").evaluate((el) => ({ klasse: el.className, tekst: el.innerText, stijl: getComputedStyle(el.querySelector(".d-title")).fontSize + getComputedStyle(el).maxWidth, koppen: [...el.querySelectorAll("h1,h2")].map((h) => h.textContent) }));
    expect(gedeeld).toEqual(inApp);
    await expect(page.locator(".topbar")).toBeVisible(); // zelfde kop/header als de app
    await expect(page.getByRole("link", { name: /NOS/ }).first()).toBeVisible();
    // 3. server-HTML-tags blijven staan
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", `https://nieuwsinkort.nl${pad}`);
    // 4. sluiten gaat naar de home (overzicht), niet uit de site
    await page.getByRole("button", { name: "Terug naar het nieuws" }).click();
    await expect(page.locator("article.detail")).toHaveCount(0);
    await expect(page).toHaveURL(/\/#\/$/);
    await expect(page.locator("article.verhaal h2.kop").first()).toBeVisible(); // overzicht met nieuwsinhoud
    await expect(page).toHaveTitle("Nieuws in Kort - Het nieuws van vandaag samengevat");
    await page.evaluate(() => { window.location.hash = "#/tech"; });
    await expect(page).toHaveTitle("Tech & AI · Nieuws in Kort");
    await page.evaluate(() => { window.location.hash = "#/bericht/onbekend"; });
    await expect(page).toHaveTitle("Nieuws in Kort - Het nieuws van vandaag samengevat");
    await expect(page.locator(".topbar")).toBeVisible();
  });

  test("onbekend artikel-id toont nieuwsinhoud op de achtergrond", async ({ page }) => {
    await serveer(page);
    await page.goto("/#/bericht/onbekend");
    await expect(page.locator(".topbar")).toBeVisible();
    await expect(page.locator("article.verhaal h2.kop").first()).toBeVisible({ timeout: 5000 });
  });

  test("deel-icoon: SVG, in de actiebalk bovenaan, tapdoel >= 44px", async ({ page }) => {
    const pad = await serveer(page);
    await page.goto(pad);
    const knop = page.getByRole("button", { name: "Deel dit bericht" });
    await expect(knop).toBeVisible();
    await expect(knop.locator("svg")).toHaveCount(2); // twee gestapelde SVG's: deel-icoon en vinkje (ic-deel/ic-ok)
    expect((await knop.innerText()).trim()).toBe(""); // geen tekst meer
    // #2812: geen zwevende balk meer; de deelknop zit in de actiebalk (.d-top) van de artikelpagina
    expect(await knop.evaluate((e) => !!e.closest(".d-top .d-acties") && !e.closest(".bronnen-balk"))).toBe(true);
    const b = await knop.boundingBox();
    // Een CSS-pixel kan door de browser als 43,999996 uit een transformatie komen.
    expect(b.width).toBeGreaterThanOrEqual(44 - 0.001);
    expect(b.height).toBeGreaterThanOrEqual(44 - 0.001);
    // staat bovenaan in beeld (naast "Terug"), binnen het scherm
    const vp = page.viewportSize();
    expect(b.x + b.width).toBeLessThanOrEqual(vp.width); expect(b.y + b.height).toBeLessThanOrEqual(vp.height);
    await expect(knop).toBeInViewport();
  });

  test("deelknop roept navigator.share aan met onze URL", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { configurable: true, value: async (d) => { window.gedeeld = d; } });
      Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    });
    const pad = await serveer(page);
    await page.goto(pad);
    await page.getByRole("button", { name: "Deel dit bericht" }).click();
    await expect.poll(() => page.evaluate(() => window.gedeeld)).toEqual({ title: item.kop, url: `https://nieuwsinkort.nl${pad}` });
  });

  test("zonder Web Share: kopieert de link met toast; faalt kopiëren, dan invoerveld", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (u) => { if (window.weiger) throw new Error("geweigerd"); window.gekopieerd = u; } } });
    });
    const pad = await serveer(page);
    await page.goto(pad);
    const knop = page.getByRole("button", { name: "Deel dit bericht" });
    const toast = page.locator(".deel-melding"), status = page.locator(".deel-status");
    await knop.click();
    await expect(toast).toHaveText(/^Link gekopieerd/);
    await expect(page.locator(".deel-knop.ok")).toHaveCount(1);
    expect(await page.evaluate(() => window.gekopieerd)).toBe(`https://nieuwsinkort.nl${pad}`);
    // toastverloop: na ~2 s weg (vinkje terug, toast onzichtbaar) en de live-regio gaat leeg
    await expect(page.locator(".deel-melding.toon")).toHaveCount(0, { timeout: 3500 });
    await expect(page.locator(".deel-knop.ok")).toHaveCount(0);
    await expect(status).toHaveText("");
    // herhaald kopiëren meldt opnieuw (de live-regio was tussendoor leeg)
    await knop.click();
    await expect(status).toHaveText(/^Link gekopieerd/);
    await page.evaluate(() => { window.weiger = true; });
    await knop.click();
    await expect(toast).toContainText("Kopieer handmatig");
    await expect(page.getByRole("textbox", { name: "Link om handmatig te kopiëren" })).toBeVisible();
  });
});

testDeelactie(serveer, () => artikelid, item);

testDelenFocus(serveer, () => artikelid, item);

testKaarttik(serveer, heeswijk, nu);
