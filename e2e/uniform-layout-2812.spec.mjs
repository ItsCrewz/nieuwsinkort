import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { controleerOverNavigatie } from "../tests/regressie/1590-over-navigatie.mjs";
import { animatiesKlaar } from "./hulp.mjs";

// Echte berichtfixture; videoverkeer is voor deze navigatiecontrole niet nodig.
const fixture = JSON.parse(readFileSync("public/data.json", "utf8"));
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test("Filmpjes houdt de rubriekenbalk gelijk en opent Bewaard", async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  const filmpjes = fixture.filmpjes.map((v) => ({ ...v, t: Date.now() - 60000 }));
  await page.route("**/data.json*", (r) => r.fulfill({ json: { ...fixture, gegenereerd: new Date().toISOString(), items: fixture.items.map((it) => ({ ...it, t: Date.now() - 60000 })), filmpjes } }));
  await page.goto("/#/");
  await expect(page.locator(".redactie")).toBeVisible();
  const home = await page.locator(".nf-tabs").boundingBox();
  await page.goto("/#/filmpjes");
  await expect(page.locator(".pagina-video .fpill")).toBeVisible();
  const film = await page.locator(".nf-tabs").boundingBox();
  expect(film.y).toBe(home.y);
  expect(film.height).toBe(home.height);
  await page.locator(".pagina-video .fpill").click();
  await expect(page.locator(".fsheet")).toBeVisible();
  await page.locator(".scrim").dispatchEvent("click");
  await expect(page.locator(".fsheet")).toBeHidden();
  await page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Bewaard" }).click();
  await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
});

// Dezelfde echte fixture controleert de headerposities en zoekresultaten vanaf detail en Over.
test.describe("Zoeken vanuit de gedeelde desktopheader", () => {
  test.use({ viewport: { width: 1440, height: 1000 }, hasTouch: false, isMobile: false });
  test("artikel en Over houden de knoppen vast en openen nieuwsresultaten", async ({ page }) => {
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
    await page.route("**/data.json*", (r) => r.fulfill({ json: { ...fixture, gegenereerd: new Date().toISOString(), items: fixture.items.map((it) => ({ ...it, t: Date.now() - 60000 })) } }));
    await page.goto("/#/");
    await expect(page.locator("article.verhaal").first()).toBeVisible();
    const posities = () => page.locator(".ctrls > button,.ctrls > details,.zoek-knop").evaluateAll((els) => els.map((el) => ({ naam: el.getAttribute("aria-label") || el.className, x: el.getBoundingClientRect().x })).sort((a, b) => a.naam.localeCompare(b.naam)));
    const home = await posities();
    await page.locator("article.verhaal a.verhaal-link").first().click();
    await expect(page.locator(".detail")).toBeVisible();
    expect(await posities()).toEqual(home);
    await expect(page.locator(".nf-tabs")).toHaveCount(0);
    expect((await page.locator(".detail").boundingBox()).width).toBeLessThanOrEqual(720);
    for (const over of [false, true]) {
      if (over) {
        await page.goto("/#/over");
        await expect(page.locator(".over")).toBeVisible();
        expect(await posities()).toEqual(home);
      }
      await page.getByRole("button", { name: "Zoeken", exact: true }).click();
      const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
      await invoer.pressSequentially(fixture.items[0].kop, { delay: 5 });
      await expect(invoer).toHaveValue(fixture.items[0].kop);
      await expect(page.locator("#zoek-resultaten article.verhaal").first()).toBeVisible();
      await expect(page.locator(".detail,.over")).toHaveCount(0);
      await expect(invoer).toBeFocused();
      await page.getByRole("button", { name: "Sluiten", exact: true }).click();
    }
  });
});

for (const breedte of [360, 390, 768, 1440]) {
  for (const thema of ["light", "dark"]) {
    test(`Headerknoppen blijven bereikbaar op ${breedte}px in ${thema}`, async ({ page }) => {
      await page.setViewportSize({ width: breedte, height: 1000 });
      const fouten = [];
      page.on("pageerror", (fout) => fouten.push(fout.message));
      await page.addInitScript((waarde) => localStorage.setItem("nieuwsinkort-thema", waarde), thema);
      await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
      await page.route("**/data.json*", (r) => r.fulfill({ json: { ...fixture, gegenereerd: new Date().toISOString(), items: fixture.items.map((it) => ({ ...it, t: Date.now() - 60000 })) } }));
      for (const over of [false, true]) {
        await page.goto("/#/");
        await expect(page.locator("article.verhaal").first()).toBeVisible();
        if (over) await page.goto("/#/over");
        else await page.locator("article.verhaal a.verhaal-link").first().click();
        await expect(page.locator(over ? ".over" : ".detail")).toBeVisible();
        await page.evaluate((waarde) => document.documentElement.dataset.theme = waarde, thema);
        const knoppen = page.locator(".topbar .brand,.ctrls > button,.leesinstellingen > summary,.zoek-knop");
        const vakken = await knoppen.evaluateAll((els) => els.filter((el) => el.getClientRects().length > 0).map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x, y, width, height };
        }));
        for (let i = 0; i < vakken.length; i++) {
          const a = vakken[i];
          expect(a.x).toBeGreaterThanOrEqual(0);
          expect(a.x + a.width).toBeLessThanOrEqual(breedte);
          for (const b of vakken.slice(i + 1)) {
            expect(a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height).toBe(true);
          }
        }
        const bionic = page.getByRole("button", { name: "Bionic reader (focuslezen)", exact: true });
        const aan = await bionic.getAttribute("aria-pressed");
        await bionic.click();
        await expect(bionic).toHaveAttribute("aria-pressed", aan === "true" ? "false" : "true");
        await page.getByLabel("Leesinstellingen", { exact: true }).click();
        await expect(page.locator(".leesinstellingen")).toHaveAttribute("open", "");
        await page.getByLabel("Leesinstellingen", { exact: true }).click();
        const donker = page.getByRole("button", { name: "Donkere modus", exact: true });
        await donker.click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", thema === "dark" ? "light" : "dark");
        await donker.click();
        await (breedte <= 1020
          ? page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true })
          : page.getByRole("button", { name: "Zoeken", exact: true })).click();
        const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
        await invoer.fill(fixture.items[0].kop);
        await expect(page.locator("#zoek-resultaten article.verhaal").first()).toBeVisible();
        await expect(page.locator(".detail,.over")).toHaveCount(0);
        await expect(invoer).toBeFocused();
        await page.getByRole("button", { name: "Sluiten", exact: true }).click();
      }
      expect(fouten).toEqual([]);
    });
  }
}

for (const breedte of [360, 390]) {
  for (const thema of ["light", "dark"]) {
    test(`Mobiele knopposities gelijk aan Home op ${breedte}px in ${thema}`, async ({ page }) => {
      await page.setViewportSize({ width: breedte, height: 844 });
      await page.emulateMedia({ colorScheme: thema, reducedMotion: "reduce" });
      const fouten = [];
      page.on("pageerror", (fout) => fouten.push(fout.message));
      page.on("console", (m) => {
        // De ontwikkelserver meldt een bestaande React-waarschuwing over fetchPriority; de productiebuild niet.
        if (m.type() === "error" && !/Failed to load resource/.test(m.text()) && !/React does not recognize the.*fetchPriority/s.test(m.text())) fouten.push(m.text());
      });
      await page.addInitScript(({ thema, item }) => {
        localStorage.setItem("nieuwsinkort-thema", thema);
        localStorage.setItem("nieuwsinkort-bewaard-v3", JSON.stringify([{ item, dag: "2026-12-28" }]));
      }, { thema, item: fixture.items[0] });
      await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
      await page.route("**/data.json*", (r) => r.fulfill({ json: { ...fixture, gegenereerd: new Date().toISOString(), items: fixture.items.map((it) => ({ ...it, t: Date.now() - 60000 })) } }));

      const nav = page.getByRole("navigation", { name: "Hoofdnavigatie" });
      const zoek = nav.getByRole("button", { name: "Zoek", exact: true });
      const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
      const posities = async () => {
        await expect(nav).toHaveCount(1);
        await expect(nav).toBeVisible();
        await animatiesKlaar(page);
        return page.evaluate(() => {
          const meet = (el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return { naam: el.getAttribute("aria-label") || el.textContent.trim(), x, y, width, height };
          };
          return {
            kop: [...document.querySelectorAll(".topbar .brand,.ctrls > button,.leesinstellingen > summary")].map(meet),
            onder: [...document.querySelectorAll(".zweef button")].map(meet),
          };
        });
      };

      await page.goto("/#/");
      await expect(page.locator("article.verhaal").first()).toBeVisible();
      const artikel = await page.locator("article.verhaal a.verhaal-link").first().getAttribute("href");
      const home = await posities();
      expect(home.kop).toHaveLength(4);
      expect(home.onder).toHaveLength(4);

      const menu = page.locator(".leesinstellingen");
      const filters = menu.getByRole("button", { name: "Filters", exact: true });
      await page.getByLabel("Leesinstellingen", { exact: true }).click();
      await expect(filters).toBeVisible();
      await filters.click();
      await expect(page.locator(".fsheet")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator(".fsheet")).toBeHidden();

      for (const [pad, inhoud] of [[artikel.startsWith("/") ? artikel : `/${artikel}`, ".detail"], ["/over", ".over"], ["/#/over", ".over"]]) {
        await page.goto(pad);
        await expect(page.locator(inhoud)).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
        expect(await posities()).toEqual(home);
        await expect(page.locator(".zoek-knop")).toBeHidden();
        await expect(page.locator(".nf-tabs")).toHaveCount(0);

        const vakken = [...home.kop, ...home.onder];
        for (let i = 0; i < vakken.length; i++) {
          const a = vakken[i];
          expect(a.x).toBeGreaterThanOrEqual(0);
          expect(a.x + a.width).toBeLessThanOrEqual(breedte);
          for (const b of vakken.slice(i + 1)) {
            expect(a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height).toBe(true);
          }
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

        if (await menu.getAttribute("open") === null) await page.getByLabel("Leesinstellingen", { exact: true }).click();
        await expect(menu).toHaveAttribute("open", "");
        await expect(filters).toHaveCount(0);
        await expect(menu.getByRole("button", { name: "Bronnen", exact: true })).toBeVisible();
        await page.getByLabel("Leesinstellingen", { exact: true }).click();

        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect.poll(async () => {
          const voet = await page.locator(".foot-bottom").boundingBox();
          const balk = await nav.boundingBox();
          return voet.y + voet.height <= balk.y;
        }).toBe(true);
        await page.evaluate(() => window.scrollTo(0, 0));

        await zoek.click();
        await expect(invoer).toBeVisible();
        await expect(invoer).toBeFocused();
        await page.getByRole("button", { name: "Sluiten", exact: true }).click();
        await expect(invoer).toBeHidden();
        await expect(zoek).toBeFocused();

        await zoek.click();
        await invoer.fill(fixture.items[0].kop);
        await expect(page.locator("#zoek-resultaten article.verhaal").first()).toBeVisible();
        await expect(page.locator(".detail,.over")).toHaveCount(0);
        await expect(invoer).toBeFocused();
        await page.getByRole("button", { name: "Sluiten", exact: true }).click();
      }

      // De overige knoppen van dezelfde ondernavigatie werken ook vanaf een artikel.
      await page.goto(artikel.startsWith("/") ? artikel : `/${artikel}`);
      await expect(page.locator(".detail")).toBeVisible();
      await nav.getByRole("button", { name: "Bewaard", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
      await page.locator("article.verhaal a.verhaal-link").first().click();
      await expect(page.locator(".detail")).toBeVisible();
      const bewaard = await posities();
      expect(bewaard).toEqual(home);
      await nav.getByRole("button", { name: "Rubrieken", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Jouw rubrieken", exact: true })).toBeVisible();

      await page.goto("/over");
      await expect(page.locator(".over")).toBeVisible();
      await nav.getByRole("button", { name: "Vandaag", exact: true }).click();
      await expect(page.locator("article.verhaal").first()).toBeVisible();
      await expect(page.locator(".over")).toHaveCount(0);
      expect(fouten).toEqual([]);
    });
  }
}

for (const breedte of [360, 390]) {
  test(`Lege Filmpjes houdt mobiele navigatie en zoeken op ${breedte}px`, async ({ page }) => {
    await page.setViewportSize({ width: breedte, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const fouten = [];
    page.on("pageerror", (fout) => fouten.push(fout.message));
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
    await page.route("**/data.json*", (r) => r.fulfill({ json: { ...fixture, gegenereerd: new Date().toISOString(), items: fixture.items.map((it) => ({ ...it, t: Date.now() - 60000 })), filmpjes: [] } }));

    const nav = page.getByRole("navigation", { name: "Hoofdnavigatie" });
    const posities = () => page.locator(".ctrls > button,.leesinstellingen > summary,.zweef button").evaluateAll((els) => els.map((el) => {
      const { x, y, width } = el.getBoundingClientRect();
      return { x, y, width };
    }));
    await page.goto("/#/");
    await expect(page.locator("article.verhaal").first()).toBeVisible();
    await expect(nav).toBeVisible();
    const home = await posities();

    await page.goto("/#/filmpjes");
    await expect(page.getByText("Nog geen filmpjes vandaag.", { exact: false })).toBeVisible();
    await expect(nav).toHaveCount(1);
    await expect(nav).toBeVisible();
    expect(await posities()).toEqual(home);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await nav.getByRole("button", { name: "Zoek", exact: true }).click();
    const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
    await expect(invoer).toBeVisible();
    await page.getByRole("button", { name: "Sluiten", exact: true }).click();
    await nav.getByRole("button", { name: "Bewaard", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();

    await page.goto("/#/filmpjes");
    await expect(page.getByText("Nog geen filmpjes vandaag.", { exact: false })).toBeVisible();
    await nav.getByRole("button", { name: "Rubrieken", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Jouw rubrieken", exact: true })).toBeVisible();
    expect(fouten).toEqual([]);
  });
}

for (const breedte of [360, 390, 768, 1440]) {
  test(`Weer, Bewaard en header passen samen op ${breedte}px`, async ({ page }) => {
    await page.setViewportSize({ width: breedte, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
    await page.addInitScript((item) => localStorage.setItem("nieuwsinkort-bewaard-v3", JSON.stringify([{ item, dag: "2026-12-28" }])), fixture.items[0]);
    await page.route("**/data.json*", (r) => r.fulfill({ json: {
      ...fixture, gegenereerd: new Date().toISOString(),
      items: fixture.items.map((it) => ({ ...it, t: Date.now() - 60000 })),
      weer: { ...fixture.weer, plaats: "Nederland", bijgewerkt: new Date().toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }), nu: { temp: 12, omschrijving: "Bewolkt" } },
    } }));
    await page.goto("/#/");
    await expect(page.locator(".wx-knop")).toBeVisible();
    await expect(page.locator(".kop-bewaard")).toBeVisible();
    await animatiesKlaar(page);
    const vakken = await page.locator(".topbar .brand,.wx-knop,.kop-bewaard,.ctrls > button,.leesinstellingen > summary,.zoek-knop").evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    }));
    for (let i = 0; i < vakken.length; i++) {
      const a = vakken[i];
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x + a.width).toBeLessThanOrEqual(breedte);
      for (const b of vakken.slice(i + 1)) expect(a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator(".wx-knop").click();
    await expect(page.getByRole("region", { name: "Weer in Nederland", exact: true })).toBeVisible();
    await page.locator(".wx-knop").click();
    await page.locator(".kop-bewaard").click();
    await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
  });
}

test("Regressie #1590: Bewaard behoudt zoekcontext en verlaat het statische pad /over", async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  await page.route("**/data.json*", (r) => r.fulfill({ json: { ...fixture, gegenereerd: new Date().toISOString(), items: fixture.items.map((it) => ({ ...it, t: Date.now() - 60000 })) } }));
  await controleerOverNavigatie(page, fixture);
});
