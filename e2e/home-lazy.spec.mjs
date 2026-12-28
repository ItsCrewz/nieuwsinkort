import { test, expect } from "@playwright/test";
import { deflateSync } from "node:zlib";
import { eersteArtikel } from "./hulp.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const video = { titel: "Testvideo", bron: "Voorbeeld", href: "https://video.voorbeeld.test/kijk/1", embed: "https://video.voorbeeld.test/hls/1/index.m3u8", thumb: "", soort: "short" };
for (const intentie of [false, true]) {
  test(`Home: HLS wordt ${intentie ? "na aanwijzen Filmpjes" : "bij eerste lading niet"} geladen`, async ({ page }) => {
    const verzoeken = [];
    page.on("request", (r) => verzoeken.push(r.url()));
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (r) => r.fulfill({ contentType: "application/vnd.apple.mpegurl", body: "#EXTM3U\n" }));
    await page.route("**/data.json*", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({ response, json: { ...data, gegenereerd: new Date().toISOString(), filmpjes: [{ ...video, t: Date.now() - 1000 }] } });
    });
    await page.clock.install();
    await page.goto("#/");
    await expect(eersteArtikel(page)).toBeVisible();
    await page.waitForLoadState("load");
    await page.clock.runFor(7000);
    if (intentie) {
      await page.locator("[data-video-tab]").filter({ hasText: "Filmpjes" }).first().hover();
      await expect.poll(() => verzoeken.filter((u) => u.includes("video.voorbeeld.test/hls/")).length).toBeGreaterThan(0);
    } else {
      expect(verzoeken.filter((u) => /\.(m3u8|ts|m4s|mp4)(\?|$)/.test(u))).toEqual([]);
      expect(verzoeken.filter((u) => /hls.*\.js/.test(u))).toEqual([]);
    }
  });
}

// #473: artikelfoto's lopen via /media/beeld (geen cookies van derden); Home en artikel praten niet rechtstreeks met uitgeversbeeldhosts.
const BEELDHOSTS = ["prod-img.telegraaf.nl", "redactie.rtl.nl", "images.nu.nl", "images.cdn.nos.nl", "webp.br.cdn.pxr.nl", "cdn-2.motorsport.com", "images.ad.nl"];
test("Home en artikel: foto's via /media/beeld, niets rechtstreeks naar uitgeversbeeldhosts", async ({ page }) => {
  const verzoeken = [];
  page.on("request", (r) => verzoeken.push(r.url()));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (route) => route.abort("blockedbyclient"));
  await page.route("**/media/beeld/**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await page.route("**/data.json*", async (route) => {
    const r = await route.fetch();
    const d = await r.json();
    d.items = d.items.map((it, n) => ({ ...it, beeld: undefined, beelden: [`https://${BEELDHOSTS[n % BEELDHOSTS.length]}/public/foto%20${n}.jpg?width=1024&n=${n}`, `https://${BEELDHOSTS[(n + 1) % BEELDHOSTS.length]}/public/tweede-${n}.jpg`] }));
    await route.fulfill({ response: r, json: d });
  });
  await page.goto("#/");
  await expect(eersteArtikel(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  const homeBeelden = verzoeken.filter((u) => u.includes("/media/beeld/"));
  console.log(`beeldverzoeken Home (eerste lading): ${homeBeelden.length}`);
  expect(homeBeelden.length, "foto's via de proxy").toBeGreaterThan(0);
  expect(homeBeelden.every((u) => BEELDHOSTS.some((h) => u.includes(`/media/beeld/${h}/`))), "proxy-pad met host").toBe(true);
  await eersteArtikel(page).click();
  await expect(page.locator(".d-title").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  const alles = verzoeken.filter((u) => u.includes("/media/beeld/"));
  console.log(`beeldverzoeken Home + artikel: ${alles.length}`);
  expect(verzoeken.filter((u) => BEELDHOSTS.some((h) => new URL(u).hostname === h)), "niets rechtstreeks").toEqual([]);
});

// #473 vangnet: geeft de proxy een fout (bijv. botbescherming van de uitgever), dan laadt de foto rechtstreeks en valt hij niet weg.
const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const groot = (() => { const w = 400, h = 300, ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.alloc((w * 3 + 1) * h, 120))), chunk("IEND", Buffer.alloc(0))]); })();
test("Home: proxy geeft 403, foto laadt rechtstreeks en blijft zichtbaar (vangnet)", async ({ page }) => {
  const proxy = [], direct = [];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (route) => { direct.push(route.request().url()); return route.fulfill({ status: 200, contentType: "image/png", body: groot }); });
  await page.route("**/media/beeld/**", (route) => { proxy.push(route.request().url()); return route.fulfill({ status: 403, body: "nee" }); });
  await page.route("**/data.json*", async (route) => {
    const r = await route.fetch();
    const d = await r.json();
    d.items = d.items.map((it, n) => ({ ...it, beeld: undefined, beelden: [`https://prod-img.telegraaf.nl/public/vangnet-${n}.jpg?w=1024`] }));
    await route.fulfill({ response: r, json: d });
  });
  await page.goto("#/");
  await expect(eersteArtikel(page)).toBeVisible();
  const img = page.locator('img[src^="https://prod-img.telegraaf.nl/public/vangnet-"]').first();
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((i) => i.complete && i.naturalWidth)).toBe(400);
  expect(proxy.length, "proxy is eerst geprobeerd").toBeGreaterThan(0);
  expect(direct.some((u) => u.includes("prod-img.telegraaf.nl/public/vangnet-")), "daarna rechtstreeks").toBe(true);
  // Geen retrystorm: de proxy wordt per foto begrensd geprobeerd. Per foto telt een verzoek van het <img>, één van de voorlader
  // (preloadBeeld gebruikt een eigen Image, #1182/#725) en één voor een kaartslide die opnieuw wordt geplaatst; daarna gaat het rechtstreeks.
  const perUrl = {};
  for (const u of proxy) perUrl[u] = (perUrl[u] || 0) + 1;
  const teVaak = Object.entries(perUrl).filter(([, n]) => n > 3);
  expect(teVaak, "proxy per foto hooguit drie keer (img, voorlader, herplaatsing)").toEqual([]);
});
