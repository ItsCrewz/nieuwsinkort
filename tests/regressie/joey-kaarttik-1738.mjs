import { test, expect } from "@playwright/test";
import { openKaartFeed } from "../../e2e/hulp.mjs";

const alleenLink = (item) => ({
  ...item, geverifieerd: false, alleenLink: true, ai: `Lees bij ${item.bronnen[0].site}`, samenvatting: "", punten: [],
});
const fotoMock = (page) => page.route("**/media/beeld/**", (r) => r.fulfill({
  contentType: "image/svg+xml",
  body: '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576"><rect width="1024" height="576" fill="#456"/></svg>',
}));
const kaarten = {
  hoofdkaart: "article.held",
  kaart: "article.kaart:not(.rij, .kort, .geenbeeld)",
  rij: "article.kaart.rij:not(.besproken-herhaal)",
  "zonder foto": "article.kaart.geenbeeld:not(.kort, .rij)",
};

export function testKaarttik(serveer, fixture, nu) {
  for (const thema of ["light", "dark"]) {
    test.describe(`#1738 touch (${thema})`, () => {
      test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      for (const [soort, selector] of Object.entries(kaarten)) {
        test(`${soort} opent het eigen artikel`, async ({ page }) => {
          const beelden = soort === "zonder foto" ? [] : fixture.beelden;
          const zonderBeeld = beelden.length === 0;
          await page.addInitScript((kleur) => {
            localStorage.setItem("nieuwsinkort-thema", kleur);
            if (!document.startViewTransition) return;
            window.kaartreis = [];
            const start = document.startViewTransition.bind(document);
            document.startViewTransition = (update) => {
              const reis = start(update);
              reis.ready.then(() => {
                if (document.documentElement.dataset.overgang === "open") {
                  window.kaartreis.push(document.querySelector(".detail")?.getAttribute("data-reis"));
                }
              }, () => {});
              return reis;
            };
          }, thema);
          await serveer(page, alleenLink({ ...fixture, beelden, t: +nu }), (items) => items
            .filter((i) => i.bronnen?.length && i.id !== fixture.id)
            .map((i) => alleenLink({ ...i, beeld: undefined, beelden, t: +nu })));
          await fotoMock(page);
          await page.goto("/#/");
          await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
          const kaart = page.locator(selector).first();
          const link = kaart.locator(".verhaal-link");
          const kop = await kaart.locator(".kop").textContent();
          const pad = await link.getAttribute("href");
          expect(pad).toMatch(/^\/bericht\//);
          const bestemming = new URL(pad, page.url()).href;
          await link.tap();
          await expect(page).toHaveURL(bestemming);
          await expect(page.locator(".detail h1")).toHaveText(kop);
          await expect(page.locator(".detail .d-kort, .detail .d-body")).toHaveCount(0);
          await expect(page.locator(".detail .srcrow").first()).toHaveAttribute("target", "_blank");
          if (!zonderBeeld) await expect(page.locator(".detail .d-img img.in").first()).toBeVisible();
          if (await page.evaluate(() => Array.isArray(window.kaartreis))) {
            await expect.poll(() => page.evaluate(() => window.kaartreis)).toEqual([zonderBeeld ? "kop" : "foto"]);
          }
        });
      }
    });

    test(`#1738 kaart op 1440 px, klik en nieuw tabblad (${thema})`, async ({ page, context }) => {
      test.skip(test.info().project.name !== "chromium", "Middelklik en sneltoets worden getoetst in desktop-Chromium");
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.addInitScript((kleur) => localStorage.setItem("nieuwsinkort-thema", kleur), thema);
      const item = alleenLink({ ...fixture, t: +nu });
      const pad = await serveer(page, item);
      await fotoMock(context);
      await page.goto("/#/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
      const link = page.locator(`[data-id="${item.id}"] .verhaal-link`).first();
      await expect(link).toHaveAttribute("href", pad);
      const bestemming = new URL(pad, page.url()).href;
      for (const klik of [{ button: "middle" }, { modifiers: ["ControlOrMeta"] }]) {
        const popupPromise = context.waitForEvent("page");
        await link.click(klik);
        const popup = await popupPromise;
        await expect(popup).toHaveURL(bestemming);
        await expect(popup.locator(".detail h1")).toHaveText(item.kop);
        await popup.close();
        await expect(page).toHaveURL(/\/#\/$/);
      }
      await link.click();
      await expect(page).toHaveURL(bestemming);
      await expect(page.locator(".detail h1")).toHaveText(item.kop);
      await expect(page.locator(".detail .d-img img.in").first()).toBeVisible();
      const bron = page.locator(".detail .srcrow").first();
      await expect(bron).toHaveAttribute("href", item.bronnen[0].href);
      await context.route(item.bronnen[0].href, (r) => r.fulfill({ body: "Bronartikel" }));
      const popupPromise = context.waitForEvent("page");
      await bron.click();
      const popup = await popupPromise;
      await expect(popup).toHaveURL(item.bronnen[0].href);
      await expect(page).toHaveURL(bestemming);
    });
  }

  test.describe("#1738 touch in de kaartfeed", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    for (const [naam, selector] of Object.entries({
      kop: ".nc-body:not(.nc-meet) .nc-title a",
      "Lees verder": ".nc-act a.btn",
    })) {
      test(`${naam} opent het eigen artikel`, async ({ page }) => {
        const item = alleenLink({ ...fixture, t: +nu });
        const pad = await serveer(page, item, () => []);
        await fotoMock(page);
        await openKaartFeed(page);
        const kaart = page.locator(".nf .nc-in").first();
        await expect(kaart.locator("a[href^='https://']")).toHaveCount(0);
        const bestemming = new URL(pad, page.url()).href;
        await kaart.locator(selector).tap();
        await expect(page).toHaveURL(bestemming);
        await expect(page.locator(".detail h1")).toHaveText(item.kop);
      });
    }
  });
}
