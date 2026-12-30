import { test, expect } from "@playwright/test";
import { frames, layoutStil } from "./hulp.mjs";
// Kaartreis: de foto van de kaart reist naar het artikel en terug. View Transitions bestaan alleen in Chromium: alleen het chromium-project.
const BEELD = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576"><rect width="1024" height="576" fill="#456"/></svg>'; // te kleine plaatjes weigert de site
test.beforeEach(async ({ page }) => {
  await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: BEELD }));
  await page.addInitScript(() => {
    window.reizen = [];
    window.fotokaders = [];
    window.fototransforms = [];
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (cb) => {
      const t = start(cb);
      t.ready.then(() => {
        const animaties = document.getAnimations();
        const fotogroep = animaties.find((a) => a.effect?.pseudoElement === "::view-transition-group(kaartfoto)");
        const kaders = fotogroep?.effect.getKeyframes() ?? [];
        window.fotokaders.push(kaders.flatMap(Object.keys)
          .filter((k) => !["offset", "computedOffset", "easing", "composite"].includes(k)));
        window.fototransforms.push(kaders.map(({ transform }) => {
          const matrix = new DOMMatrixReadOnly(transform);
          return [matrix.a, matrix.d];
        }));
        window.reizen.push(animaties.map((a) => a.effect?.pseudoElement).filter(Boolean));
      }, (e) => window.reizen.push([String(e)]));
      return t;
    };
  });
});
const FOTO = "https://redactie.rtl.nl/sites/default/files/content/images/2020/04/28/test.jpg";
const reis = async (page, n) => { await expect.poll(() => page.evaluate(() => window.reizen.length)).toBe(n); return page.evaluate((k) => window.reizen[k], n - 1); };
const schoon = (page) => expect.poll(() => page.evaluate(() => [document.querySelectorAll("[data-reis]").length, document.documentElement.style.length, document.documentElement.dataset.overgang ?? ""])).toEqual([0, 0, ""]);
const uniformeFoto = async (page) => {
  expect(await page.evaluate(() => [...new Set(window.fotokaders.at(-1))])).toEqual(["transform"]);
  const schalen = await page.evaluate(() => window.fototransforms.at(-1));
  expect(schalen).toHaveLength(2);
  for (const [x, y] of schalen) expect(x).toBeCloseTo(y, 5);
};
const metData = (page, foto) => page.route("**/data.json*", async (r) => {
  const data = await (await r.fetch()).json();
  data.items.forEach((i) => { delete i.beeld; delete i.beelden; if (foto) i.beelden = [FOTO]; });
  await r.fulfill({ json: data });
});

test("een kaart zonder foto laat de kop meereizen en ruimt alles op", async ({ page }) => {
  await metData(page, false);
  await page.goto("#/");
  await page.locator("article.verhaal.geenbeeld a.verhaal-link").first().click();
  const p = await reis(page, 1);
  expect(p).toContain("::view-transition-new(artikelkop)");
  expect(p.some((x) => x.includes("kaartfoto"))).toBe(false);
  await schoon(page);
});

for (const [naam, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobiel", { width: 390, height: 844 }]]) {
  test(`de foto reist heen en terug (${naam})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await metData(page, true);
    await page.goto("#/");
    for (const kaart of ["article.held", "article.kaart.rij:not(.besproken-herhaal)"]) {
      const n = await page.evaluate(() => window.reizen.length);
      const link = page.locator(`${kaart} a.verhaal-link`).first();
      await link.scrollIntoViewIfNeeded();
      const y = await page.evaluate(() => scrollY);
      await link.click();
      const heen = await reis(page, n + 1);
      expect(heen, kaart).toContain("::view-transition-group(kaartfoto)");
      expect(heen, kaart).toContain("::view-transition-image-pair(kaartfoto)");
      await uniformeFoto(page);
      await schoon(page);
      await page.goBack();
      expect(await reis(page, n + 2), kaart).toContain("::view-transition-group(kaartfoto)");
      await uniformeFoto(page);
      await expect(page.locator(".detail")).toHaveCount(0);
      await schoon(page);
      await expect.poll(() => page.evaluate((oud) => Math.abs(scrollY - oud), y)).toBeLessThan(3);
    }
  });
}

test("Home slaat complete kaarten buiten beeld over en bewaart de ruimte", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await metData(page, true);
  await page.goto("#/");
  await page.evaluate(() => document.fonts.ready);
  const kaart = page.locator(".redactie-raster .verhaal").last();
  await expect(kaart).toHaveCSS("content-visibility", "auto");
  const kopZichtbaar = () => kaart.locator(".kop").evaluate((kop) => kop.checkVisibility({ contentVisibilityAuto: true }));
  await expect.poll(kopZichtbaar).toBe(false);
  const hoogte = await kaart.evaluate((el) => el.getBoundingClientRect().height);
  await kaart.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await expect.poll(kopZichtbaar).toBe(true);
  await layoutStil(page);
  expect(await kaart.evaluate((el) => el.getBoundingClientRect().height)).toBeCloseTo(hoogte, 0);
});

for (const thema of ["light", "dark"]) {
  for (const width of [390, 1440]) {
    test(`de focusring past in de compacte Home-kaart (${width}px, ${thema})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript((kleur) => localStorage.setItem("nieuwsinkort-thema", kleur), thema);
      await metData(page, true);
      await page.goto("#/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
      const rijen = page.locator(".redactie-raster > .rij:not(.besproken-herhaal)");
      const rij = rijen.nth(1);
      await expect(rij).toHaveCSS("content-visibility", "auto");
      const link = rij.locator(".verhaal-link");
      await rijen.first().locator(".bewaar").focus();
      await page.keyboard.press("Tab");
      await expect(link).toBeFocused();
      expect(await link.evaluate((el) => {
        const stijl = getComputedStyle(el);
        const buiten = parseFloat(stijl.outlineWidth) + parseFloat(stijl.outlineOffset);
        const a = el.getBoundingClientRect(), b = el.closest(".rij").getBoundingClientRect();
        return el.matches(":focus-visible") && stijl.outlineStyle === "solid"
          && parseFloat(stijl.outlineWidth) > 0 && a.left - buiten >= b.left
          && a.right + buiten <= b.right && a.top - buiten >= b.top && a.bottom + buiten <= b.bottom;
      })).toBe(true);
    });
  }

  test(`de kopbalk verschijnt weer na een rondgang via desktop (${thema})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((kleur) => localStorage.setItem("nieuwsinkort-thema", kleur), thema);
    await metData(page, true);
    await page.goto("#/");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", thema);
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    await page.evaluate(() => scrollTo(0, 500));
    await expect(html).toHaveAttribute("data-balk", "weg");
    await page.setViewportSize({ width: 1440, height: 900 });
    await frames(page);
    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await frames(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await frames(page);
    await expect(html).not.toHaveAttribute("data-balk");
    await expect.poll(() => page.locator(".topbar").evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
    await page.evaluate(() => scrollTo(0, 500));
    await expect(html).toHaveAttribute("data-balk", "weg");
  });
}

test("terug vanaf onderin het artikel laat geen foto van buiten beeld invliegen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await metData(page, true);
  await page.goto("#/");
  await page.locator("article.held a.verhaal-link").click();
  await reis(page, 1);
  await schoon(page);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => document.querySelector(".d-img").getBoundingClientRect().bottom)).toBeLessThan(0);
  await page.goBack();
  expect((await reis(page, 2)).some((x) => x.includes("kaartfoto"))).toBe(false);
  await schoon(page);
});

test("snel heen en terug: geen dubbele namen, geen restanten", async ({ page }) => {
  await metData(page, true);
  await page.goto("#/");
  await page.locator("article.held a.verhaal-link").click();
  await expect(page.locator(".detail")).toHaveCount(1);
  await page.goBack();
  await expect(page.locator(".detail")).toHaveCount(0);
  await schoon(page);
  expect((await page.evaluate(() => window.reizen.flat())).filter((x) => x.includes("InvalidState"))).toEqual([]);
});
