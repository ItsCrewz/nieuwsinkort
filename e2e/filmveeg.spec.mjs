import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
// Terugvegen uit de mobiele filmpjesfeed (filmveeg.ts). Aanraking via CDP: alleen het chromium-project.
const film = JSON.parse(readFileSync(new URL("../tests/regressie/fixtures/video-miniatuur-790.json", import.meta.url), "utf8"));
const media = readFileSync(new URL("../tests/fixtures/stil.webm", import.meta.url));
const youtube = "https://www.youtube-nocookie.com";
const beeld = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="#923"/></svg>';
const films = Array.from({ length: 6 }, (_, i) => ({ ...film, titel: `Filmpje ${i + 1}`, soort: "short", bron: "YouTube", href: `https://www.youtube.com/shorts/testfilm0${i}x`, embed: `${youtube}/embed/testfilm0${i}x`, thumb: `https://i.ytimg.com/vi/testfilm0${i}x/hqdefault.jpg` }));
const direct = films.map((v, i) => ({ ...v, bron: "Voorbeeld", href: `https://media.test/${i}`, embed: `https://media.test/${i}.mp4` }));

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const open = async (page, lijst) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await page.route("https://i.ytimg.com/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: beeld }));
  await page.route(`${youtube}/embed/**`, (r) => r.fulfill({ contentType: "text/html", body: "<body>speler</body>" }));
  await page.route("https://media.test/**", (r) => r.fulfill({ contentType: "video/webm", body: media }));
  await page.route("**/data.json*", async (r) => {
    const data = await (await r.fetch()).json();
    data.gegenereerd = new Date().toISOString();
    data.filmpjes = lijst.map((v, i) => ({ ...v, t: Date.now() - i * 1000 }));
    await r.fulfill({ json: data });
  });
  await page.goto("/#/filmpjes");
  await expect.poll(() => page.locator(".vthumb img").first().evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Speel af: Filmpje 1", exact: true }).click();
  await expect(page.locator(".feed")).toBeVisible();
  await expect(page.locator(".film-reis")).toHaveCount(0);
};
const veeg = async (page, van, naar, stappen = 12) => {
  const cdp = await page.context().newCDPSession(page);
  const raak = (type, punt) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: punt ? [{ x: punt[0], y: punt[1] }] : [] });
  await raak("touchStart", van);
  for (let i = 1; i <= stappen; i++) { await raak("touchMove", [van[0] + ((naar[0] - van[0]) * i) / stappen, van[1] + ((naar[1] - van[1]) * i) / stappen]); await page.waitForTimeout(16); }
  return { los: () => raak("touchEnd") };
};
const landing = (page) => page.evaluate(() => {
  const animeer = Element.prototype.animate;
  Element.prototype.animate = function (frames, opties) {
    if (this.classList.contains("film-reis")) window.landing = frames.at(-1);
    return animeer.call(this, frames, opties);
  };
});
const schoon = async (page) => {
  await expect(page.locator(".feed, .film-reis")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/filmpjes$/);
  expect(await page.evaluate(() => [document.body.style.overflow, document.documentElement.style.overflow, document.querySelectorAll('.vthumb img[style*="hidden"]').length])).toEqual(["", "", 0]);
};

for (const [soort, lijst, x] of [["YouTube via de strook links", films, 40], ["gewone video", direct, 180]]) {
  test(`de miniatuur volgt de vinger en landt op haar kaart (${soort})`, async ({ page }) => {
    await open(page, lijst);
    await landing(page);
    const g = await veeg(page, [x, 400], [x + 180, 440]);
    await expect(page.locator(".feed")).toHaveAttribute("data-film-reis", "veeg");
    const r = await page.locator(".film-reis").evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a);
    expect(r).toBeGreaterThan(0);
    await g.los();
    await schoon(page);
    expect(await page.evaluate(() => window.landing.opacity)).toBe(1);
  });
}

test("na doorscrollen landt het beeld op de kaart van het bekeken filmpje", async ({ page }) => {
  await open(page, films);
  for (let i = 2; i <= 6; i++) {
    await page.evaluate(() => { const s = document.querySelector(".feed-scroll"); s.scrollBy({ top: s.clientHeight, behavior: "instant" }); });
    await expect(page.locator(".f-count")).toContainText(`${i}/6`);
  }
  await landing(page);
  const g = await veeg(page, [40, 400], [230, 420]);
  await g.los();
  await schoon(page);
  expect(await page.evaluate(() => window.landing.opacity)).toBe(1);
  await expect(page.locator(".vcard").nth(5).locator(".vthumb")).toBeInViewport();
});

test("te kort geveegd: het filmpje blijft open en alles is hersteld", async ({ page }) => {
  await open(page, films);
  const url = page.url();
  const g = await veeg(page, [40, 400], [120, 405]);
  await page.waitForTimeout(200);
  await g.los();
  await expect(page.locator(".film-reis")).toHaveCount(0);
  await expect(page.locator(".feed")).toHaveAttribute("data-film-reis", "geopend");
  await expect(page.locator(".feed-scroll")).toHaveCSS("opacity", "1");
  expect(await page.evaluate(() => [document.querySelector(".feed").style.background, document.body.style.overflow])).toEqual(["", "hidden"]);
  expect(page.url()).toBe(url);
});

test("verticaal en naar links vegen sluiten niet, en starten op een knop ook niet", async ({ page }) => {
  await open(page, films);
  const knop = await page.locator('.fslide[aria-current="true"] .f-btn').first().boundingBox();
  const k = [Math.max(24, knop.x + knop.width / 2), knop.y + knop.height / 2];
  for (const [wat, van, naar] of [["knop", k, [k[0] + 200, k[1]]], ["links", [65, 400], [22, 402]], ["verticaal", [40, 500], [60, 380]]]) {
    const g = await veeg(page, van, naar);
    await expect(page.locator(".film-reis"), wat).toHaveCount(0);
    await g.los();
  }
  await expect(page.locator(".feed")).toBeVisible();
});

test.describe("verminderde beweging", () => {
  test.use({ reducedMotion: "reduce" });
  test("vegen sluit direct, zonder animatie", async ({ page }) => {
    await open(page, films);
    const g = await veeg(page, [40, 400], [230, 420]);
    await expect(page.locator(".film-reis")).toHaveCount(0);
    await g.los();
    await schoon(page);
  });
});
