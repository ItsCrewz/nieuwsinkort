import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

const film = JSON.parse(readFileSync(new URL("../tests/regressie/fixtures/video-miniatuur-790.json", import.meta.url), "utf8"));
const youtube = "https://www.youtube-nocookie.com";
const beeld = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#923"/></svg>';
const films = Array.from({ length: 5 }, (_, i) => {
  const id = i === 0 ? "Q43HA26tzlY" : `testfilm${i}`;
  return {
    ...film, titel: `Filmpje ${i + 1}`, soort: "short", href: `https://www.youtube.com/watch?v=${id}`,
    embed: `${youtube}/embed/${id}`, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
});

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await page.route("https://i.ytimg.com/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: beeld }));
  await page.route(`${youtube}/embed/**`, (r) => r.fulfill({ contentType: "text/html", body: "<button>Afspelen</button>" }));
  await page.route("**/data.json*", async (r) => {
    const data = await (await r.fetch()).json();
    data.gegenereerd = new Date().toISOString();
    data.filmpjes = films.map((v, i) => ({ ...v, t: Date.now() - i * 1000 }));
    await r.fulfill({ json: data });
  });
  await page.addInitScript(() => {
    window.filmreizen = [];
    window.viewTransitions = 0;
    if (document.startViewTransition) {
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = (...args) => { window.viewTransitions++; return start(...args); };
    }
    const animeer = Element.prototype.animate;
    Element.prototype.animate = function (frames, opties) {
      const animatie = animeer.call(this, frames, opties);
      if (this.classList.contains("film-reis")) {
        void animatie.finished.then(() => {
          window.filmreizen.push({ src: this.src, frames, duur: opties.duration });
        }, () => {});
      }
      return animatie;
    };
  });
});

const kaartknop = (page) => page.getByRole("button", { name: "Speel af: Filmpje 1", exact: true });
const reizen = (page) => page.evaluate(() => window.filmreizen);

for (const breedte of [375, 768, 1280]) {
  for (const thema of ["light", "dark"]) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      const touch = breedte !== 1280;
      const beweegt = reducedMotion === "no-preference";
      test.describe(`${breedte} px, ${thema}, ${reducedMotion}`, () => {
        test.use({ viewport: { width: breedte, height: 900 }, hasTouch: touch, reducedMotion });
        test("opent en sluit met toetsenbord", async ({ page }) => {
          await page.addInitScript((stand) => localStorage.setItem("nieuwsinkort-thema", stand), thema);
          await page.goto("/#/filmpjes");
          await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
          const knop = kaartknop(page);
          const duim = page.locator(".vthumb img").first();
          await expect.poll(() => duim.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
          // Bereik de kaart via Tab en activeer haar met Enter.
          for (let i = 0; i < 35 && !(await knop.evaluate((el) => el === document.activeElement)); i++) {
            await page.keyboard.press("Tab");
          }
          await expect(knop).toBeFocused();
          await page.keyboard.press("Enter");
          const dialoog = page.getByRole("dialog");
          await expect(dialoog).toBeVisible();
          await expect(dialoog.locator('iframe[title="Filmpje 1"]')).toBeVisible();
          if (beweegt) {
            await expect.poll(() => reizen(page)).toHaveLength(1);
            const [heen] = await reizen(page);
            expect(heen.duur).toBe(240);
            expect(heen.frames[0].transform).not.toBe(heen.frames[1].transform);
          }
          await expect(page.locator(".film-reis")).toHaveCount(0);
          await expect(dialoog.locator(touch ? ".feed-scroll" : "iframe")).toHaveCSS("opacity", "1");
          const sluitknop = dialoog.getByRole("button", { name: touch ? "Sluit de filmpjes" : "Sluiten", exact: true });
          for (let i = 0; i < 15 && !(await sluitknop.evaluate((el) => el === document.activeElement)); i++) {
            await page.keyboard.press(touch ? "Tab" : "Shift+Tab");
          }
          await expect(sluitknop).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(dialoog).toHaveCount(0);
          await expect(page).toHaveURL(/#\/filmpjes$/);
          await expect(knop).toBeFocused();
          const log = await reizen(page);
          expect(log).toHaveLength(beweegt ? 2 : 0);
          if (beweegt) {
            expect(log[1].duur).toBe(180);
            expect(log[1].frames).toEqual([...log[0].frames].reverse());
          }
          expect(await page.evaluate(() => window.viewTransitions)).toBe(0);
        });
      });
    }
  }
}

test("browserterug sluit de speler en ruimt de miniatuur op", async ({ page }) => {
  await page.goto("/#/filmpjes");
  await expect.poll(() => page.locator(".vthumb img").first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  const knop = kaartknop(page);
  await knop.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/filmpjes$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".film-reis")).toHaveCount(0);
  await expect(knop).toBeFocused();
});

for (const breedte of [375, 768]) {
  test.describe(`Terug naar de actieve kaart op ${breedte} px`, () => {
    test.use({ viewport: { width: breedte, height: 900 }, hasTouch: true });
    test("volgt de geschoven feed en gebruikt een fade buiten beeld", async ({ page }) => {
      await page.goto("/#/filmpjes");
      await expect.poll(() => page.locator(".vthumb img").first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      const doel = breedte === 768 ? 1 : 4;
      const duim = page.locator(".vthumb img").nth(doel);
      if (breedte === 768) await expect.poll(() => duim.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      await kaartknop(page).tap();
      await expect.poll(() => reizen(page)).toHaveLength(1);
      await expect(page.locator(".film-reis")).toHaveCount(0);
      const scroller = page.locator(".feed-scroll");
      await scroller.evaluate((el, i) => { el.scrollTop = i * el.clientHeight; }, doel);
      await expect(page.locator(".fslide[aria-current=true]")).toHaveAttribute("data-i", String(doel));
      await expect(page).toHaveURL(new RegExp(`/yt-testfilm${doel}$`));
      await page.getByRole("button", { name: "Sluit de filmpjes" }).tap();
      await expect(page).toHaveURL(/#\/filmpjes$/);
      const log = await reizen(page);
      expect(log).toHaveLength(breedte === 768 ? 2 : 1);
      if (breedte === 768) expect(log[1].src).toBe(films[doel].thumb);
    });
  });
}
