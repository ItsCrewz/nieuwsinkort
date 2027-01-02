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
const open = async (page, lijst, { afspeelfout = false } = {}) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await page.route("https://i.ytimg.com/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: beeld }));
  await page.route(`${youtube}/embed/**`, (r) => r.fulfill({
    contentType: "text/html",
    body: `<a href="#kanaal" style="position:absolute;top:43px;left:8px" onclick="this.dataset.getikt='ja';return false">Kanaal</a>
      <button style="position:absolute;bottom:8px;left:8px" onclick="this.textContent='Gepauzeerd'">Pauzeer YouTube</button>`,
  }));
  await page.route("https://media.test/**", (r) => r.fulfill({ contentType: "video/webm", body: media }));
  if (afspeelfout) await page.route("https://media.test/0.mp4", (r) => r.abort());
  await page.route("**/data.json*", async (r) => {
    const data = await (await r.fetch()).json();
    data.gegenereerd = new Date().toISOString();
    data.filmpjes = lijst.map((v, i) => ({ ...v, t: Date.now() - i * 1000 }));
    await r.fulfill({ json: data });
  });
  await page.goto("/#/filmpjes");
  if (lijst[0].thumb) await expect.poll(() => page.locator(".vthumb img").first().evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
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
    if (this.classList.contains("film-reis") && frames.at(-1).clipPath) {
      window.landing = { ...frames.at(-1), width: this.offsetWidth, height: this.offsetHeight };
    }
    return animeer.call(this, frames, opties);
  };
});
// De uitsnede bepaalt welk deel van het getransformeerde beeld echt zichtbaar is.
const beeldvlak = ({ transform, clipPath, width, height }) => {
  const [x, y, schaal] = transform.match(/-?[\d.]+(?:e[+-]?\d+)?/gi).map(Number);
  const [boven, links] = clipPath.match(/-?[\d.]+(?:e[+-]?\d+)?/gi).map(Number);
  return { x: x + links * schaal, y: y + boven * schaal, width: (width - 2 * links) * schaal, height: (height - 2 * boven) * schaal };
};
const dichtBij = (vlak, doel) => {
  for (const kant of ["x", "y", "width", "height"]) expect(Math.abs(vlak[kant] - doel[kant]), kant).toBeLessThan(2);
};
const speler = (page) => page.locator('.fslide[aria-current="true"] :is(iframe, .f-slot video)');
const schoon = async (page) => {
  await expect(page.locator(".feed, .film-reis")).toHaveCount(0);
  await expect(page).toHaveURL(/#\/filmpjes$/);
  expect(await page.evaluate(() => [document.body.style.overflow, document.documentElement.style.overflow, document.querySelectorAll('.vthumb img[style*="hidden"]').length])).toEqual(["", "", 0]);
};

for (const [thema, colorScheme] of [["licht", "light"], ["donker", "dark"]]) {
  test.describe(thema, () => {
    test.use({ colorScheme });
    for (const [soort, lijst, x] of [["YouTube via de strook links", films, 40], ["gewone video", direct, 180]]) {
      test(`de miniatuur volgt de vinger en landt op haar kaart (${soort})`, async ({ page }) => {
        await open(page, lijst);
        await landing(page);
        const spelerVoor = await speler(page).boundingBox();
        const kaart = page.locator(".vthumb").first();
        const g = await veeg(page, [x, 400], [x + 180, 440]);
        await expect(page.locator(".feed")).toHaveAttribute("data-film-reis", "veeg");
        await expect.poll(async () => {
          const stijl = await page.locator(".film-reis").evaluate((e) => ({
            transform: e.style.transform, clipPath: e.style.clipPath, width: e.offsetWidth, height: e.offsetHeight,
          }));
          const vlak = beeldvlak(stijl);
          const schaal = vlak.width / spelerVoor.width;
          const vingerX = vlak.x + (x - spelerVoor.x) * schaal;
          const vingerY = vlak.y + (400 - spelerVoor.y) * schaal;
          return Math.max(Math.abs(vingerX - (x + 180)), Math.abs(vingerY - 428));
        }).toBeLessThan(2);
        dichtBij(await speler(page).boundingBox(), spelerVoor);
        await g.los();
        await schoon(page);
        const eind = await page.evaluate(() => window.landing);
        expect(eind.opacity).toBe(1);
        dichtBij(beeldvlak(eind), await kaart.boundingBox());
      });
    }
  });
}

for (const [vorm, lijst] of [
  ["staande", films],
  ["liggende", films.map((v, i) => ({ ...v, href: `https://www.youtube.com/watch?v=testfilm0${i}x` }))],
]) {
  test(`de linkerbediening van een ${vorm} YouTube-speler ontvangt tikken`, async ({ page }) => {
    await open(page, lijst);
    const frame = speler(page).contentFrame();
    const kanaal = frame.getByRole("link", { name: "Kanaal" });
    const link = await kanaal.boundingBox();
    await page.touchscreen.tap(link.x + 30, link.y + link.height / 2);
    await expect(kanaal).toHaveAttribute("data-getikt", "ja");
    const knop = frame.getByRole("button");
    const r = await knop.boundingBox();
    await page.touchscreen.tap(r.x + 15, r.y + r.height / 2);
    await expect(knop).toHaveText("Gepauzeerd");
    const g = await veeg(page, [40, 390], [230, 410]);
    await g.los();
    await schoon(page);
  });
}

test("pinch-zoom werkt vanaf de YouTube-veegstrook", async ({ page }) => {
  await open(page, films);
  const cdp = await page.context().newCDPSession(page);
  const punten = (d) => [{ x: 40, y: 380 - d, id: 1 }, { x: 40, y: 380 + d, id: 2 }];
  const begin = punten(10);
  expect(await page.evaluate((p) => p.every(({ x, y }) => document.elementFromPoint(x, y)?.matches(".f-veeg")), begin)).toBe(true);
  const raak = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  await raak("touchStart", begin);
  for (let d = 15; d <= 100; d += 5) await raak("touchMove", punten(d));
  await raak("touchEnd", []);
  await expect.poll(() => page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".feed")).toBeVisible();
  await expect(page.locator(".film-reis")).toHaveCount(0);
});

test("terugvegen sluit na een afspeelfout zonder speler", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page, direct, { afspeelfout: true });
  await expect(page.locator(".f-fail").first()).toContainText("Afspelen lukt even niet");
  await expect(speler(page)).toHaveCount(0);
  const g = await veeg(page, [40, 400], [230, 420]);
  await expect(page.locator(".feed")).toHaveAttribute("data-film-reis", "veeg");
  await expect(page.locator(".film-reis")).toHaveCount(0);
  await g.los();
  await schoon(page);
});

test("een afspeelbare X-video zonder miniatuur sluit ook met een veeg", async ({ page }) => {
  await open(page, [{ ...direct[0], bron: "X", href: "https://x.com/voorbeeld/status/1", thumb: "" }, ...direct.slice(1)]);
  await expect.poll(() => speler(page).evaluate((video) => video.videoWidth)).toBeGreaterThan(0);
  await expect(page.locator(".vthumb").first().locator("img")).toHaveCount(0);
  const g = await veeg(page, [40, 400], [230, 420]);
  await expect(page.locator(".film-reis")).toHaveCount(0);
  await g.los();
  await schoon(page);
});

const laatsteFilm = async (page) => {
  for (let i = 2; i <= 6; i++) {
    await page.evaluate(() => { const s = document.querySelector(".feed-scroll"); s.scrollBy({ top: s.clientHeight, behavior: "instant" }); });
    await expect(page.locator(".f-count")).toContainText(`${i}/6`);
  }
};

test("na doorscrollen landt het beeld op de kaart van het bekeken filmpje", async ({ page }) => {
  await open(page, films);
  await laatsteFilm(page);
  await landing(page);
  const g = await veeg(page, [40, 400], [230, 420]);
  await g.los();
  await schoon(page);
  const eind = await page.evaluate(() => window.landing);
  const kaart = page.locator(".vthumb").nth(5);
  expect(eind.opacity).toBe(1);
  await expect(kaart).toBeInViewport();
  dichtBij(beeldvlak(eind), await kaart.boundingBox());
});

test("te kort geveegd: het filmpje blijft open en alles is hersteld", async ({ page }) => {
  await open(page, films);
  await laatsteFilm(page);
  await expect(page).toHaveURL(/#\/filmpjes\/yt-testfilm05x$/);
  const url = page.url();
  const scrollY = () => page.evaluate(() => window.scrollY);
  const voor = await scrollY();
  const g = await veeg(page, [40, 400], [140, 405], 1);
  expect(await scrollY()).toBeGreaterThan(voor);
  await page.waitForTimeout(115);
  await g.los();
  await expect(page.locator(".film-reis")).toHaveCount(0);
  await expect(page.locator(".feed")).toHaveAttribute("data-film-reis", "geopend");
  await expect(page.locator(".feed-scroll")).toHaveCSS("opacity", "1");
  expect(await page.evaluate(() => [document.querySelector(".feed").style.background, document.body.style.overflow])).toEqual(["", "hidden"]);
  expect(page.url()).toBe(url);
  expect(await scrollY()).toBe(voor);
  await page.getByRole("button", { name: "Sluit de filmpjes" }).click();
  await schoon(page);
  expect(await scrollY()).toBe(voor);
});

test("verticaal en naar links vegen sluiten niet, en starten op een knop ook niet", async ({ page }) => {
  await open(page, films);
  const knop = await page.locator('.fslide[aria-current="true"] .f-btn').first().boundingBox();
  const k = [Math.max(24, knop.x + knop.width / 2), knop.y + knop.height / 2];
  for (const [wat, van, naar] of [["knop", k, [k[0] + 200, k[1]]], ["links", [65, 400], [22, 402]], ["verticaal", [40, 650], [60, 120]]]) {
    const g = await veeg(page, van, naar);
    await expect(page.locator(".film-reis"), wat).toHaveCount(0);
    await g.los();
  }
  await expect(page.locator(".feed")).toBeVisible();
  await expect(page.locator('.fslide[aria-current="true"]')).toHaveAttribute("aria-label", "2 van 6: Filmpje 2");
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
