import { test, expect } from "@playwright/test";
import { openKaartFeed, eersteArtikel } from "./hulp.mjs";

// CSS gesplitst (css-kritiek): de beweging-CSS laadt na de eerste paint en wordt dan toegepast; zonder dat bestand rendert de pagina nog correct.
// Draait in het chromium-project op de dev-server (uitgesteld.css wordt daar ook los geladen). De transities zitten op de kaartfeed (.nc-title a): die opent via "Lees kaart voor kaart".
// Fixture-data, externe verzoeken geblokkeerd. Lokaal zonder Playwright-chromium: PW_CHROME=/usr/bin/google-chrome.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });

const blokkeerExtern = (page) => page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort("blockedbyclient"));
const duur = (page, sel) => page.evaluate((s) => getComputedStyle(document.querySelector(s)).transitionDuration, sel);
const isUitgesteld = (url) => /uitgesteld/.test(url);

test("na laden wordt de uitgestelde beweging-CSS toegepast", async ({ page }) => {
  await blokkeerExtern(page);
  await openKaartFeed(page);
  // .nc-title a krijgt zijn transition (140ms) pas uit uitgesteld.css
  await expect.poll(() => duur(page, ".nc-title a"), { timeout: 10000 }).toBe("0.14s");
  await expect.poll(() => page.evaluate(() => [...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => r.name === "svup"); } catch { return false; } }))).toBe(true);
});

test("zonder de uitgestelde CSS rendert de pagina nog correct (geen beweging, wel layout)", async ({ page }) => {
  await blokkeerExtern(page);
  await page.route(isUitgesteld, (route) => route.abort("failed"));
  const mislukt = page.waitForEvent("requestfailed", (r) => isUitgesteld(r.url())); // de idle-import is geprobeerd en mislukt
  await openKaartFeed(page);
  await mislukt;
  expect(await duur(page, ".nc-title a")).toBe("0s");
  const m = await page.evaluate(() => {
    const kaart = document.querySelector(".nf .nc").getBoundingClientRect();
    const nf = document.querySelector(".nf");
    return { kaart: [Math.round(kaart.width), Math.round(kaart.height)], snap: getComputedStyle(nf).scrollSnapType, breedte: document.documentElement.scrollWidth };
  });
  expect(m.kaart[0]).toBeGreaterThan(300);
  expect(m.kaart[1]).toBeGreaterThan(300);
  expect(m.snap).toMatch(/y/);
  expect(m.breedte).toBeLessThanOrEqual(390);
});

// Op de voorpagina: de kaartfeed zelf verschuift wel als hij geopend wordt vóór de uitgestelde CSS (nc-head 1415 -> 2764 px, zie rapport).
test("laden van de uitgestelde CSS veroorzaakt geen layoutverschuiving op de voorpagina", async ({ page }) => {
  await blokkeerExtern(page);
  // Artikelbeelden krijgen een vast stand-in: een mislukte of late afbeelding verschuift de lay-out ook zonder CSS-wissel, en dat meet deze test niet (Home opent nu met het best gedekte verhaal, dat een beeld heeft).
  await page.route((u) => /\/media\/beeld\/|\.(jpe?g|png|webp)(\?|$)/.test(u.href), (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#94A3B8"/></svg>' }));
  await page.addInitScript(() => {
    window.__cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
  });
  // De stylesheet wordt vastgehouden tot de voorpagina staat: zo meet de test echt de verschuiving door het binnenkomen van de sheet.
  let vrij; const poort = new Promise((r) => { vrij = r; });
  await page.route(isUitgesteld, async (route) => { await poort; await route.continue(); });
  await page.goto("#/");
  await expect(eersteArtikel(page)).toBeVisible();
  const sheetErIs = () => page.evaluate(() => [...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => r.name === "svup"); } catch { return false; } }));
  expect(await sheetErIs()).toBe(false);
  const plek = () => page.evaluate(() => [".held", ".besproken", ".sectiekop"].map((q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r ? [r.left, r.top + scrollY, r.width, r.height].map(Math.round) : null; }));
  const voor = await plek();
  await page.evaluate(() => { window.__cls = 0; });
  vrij();
  await expect.poll(sheetErIs, { timeout: 10000 }).toBe(true);
  await expect.poll(() => duur(page, "article.verhaal a.verhaal-link, .brand"), { timeout: 10000 }).not.toBe("");
  expect(await plek()).toEqual(voor);
  expect(await page.evaluate(() => window.__cls)).toBeLessThan(0.01);
});
