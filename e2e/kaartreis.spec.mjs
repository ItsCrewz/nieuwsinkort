import { test, expect } from "@playwright/test";
// Kaartreis: de foto van de kaart reist naar het artikel en terug. View Transitions bestaan alleen in Chromium: alleen het chromium-project.
const BEELD = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576"><rect width="1024" height="576" fill="#456"/></svg>'; // te kleine plaatjes weigert de site
test.beforeEach(async ({ page }) => {
  await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: BEELD }));
  await page.addInitScript(() => {
    window.reizen = [];
    window.bladen = [];
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (cb) => {
      const t = start(cb);
      t.ready.then(() => {
        const stijl = document.documentElement.style;
        window.bladen.push(["--et", "--eb", "--eh"].flatMap((v) => stijl.getPropertyValue(v).match(/-?[\d.]+(?=px)/g) ?? []).map(Number));
        window.reizen.push(document.getAnimations().map((a) => a.effect?.pseudoElement).filter(Boolean));
      }, (e) => window.reizen.push([String(e)]));
      return t;
    };
  });
});
const FOTO = "https://redactie.rtl.nl/sites/default/files/content/images/2020/04/28/test.jpg";
const reis = async (page, n) => { await expect.poll(() => page.evaluate(() => window.reizen.length)).toBe(n); return page.evaluate((k) => window.reizen[k], n - 1); };
const schoon = (page) => expect.poll(() => page.evaluate(() => [document.querySelectorAll("[data-reis]").length, document.documentElement.style.length, document.documentElement.dataset.overgang ?? ""])).toEqual([0, 0, ""]);
const vouwtNaar = async (page, kaart, n) => {
  expect(await reis(page, n)).toContain("::view-transition-group(artikelblad)");
  await schoon(page);
  const blad = await page.evaluate((k) => window.bladen[k], n - 1);
  const { x, y, width, height } = await kaart.boundingBox();
  expect(blad).toHaveLength(4);
  blad.forEach((maat, k) => expect(Math.abs(maat - [x, y, width, height][k])).toBeLessThan(1.5));
  await expect(kaart.locator("a.verhaal-link")).toBeFocused();
};
const metData = (page, foto) => page.route("**/data.json*", async (r) => {
  const data = await (await r.fetch()).json();
  data.items.forEach((i) => { delete i.beeld; delete i.beelden; if (foto) i.beelden = [FOTO]; });
  await r.fulfill({ json: data });
});

test("een kaart zonder foto laat de kop meereizen en krijgt het blad terug", async ({ page }) => {
  await metData(page, false);
  await page.goto("#/");
  const kaart = page.locator("article.verhaal.geenbeeld").first();
  await kaart.locator("a.verhaal-link").click();
  const p = await reis(page, 1);
  expect(p).toContain("::view-transition-new(artikelkop)");
  expect(p.some((x) => x.includes("kaartfoto"))).toBe(false);
  await schoon(page);
  await page.locator(".detail .back").click();
  expect((await reis(page, 2)).some((x) => x.includes("artikelkop") || x.includes("kaartfoto"))).toBe(false);
  await vouwtNaar(page, kaart, 2);
});

for (const [naam, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobiel", { width: 390, height: 844 }]]) {
  test(`de foto reist heen en terug (${naam})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await metData(page, true);
    await page.goto("#/");
    for (const selector of ["article.held", "article.kaart.rij:not(.besproken-herhaal)"]) {
      const kaart = page.locator(selector).first();
      const n = await page.evaluate(() => window.reizen.length);
      await kaart.locator("a.verhaal-link").click();
      const heen = await reis(page, n + 1);
      expect(heen, selector).toContain("::view-transition-group(kaartfoto)");
      expect(heen, selector).toContain("::view-transition-image-pair(kaartfoto)");
      await schoon(page);
      await page.goBack();
      expect(await reis(page, n + 2), selector).toContain("::view-transition-group(kaartfoto)");
      await expect(page.locator(".detail")).toHaveCount(0);
      await vouwtNaar(page, kaart, n + 2);
    }
  });
}

test("terug naar de aangeklikte herhaalde rij als beide kaarten voor hetzelfde bericht zichtbaar zijn", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await metData(page, true);
  await page.goto("#/");
  // Maak beide versies zichtbaar om de keuze tussen de twee kaarten af te dwingen.
  await page.addStyleTag({ content: ".besproken { display: flex }" });
  const kaart = page.locator("article.besproken-herhaal").first();
  const id = await kaart.getAttribute("data-id");
  await expect(page.locator(".besproken article").first()).toHaveAttribute("data-id", id);
  await expect(page.locator(".besproken article").first()).toBeVisible();
  await kaart.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const y = await page.evaluate(() => scrollY);
  await kaart.locator("a.verhaal-link").click();
  await reis(page, 1);
  await schoon(page);
  await page.goBack();
  await vouwtNaar(page, kaart, 2);
  expect(await page.evaluate(() => scrollY)).toBe(y);
});

test("terug vanaf onderin het artikel: het blad klapt in tot de kaart, zonder foto van buiten beeld", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await metData(page, true);
  await page.goto("#/");
  await page.locator("article.held a.verhaal-link").click();
  await reis(page, 1);
  await schoon(page);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  expect(await page.evaluate(() => document.querySelector(".d-img").getBoundingClientRect().bottom)).toBeLessThan(0);
  await page.goBack();
  const terug = await reis(page, 2);
  expect(terug.some((x) => x.includes("kaartfoto"))).toBe(false);
  await vouwtNaar(page, page.locator("article.held"), 2);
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
