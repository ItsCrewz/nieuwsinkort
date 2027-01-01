import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

const film = JSON.parse(readFileSync(new URL("../tests/regressie/fixtures/video-miniatuur-790.json", import.meta.url), "utf8"));
const media = readFileSync(new URL("../tests/fixtures/stil.webm", import.meta.url));
const direct = { ...film, bron: "Voorbeeld", titel: "Filmpje 1", soort: "short",
  href: "https://media.test/bericht", embed: "https://media.test/liggend.mp4", thumb: "https://i.ytimg.com/vi/liggend/hqdefault.jpg" };
const youtube = "https://www.youtube-nocookie.com";
const beeld = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#923"/></svg>';
const films = Array.from({ length: 5 }, (_, i) => {
  const id = i === 0 ? "Q43HA26tzlY" : `testfilm${i}`;
  return {
    ...film, titel: `Filmpje ${i + 1}`, soort: "short", href: `https://www.youtube.com/watch?v=${id}`,
    embed: `${youtube}/embed/${id}`, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
});
const lijst = test.extend({ metDirecteVideo: [false, { option: true }] });

lijst.beforeEach(async ({ page, metDirecteVideo }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await page.route("https://i.ytimg.com/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: beeld }));
  await page.route(`${youtube}/embed/**`, (r) => r.fulfill({ contentType: "text/html", body: "<button>Afspelen</button>" }));
  await page.route(direct.embed, (r) => r.fulfill({ contentType: "video/webm", body: media }));
  await page.route("**/data.json*", async (r) => {
    const data = await (await r.fetch()).json();
    data.gegenereerd = new Date().toISOString();
    data.filmpjes = (metDirecteVideo ? [direct] : films).map((v, i) => ({ ...v, t: Date.now() - i * 1000 }));
    await r.fulfill({ json: data });
  });
  await page.addInitScript(() => {
    window.filmreizen = [];
    window.feedFades = [];
    document.addEventListener("animationstart", (e) => {
      if (e.animationName !== "fadeout" || !e.target.matches(".feed.out")) return;
      const fade = e.target.getAnimations().find((a) => a.animationName === "fadeout");
      window.feedFades.push(fade?.effect.getKeyframes().map((frame) => frame.opacity));
    });
    window.viewTransitions = 0;
    if (document.startViewTransition) {
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = (...args) => { window.viewTransitions++; return start(...args); };
    }
    const animeer = Element.prototype.animate;
    Element.prototype.animate = function (frames, opties) {
      const animatie = animeer.call(this, frames, opties);
      if (this.classList.contains("film-reis")) {
        if (window.pauzeerFilmreis) animatie.pause();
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
      lijst.describe(`${breedte} px, ${thema}, ${reducedMotion}`, () => {
        lijst.use({ viewport: { width: breedte, height: 900 }, hasTouch: touch, isMobile: touch, reducedMotion });
        lijst("opent en sluit met toetsenbord", async ({ page }) => {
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

lijst.describe("Desktopdialoog", () => {
  lijst.use({ viewport: { width: 1280, height: 900 }, hasTouch: false, isMobile: false });

  lijst("browserterug krimpt naar de kaart en herstelt de focus", async ({ page }) => {
    await page.goto("/#/filmpjes");
    await expect.poll(() => page.locator(".vthumb img").first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    const knop = kaartknop(page);
    await knop.click();
    const dialoog = page.locator(".filmpje-dialoog");
    await expect(dialoog).toBeVisible();
    await expect.poll(() => reizen(page)).toHaveLength(1);
    await page.goBack();
    await expect(page).toHaveURL(/#\/filmpjes$/);
    await expect(dialoog).toHaveCount(0);
    await expect(page.locator(".film-reis")).toHaveCount(0);
    await expect(knop).toBeFocused();
    const log = await reizen(page);
    expect(log).toHaveLength(2);
    expect(log[1].frames).toEqual([...log[0].frames].reverse());
  });

  lijst.describe("Directe video", () => {
    lijst.use({ metDirecteVideo: true });

    lijst("groeit naar het videovlak voordat metadata beschikbaar zijn", async ({ page }) => {
      let geefMediaVrij;
      const wachtOpMedia = new Promise((klaar) => { geefMediaVrij = klaar; });
      await page.route(direct.embed, async (r) => {
        await wachtOpMedia;
        await r.fallback();
      });
      await page.goto("/#/filmpjes");
      await expect.poll(() => page.locator(".vthumb img").first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      await page.evaluate(() => { window.pauzeerFilmreis = true; });
      await kaartknop(page).click();
      const video = page.locator(".filmpje-dialoog video");
      await expect(video).toBeVisible();
      expect(await video.evaluate((el) => el.videoWidth)).toBe(0);
      const reis = page.locator('[data-film-reis="heen"] .film-reis');
      await expect(reis).toHaveCount(1);
      await expect(video).toHaveCSS("opacity", "0");
      await reis.evaluate((el) => el.getAnimations()[0].finish());
      await expect(video).toHaveCSS("opacity", "1");
      geefMediaVrij();
      await expect.poll(() => video.evaluate((el) => el.videoWidth)).toBe(160);
      await expect(video).toHaveCSS("opacity", "1");
      await expect(page.locator(".film-reis")).toHaveCount(0);
      const [heen] = await reizen(page);
      expect(heen.duur).toBe(240);
      expect(heen.frames[0].transform).not.toBe(heen.frames[1].transform);
    });
  });
});

lijst.describe("Mobiele browsergeschiedenis", () => {
  lijst.use({ viewport: { width: 375, height: 900 }, hasTouch: true });

  lijst("vooruit tijdens browserterug onderbreekt het sluiten", async ({ page }) => {
    await page.goto("/#/filmpjes");
    await expect.poll(() => page.locator(".vthumb img").first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await kaartknop(page).tap();
    await expect.poll(() => reizen(page)).toHaveLength(1);
    await page.evaluate(() => new Promise((klaar) => {
      addEventListener("popstate", () => {
        addEventListener("popstate", klaar, { once: true });
        history.forward();
      }, { once: true });
      history.back();
    }));
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(/\/yt-Q43HA26tzlY$/);
    await expect(page.locator(".feed.out, .film-reis")).toHaveCount(0);
    await page.getByRole("button", { name: "Sluit de filmpjes" }).tap();
    await expect(page).toHaveURL(/#\/filmpjes$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  lijst("browserterug sluit direct bij verminderde beweging", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/#/filmpjes");
    await kaartknop(page).tap();
    await expect(page.locator(".feed")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/#\/filmpjes$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await reizen(page)).toEqual([]);
    expect(await page.evaluate(() => window.feedFades)).toEqual([]);
  });
});

for (const touch of [false, true]) {
  lijst(`browserterug rondt af bij wissel van ${touch ? "touch naar muis" : "muis naar touch"}`, async ({ page }) => {
    await page.addInitScript((touch) => {
      const pointer = new EventTarget();
      pointer.matches = touch;
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = (query) => query === "(pointer: coarse)" ? pointer : matchMedia(query);
      window.wisselInvoer = () => {
        pointer.matches = !pointer.matches;
        pointer.dispatchEvent(new Event("change"));
      };
    }, touch);
    await page.goto("/#/filmpjes");
    const knop = kaartknop(page);
    await expect.poll(() => page.locator(".vthumb img").first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await knop.click();
    await expect(page.locator(touch ? ".feed" : ".filmpje-dialoog")).toBeVisible();
    // Laad beide spelers vooraf zodat de invoerwissel ze direct kan vervangen.
    await page.evaluate(() => window.wisselInvoer());
    await expect(page.locator(touch ? ".filmpje-dialoog" : ".feed")).toBeVisible();
    await page.evaluate(() => window.wisselInvoer());
    await expect(page.locator(touch ? ".feed" : ".filmpje-dialoog")).toBeVisible();
    await expect(page.locator(".film-reis")).toHaveCount(0);
    await page.evaluate(() => { window.pauzeerFilmreis = true; });
    await page.goBack();
    await expect(page.locator('[data-film-reis="terug"] .film-reis')).toBeAttached();
    await page.evaluate(() => window.wisselInvoer());
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/#\/filmpjes$/);
    await expect(knop).toBeFocused();
    await page.evaluate(() => { window.pauzeerFilmreis = false; });
    await page.goForward();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(/\/yt-Q43HA26tzlY$/);
  });
}

lijst.describe("Sticky rubriekbalk", () => {
  lijst.use({ viewport: { width: 375, height: 900 }, hasTouch: true });

  lijst("vervaagt na vegen als de kaart onder de rubriekbalk ligt", async ({ page }) => {
    await page.goto("/#/filmpjes");
    const duim = page.locator(".vthumb img").nth(1);
    await duim.scrollIntoViewIfNeeded();
    await expect.poll(() => duim.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await kaartknop(page).tap();
    await expect.poll(() => reizen(page)).toHaveLength(1);
    const scroller = page.locator(".feed-scroll");
    await scroller.evaluate((el) => { el.scrollTop = el.clientHeight; });
    await expect(page.locator(".fslide[aria-current=true]")).toHaveAttribute("data-i", "1");
    await expect(page).toHaveURL(/\/yt-testfilm1$/);
    const scrollDoel = await duim.evaluate((img) => {
      const balk = document.querySelector(".nf-tabs");
      const midden = parseFloat(getComputedStyle(balk).top) + balk.offsetHeight / 2;
      return scrollY + img.parentElement.getBoundingClientRect().bottom - midden;
    });
    await page.evaluate((doel) => scrollTo({ top: doel + 80, behavior: "instant" }), scrollDoel);
    await expect(page.locator("html")).toHaveAttribute("data-balk", "weg");
    await page.evaluate((doel) => scrollTo({ top: doel, behavior: "instant" }), scrollDoel);
    await expect.poll(() => duim.evaluate((img) => {
      const { style } = document.body;
      const overflow = style.overflow;
      style.overflow = "";
      try {
        const onder = img.parentElement.getBoundingClientRect().bottom;
        const kop = document.querySelector(".topbar").getBoundingClientRect();
        const rubrieken = document.querySelector(".nf-tabs").getBoundingClientRect();
        return onder > Math.max(kop.bottom, rubrieken.top) && onder < rubrieken.bottom;
      } finally { style.overflow = overflow; }
    })).toBe(true);
    await page.getByRole("button", { name: "Sluit de filmpjes" }).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await reizen(page)).toHaveLength(1);
    expect(await page.evaluate(() => window.feedFades)).toEqual([["1", "0"]]);
  });
});

for (const breedte of [375, 768]) {
  lijst.describe(`Terug naar de actieve kaart op ${breedte} px`, () => {
    lijst.use({ viewport: { width: breedte, height: 900 }, hasTouch: true });
    for (const browserTerug of [false, true]) lijst(`volgt de geschoven feed via ${browserTerug ? "browserterug" : "de sluitknop"}`, async ({ page }) => {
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
      if (browserTerug) await page.goBack();
      else await page.getByRole("button", { name: "Sluit de filmpjes" }).tap();
      await expect(page).toHaveURL(/#\/filmpjes$/);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const log = await reizen(page);
      expect(log).toHaveLength(breedte === 768 ? 2 : 1);
      if (breedte === 768) expect(log[1].src).toBe(films[doel].thumb);
      else expect(await page.evaluate(() => window.feedFades)).toEqual([["1", "0"]]);
      await expect(kaartknop(page)).toBeFocused();
    });
  });
}

lijst.describe("Liggende video op mobiel", () => {
  lijst.use({ viewport: { width: 375, height: 900 }, hasTouch: true, metDirecteVideo: true });
  lijst("krimpt vanuit het gecentreerde videobeeld", async ({ page }) => {
    await page.goto("/#/filmpjes");
    const duim = page.locator(".vthumb img").first();
    await expect.poll(() => duim.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await kaartknop(page).tap();
    const video = page.locator(".f-slot video").first();
    await expect.poll(() => video.evaluate((el) => el.videoWidth)).toBe(160);
    await expect.poll(() => reizen(page)).toHaveLength(1);
    const verwacht = await video.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return {
        transform: `translate(${x}px, ${y + (height - width * el.videoHeight / el.videoWidth) / 2}px) scale(1)`,
        clipPath: "inset(0px 0px)",
      };
    });
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const [, terug] = await reizen(page);
    expect(terug.duur).toBe(180);
    expect(terug.frames[0]).toEqual(verwacht);
  });
});

lijst.describe("Staande video met liggende miniatuur op mobiel", () => {
  lijst.use({ viewport: { width: 375, height: 900 }, hasTouch: true, metDirecteVideo: true });

  lijst("groeit naar het postervlak voordat metadata beschikbaar zijn", async ({ page }) => {
    const media = readFileSync(new URL("../tests/fixtures/stil-staand.webm", import.meta.url));
    let geefMediaVrij;
    const wachtOpMedia = new Promise((klaar) => { geefMediaVrij = klaar; });
    await page.route(direct.embed, async (r) => {
      await wachtOpMedia;
      await r.fulfill({ contentType: "video/webm", body: media });
    });
    await page.goto("/#/filmpjes");
    await expect.poll(() => page.locator(".vthumb img").first().evaluate((img) => img.naturalWidth)).toBe(640);
    await page.evaluate(() => { window.pauzeerFilmreis = true; });
    await kaartknop(page).tap();
    const feed = page.locator(".feed");
    const speler = feed.locator(".feed-scroll");
    const video = speler.locator(".f-slot video").first();
    await expect(feed).toHaveCSS("opacity", "1");
    await expect(speler.locator(".f-poster")).toBeVisible();
    await expect(video).toBeAttached();
    expect(await video.evaluate((el) => el.videoWidth)).toBe(0);
    const reis = page.locator('[data-film-reis="heen"] .film-reis');
    await expect(reis).toHaveCount(1);
    await expect(speler).toHaveCSS("opacity", "0");
    const verwacht = await video.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return {
        transform: `translate(${x}px, ${y + (height - width * 360 / 640) / 2}px) scale(1)`,
        clipPath: "inset(0px 0px)",
      };
    });
    await reis.evaluate((el) => el.getAnimations()[0].finish());
    await expect(speler).toHaveCSS("opacity", "1");
    geefMediaVrij();
    await expect.poll(() => video.evaluate((el) => el.videoWidth)).toBeGreaterThan(0);
    await expect(speler).toHaveCSS("opacity", "1");
    await expect(page.locator(".film-reis")).toHaveCount(0);
    const [heen] = await reizen(page);
    expect(heen.duur).toBe(240);
    expect(heen.frames[1]).toEqual(verwacht);
  });
});
