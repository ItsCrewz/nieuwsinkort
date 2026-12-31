import { test, expect } from "@playwright/test";
import { testZoekbediening } from "../tests/regressie/zoekbediening-2812.mjs";
import { eersteArtikel, openKaartFeed } from "./hulp.mjs";
// #2812: geen extra sprong bij openen/terug (page-in na de View Transition, scrollRestoration, kaart centreren) en feed terug na artikel.
// View Transitions bestaan alleen in Chromium: alleen het chromium-project.
// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium", "alleen het chromium-project"); });

// Per frame: scrollY en top van de artikelkop, tot de opname gestopt wordt.
const opname = () => {
  const T = (window.__op = { fr: [], aan: true });
  const lus = () => {
    if (!T.aan) return;
    const h = document.querySelector(".d-title");
    T.fr.push({ y: Math.round(scrollY), h: h ? Math.round(h.getBoundingClientRect().top) : null, up: document.getAnimations().filter((a) => a.animationName === "up" && Number(a.effect?.getTiming().duration) > 0.01).length, pg: !!document.querySelector("main.page-in") });
    requestAnimationFrame(lus);
  };
  requestAnimationFrame(lus);
};
const stop = (page) => page.evaluate(() => { window.__op.aan = false; return window.__op.fr; });

for (const [naam, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobiel", { width: 390, height: 844 }]]) {
  test.describe(naam, () => {
    test.use({ viewport, isMobile: naam === "mobiel", hasTouch: naam === "mobiel" });

    test("zoeken: native wissen, mobiele knop en terug naar zoekveld", async ({ page }) => {
      await testZoekbediening(page, naam === "mobiel");
    });

    test("openen: één artikelpositie, geen .page-in en geen 'up'-animatie na de overgang", async ({ page }) => {
      await page.goto("#/");
      await expect(eersteArtikel(page)).toBeVisible();
      await page.waitForTimeout(1200);
      await page.evaluate(opname);
      await eersteArtikel(page).click();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.waitForTimeout(1500);
      const fr = await stop(page);
      const tops = [...new Set(fr.filter((f) => f.h !== null).map((f) => f.h))];
      expect(tops, `kop-posities ${tops}`).toHaveLength(1);
      expect(fr.some((f) => f.up > 0 || f.pg), "page-in/up gestart").toBe(false);
    });

    test("terug vanaf gescrold overzicht: één scrollstap, geen tussenpositie", async ({ page }) => {
      await page.goto("#/");
      await expect(eersteArtikel(page)).toBeVisible();
      await page.evaluate(() => scrollTo(0, Math.round((document.documentElement.scrollHeight - innerHeight) / 3)));
      await page.waitForTimeout(800);
      const y0 = await page.evaluate(() => Math.round(scrollY));
      expect(y0).toBeGreaterThan(300);
      expect(await page.evaluate(() => history.scrollRestoration)).toBe("manual");
      const link = await page.evaluate(() => {
        for (const el of document.querySelectorAll('article.verhaal a.verhaal-link[href^="/bericht/"]')) {
          const r = el.getBoundingClientRect();
          const x = r.x + 40, y = r.y + 20;
          if (r.bottom < innerHeight - 10 && el.contains(document.elementFromPoint(x, y))) return { x, y };
        }
        throw new Error("Geen aanklikbare artikelkaart in beeld");
      });
      await page.mouse.click(link.x, link.y);
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.waitForTimeout(800);
      await page.evaluate(opname);
      await page.goBack();
      await expect(page.locator(".detail")).toHaveCount(0);
      await page.waitForTimeout(1200);
      const fr = await stop(page);
      const ys = [...new Set(fr.map((f) => f.y))].filter((y) => y !== 0);
      expect(ys, `scrollY-waarden ${ys}`).toEqual([y0]);
    });

    test("terug vanaf de top blijft exact op 0", async ({ page }) => {
      await page.goto("#/");
      await expect(eersteArtikel(page)).toBeVisible();
      await page.waitForTimeout(800);
      await eersteArtikel(page).click();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.locator(".detail .back").click();
      await expect(page.locator(".detail")).toHaveCount(0);
      await page.waitForTimeout(1200);
      expect(await page.evaluate(() => scrollY)).toBe(0);
    });

    test("zonder View Transition blijft de intro-animatie (fallback) en loopt hij één keer", async ({ page }) => {
      await page.addInitScript(() => { document.startViewTransition = undefined; });
      await page.goto("#/");
      await expect(eersteArtikel(page)).toBeVisible();
      await page.waitForTimeout(800);
      await page.evaluate(opname);
      await eersteArtikel(page).click();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.waitForTimeout(1200);
      const fr = await stop(page);
      expect(fr.some((f) => f.pg || f.up > 0)).toBe(true);
      await page.locator(".detail .back").click();
      await expect(page.locator(".detail")).toHaveCount(0);
    });

    test("thema wisselen in een artikel start geen nieuwe intro-animatie", async ({ page }) => {
      await page.goto("#/");
      await expect(eersteArtikel(page)).toBeVisible();
      await eersteArtikel(page).click();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.waitForTimeout(1200);
      await page.evaluate(opname);
      const tema = page.locator("button.tema");
      if (!(await tema.isVisible())) await page.locator("details.leesinstellingen > summary").click();
      await tema.click();
      await page.waitForTimeout(1000);
      const fr = await stop(page);
      expect(fr.some((f) => f.up > 0 || f.pg)).toBe(false);
      const posities = [...new Set(fr.filter((f) => f.h !== null).map((f) => f.h + f.y))];
      expect(posities, "artikelpositie in het document (klikken mag de menuknop in beeld scrollen)").toHaveLength(1);
    });

    test("Lees kaart voor kaart: artikel openen en Terug herstelt de feed op dezelfde kaart; Home en tabs niet", async ({ page }) => {
      await openKaartFeed(page, "#/");
      await page.locator(".nf").evaluate((el) => { const kaarten = el.querySelectorAll(".nc"); el.scrollTop = kaarten[Math.min(17, kaarten.length - 1)].offsetTop; });
      await page.waitForTimeout(700);
      const id = await page.evaluate(() => { const l = [...document.querySelectorAll(".nf .nc")].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 100 && r.top > -innerHeight / 3 && r.top < innerHeight / 2; }); return l[0]?.dataset.id; });
      expect(id).toBeTruthy();
      await page.locator(`.nf .nc[data-id="${id}"] .nc-title a`).first().click();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.locator(".detail .back").click();
      await expect(page.locator(".nf")).toBeVisible();
      await expect.poll(() => page.evaluate(() => { const l = [...document.querySelectorAll(".nf .nc")].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 100 && r.top > -innerHeight / 3 && r.top < innerHeight / 2; }); return l[0]?.dataset.id; })).toBe(id);
      // via de browser-terugknop, vooruit en weer terug
      await page.locator(`.nf .nc[data-id="${id}"] .nc-title a`).first().click();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.goBack();
      await expect(page.locator(".nf")).toBeVisible();
      // Home vanuit het artikel: overzicht, geen feed
      await page.locator(`.nf .nc[data-id="${id}"] .nc-title a`).first().click();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.locator(".topbar a.brand").click();
      await expect(page.locator(".redactie")).toBeVisible();
      await expect(page.locator(".nf")).toHaveCount(0);
    });

    test("vooruit, herladen, deeplink en rubriek na handmatig scrollherstel", async ({ page }) => {
      await page.goto("#/");
      await eersteArtikel(page).click();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      const url = page.url();
      await page.goBack();
      await expect(page.locator(".redactie")).toBeVisible();
      await page.goForward();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.reload();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      expect(await page.evaluate(() => history.scrollRestoration)).toBe("manual");
      await page.goto("about:blank");
      await page.goto(url);
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.locator(".detail .back").click();
      await expect(page.locator(".redactie")).toBeVisible();
      await expect(page.locator(".nf")).toHaveCount(0);
      await page.goto("#/nl");
      await expect(page.locator(".redactie")).toBeVisible();
      expect(await page.evaluate(() => scrollY)).toBe(0);
    });

    test("gewoon artikel openen vanuit het overzicht en Terug belandt niet in de feed", async ({ page }) => {
      await page.goto("#/");
      await eersteArtikel(page).click();
      await expect(page.locator(".detail .d-title")).toBeVisible();
      await page.locator(".detail .back").click();
      await expect(page.locator(".redactie")).toBeVisible();
      await expect(page.locator(".nf")).toHaveCount(0);
    });
  });
}

test("verminderde beweging: geen overgang en geen intro-animatie bij openen", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("#/");
  await expect(eersteArtikel(page)).toBeVisible();
  await page.evaluate(opname);
  await eersteArtikel(page).click();
  await expect(page.locator(".detail .d-title")).toBeVisible();
  await page.waitForTimeout(600);
  const fr = await stop(page);
  expect(fr.some((f) => f.up > 0 || f.pg)).toBe(false);
  expect(new Set(fr.filter((f) => f.h !== null).map((f) => f.h)).size).toBe(1);
});
