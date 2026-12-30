import { test, expect } from "@playwright/test";
// Kaartreis: de foto van de kaart reist naar het artikel en terug. View Transitions bestaan alleen in Chromium: alleen het chromium-project.
const BEELD = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576"><rect width="1024" height="576" fill="#456"/></svg>'; // te kleine plaatjes weigert de site
test.beforeEach(async ({ page }) => {
  await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: BEELD }));
  await page.addInitScript(() => {
    window.reizen = [];
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (cb) => {
      const t = start(cb);
      t.ready.then(() => window.reizen.push(document.getAnimations().map((a) => a.effect?.pseudoElement).filter(Boolean)), (e) => window.reizen.push([String(e)]));
      return t;
    };
  });
});
const FOTO = "https://redactie.rtl.nl/sites/default/files/content/images/2020/04/28/test.jpg";
const reis = async (page, n) => { await expect.poll(() => page.evaluate(() => window.reizen.length)).toBe(n); return page.evaluate((k) => window.reizen[k], n - 1); };
const schoon = (page) => expect.poll(() => page.evaluate(() => [document.querySelectorAll("[data-reis]").length, document.documentElement.style.length, document.documentElement.dataset.overgang ?? ""])).toEqual([0, 0, ""]);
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
      await page.locator(`${kaart} a.verhaal-link`).first().click();
      const heen = await reis(page, n + 1);
      expect(heen, kaart).toContain("::view-transition-group(kaartfoto)");
      expect(heen, kaart).toContain("::view-transition-image-pair(kaartfoto)");
      await schoon(page);
      await page.goBack();
      expect(await reis(page, n + 2), kaart).toContain("::view-transition-group(kaartfoto)");
      await expect(page.locator(".detail")).toHaveCount(0);
      await schoon(page);
    }
  });
}

test("terug vanaf onderin het artikel: het blad klapt in tot de kaart, zonder foto van buiten beeld", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await metData(page, true);
  await page.goto("#/");
  await page.locator("article.held a.verhaal-link").click();
  await reis(page, 1);
  await schoon(page);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => document.querySelector(".d-img").getBoundingClientRect().bottom)).toBeLessThan(0);
  // Eindmaat van het blad = de kaart zoals die na terug op het scherm staat.
  await page.evaluate(() => {
    const start = document.startViewTransition;
    document.startViewTransition = (cb) => { const t = start(cb); t.ready.then(() => { const s = document.documentElement.style; window.blad = [s.getPropertyValue("--et"), s.getPropertyValue("--eb"), s.getPropertyValue("--eh")]; }); return t; };
  });
  await page.goBack();
  const terug = await reis(page, 2);
  expect(terug.some((x) => x.includes("kaartfoto"))).toBe(false);
  expect(terug).toContain("::view-transition-group(artikelblad)");
  await schoon(page);
  const [blad, kaart] = await page.evaluate(() => { const r = document.querySelector("article.held").getBoundingClientRect(); return [window.blad.flatMap((x) => x.match(/-?[\d.]+(?=px)/g)).map(Number), [r.left, r.top, r.width, r.height]]; });
  blad.forEach((n, k) => expect(Math.abs(n - kaart[k])).toBeLessThan(1.5));
});

test("veegt het toestel zelf terug, dan volgt geen tweede animatie", async ({ page }) => {
  await metData(page, true);
  await page.goto("#/");
  await page.locator("article.held a.verhaal-link").click();
  await reis(page, 1);
  await schoon(page);
  await page.evaluate(() => Object.defineProperty(PopStateEvent.prototype, "hasUAVisualTransition", { get: () => true }));
  await page.goBack();
  await expect(page.locator(".detail")).toHaveCount(0);
  await expect(page.locator("article.held")).toBeVisible();
  expect(await page.evaluate(() => window.reizen.length)).toBe(1);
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
