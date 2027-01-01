import { test, expect, devices } from "@playwright/test";
import { ARTIKEL, layoutStil } from "./hulp.mjs";
import "../tests/regressie/1809-terugvegen-bewaard.mjs";

// Terugvegen in een artikel (iPhone-emulatie, echte aanraakgebeurtenissen via CDP). Fixture-data, externe verzoeken geblokkeerd.
// Lokaal zonder Playwright-chromium: PW_CHROME=/usr/bin/google-chrome.
// Draait alleen in het chromium-project (CDP-aanraking; zie playwright.config.mjs).
const { defaultBrowserType: _d, ...iphone } = devices["iPhone 15"];
test.use({ ...iphone, viewport: { width: 390, height: 844 }, launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });
const BEELD = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576"><rect width="1024" height="576" fill="#456"/></svg>';
const vulBeeld = (r) => r.fulfill({ contentType: "image/svg+xml", body: BEELD });
const FOTO = "https://redactie.rtl.nl/sites/default/files/content/images/2020/04/28/test.jpg";

async function veeg(page, van, naar, stappen = 8) {
  const cdp = await page.context().newCDPSession(page);
  const punt = (i) => [{ x: van[0] + ((naar[0] - van[0]) * i) / stappen, y: van[1] + ((naar[1] - van[1]) * i) / stappen }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: punt(0) });
  for (let i = 1; i <= stappen; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: punt(i) });
  return { eind: () => cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }) };
}

async function openArtikel(page, kaart) {
  await page.clock.setFixedTime(new Date("2026-10-28T12:00:00Z"));
  // Houd de hoogte van de kaarten stabiel als Home opnieuw wordt opgebouwd.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.request().resourceType() === "image" ? vulBeeld(r) : r.abort("blockedbyclient"));
  await page.route("**/media/beeld/**", vulBeeld);
  await page.goto("#/");
  const kop = kaart ? kaart.locator("a.verhaal-link") : page.locator(ARTIKEL).filter({ visible: true }).nth(2);
  await kop.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  await layoutStil(page);
  await expect(kop).toBeVisible();
  // Playwright kan vlak vóór de klik nog scrollen. Meet de positie waarmee het artikel echt opent.
  await kop.evaluate((el) => el.addEventListener("click", () => { window.positie583 = window.scrollY; }, { once: true, capture: true }));
  await kop.click();
  await expect(page.locator("article.detail")).toBeVisible();
  await expect(page.locator("article.detail .d-lead").first()).toBeVisible();
}

// Startpunt op de leadtekst: een vast y-punt raakt soms een afbeelding in een horizontaal scrollbaar blok (laadvolgorde), en dat negeert de hook bewust.
async function startY(page, tekst = "article.detail .d-lead") {
  // Wacht tot de intree-animatie klaar is: pas dan raakt het punt echt het artikel (de hook negeert aanrakingen erbuiten).
  let y = 0;
  await expect.poll(async () => {
    const b = await page.locator(tekst).first().boundingBox();
    y = Math.round(b.y + Math.min(b.height / 2, 12));
    return page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest("article.detail"), [60, y]);
  }).toBe(true);
  return y;
}

test("veeg naar rechts sluit het artikel", async ({ page }) => {
  await openArtikel(page);
  const y = await startY(page);
  const g = await veeg(page, [60, y], [300, y + 10]);
  await g.eind();
  await expect(page.locator("article.detail")).toHaveCount(0);
  await expect(page.locator(ARTIKEL).filter({ visible: true }).nth(2)).toBeVisible();
  await expect.poll(() => page.evaluate(() => Math.abs(window.scrollY - window.positie583))).toBeLessThan(3);
});

async function meetOverdracht(page) {
  await page.evaluate(() => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (cb) => {
      const blad = document.querySelector(".detail.blad");
      const r = blad?.getBoundingClientRect();
      const foto = blad?.querySelector(".d-img")?.getBoundingClientRect();
      const fotobreedte = foto && (Math.min(foto.right, innerWidth) - Math.max(foto.left, 0)) / foto.width;
      const t = start(cb);
      t.ready.then(() => {
        const root = document.documentElement;
        const maat = (v) => root.style.getPropertyValue(v).match(/-?[\d.]+(?=px)/g)?.map(Number);
        window.blad = {
          van: r && [r.left, r.width], begin: maat("--bt"), breedte: maat("--bb")?.[0],
          rond: maat("--br")?.[0], eind: [...(maat("--et") ?? []), ...(maat("--eb") ?? []), ...(maat("--eh") ?? [])],
          fotobreedte, fotoreis: root.hasAttribute("data-reis-foto"),
        };
      });
      return t;
    };
  });
}

async function controleerOverdracht(page, kaart, dx, metFotoreis) {
  await expect(page.locator("article.detail")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => !!window.blad)).toBe(true);
  const b = await page.evaluate(() => window.blad);
  expect(b.van).toBeDefined();
  expect(b.begin[0]).toBeGreaterThan(dx - 30);
  expect(Math.abs(b.begin[0] + b.breedte / 2 - (b.van[0] + b.van[1] / 2))).toBeLessThan(1);
  expect(b.rond).toBeGreaterThan(20);
  expect(b.fotoreis).toBe(metFotoreis);
  const { x, y, width, height } = await kaart.boundingBox();
  expect(b.eind).toHaveLength(4);
  b.eind.forEach((v, i) => expect(Math.abs(v - [x, y, width, height][i])).toBeLessThan(1.5));
  await expect.poll(() => page.evaluate(() => document.documentElement.style.length + document.body.style.length)).toBe(0);
  return b;
}

const gewoneKaart = "article.kaart:not(.rij, .kort, .geenbeeld)";
const gevallen = [
  { naam: "gewone kaart bovenaan", selector: gewoneKaart, thema: "light", dx: 130, fotoreis: true },
  { naam: "donkere compacte rij onderaan", selector: "article.kaart.rij:not(.besproken-herhaal)", thema: "dark", dx: 160, onder: true },
  { naam: "donkere kaart zonder foto", selector: "article.kaart.geenbeeld:not(.kort, .rij)", thema: "dark", dx: 160, geenFoto: true },
  { naam: "foto deels buiten de rechterrand", selector: gewoneKaart, thema: "light", dx: 260, fotoAfgesneden: true },
  { naam: "loslaten vóór het eerste animatieframe", selector: gewoneKaart, thema: "light", dx: 130, fotoreis: true, snel: true },
];

for (const { naam, selector, thema, dx, onder, geenFoto, snel, fotoAfgesneden, fotoreis = false } of gevallen) {
  test(`het blad klapt vanaf de vinger in: ${naam}`, async ({ page }) => {
    await page.addInitScript((keuze) => localStorage.setItem("nieuwsinkort-thema", keuze), thema);
    await page.route("**/data.json*", async (route) => {
      const data = await (await route.fetch()).json();
      for (const item of data.items) {
        delete item.beeld;
        item.beelden = geenFoto ? [] : [FOTO];
        delete item.alleenLink;
        item.aanvulling = Array.from({ length: 16 }, (_, i) => `Detail ${i + 1} uit het testartikel, met extra tekst onder de samenvatting.`);
      }
      await route.fulfill({ json: data });
    });
    const kaart = page.locator(selector).first();
    await openArtikel(page, kaart);
    await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
    await expect(page.locator("html")).not.toHaveAttribute("data-overgang", /.+/);
    const tekst = onder ? ".detail .d-body li:last-child" : undefined;
    if (onder) {
      await page.locator(tekst).scrollIntoViewIfNeeded();
      await expect(page.locator(tekst)).toBeInViewport();
      expect(await page.locator(".d-img").evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThan(0);
    }
    const y = await startY(page, tekst);
    await meetOverdracht(page);
    const artikel = page.locator("article.detail");
    if (snel) {
      // Binnen één browsertaak kan er tussen verplaatsen en loslaten geen frame draaien.
      const bladVoorLoslaten = await page.evaluate(([y, dx]) => {
        const doel = document.elementFromPoint(60, y);
        const stuur = (type, x) => {
          const punt = new Touch({ identifier: 1, target: doel, clientX: x, clientY: y });
          doel.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : [punt], changedTouches: [punt] }));
        };
        stuur("touchstart", 60);
        stuur("touchmove", 60 + dx);
        const blad = !!document.querySelector(".detail.blad");
        stuur("touchend", 60 + dx);
        return blad;
      }, [y, dx]);
      expect(bladVoorLoslaten).toBe(false);
    } else {
      const g = await veeg(page, [60, y], [60 + dx, y + 10]);
      await expect(artikel).toHaveClass(/blad/);
      await expect.poll(() => artikel.evaluate((e) => e.style.transform)).toContain(`translateX(${dx}px) translateY(6px) scale(`);
      await g.eind();
    }
    const b = await controleerOverdracht(page, kaart, dx, fotoreis);
    if (fotoAfgesneden) {
      expect(b.fotobreedte).toBeGreaterThan(0);
      expect(b.fotobreedte).toBeLessThan(0.5);
    }
  });
}

test("zonder View Transitions schuift het artikel nog gewoon weg", async ({ page }) => {
  await page.addInitScript(() => { Document.prototype.startViewTransition = undefined; });
  await openArtikel(page);
  const y = await startY(page);
  const g = await veeg(page, [60, y], [260, y + 40]);
  await expect(page.locator("article.detail")).not.toHaveClass(/blad/);
  await expect.poll(() => page.locator("article.detail").evaluate((e) => e.style.transform)).toBe("translateX(200px)");
  await g.eind();
  await expect(page.locator("article.detail")).toHaveCount(0);
});

test("blijft de navigatie uit, dan veert het blad terug", async ({ page }) => {
  await openArtikel(page);
  const y = await startY(page);
  await page.evaluate(() => { history.back = () => {}; });
  const g = await veeg(page, [60, y], [260, y + 10]);
  await g.eind();
  const artikel = page.locator("article.detail");
  await expect.poll(() => artikel.evaluate((e) => `${e.className.includes("blad")}|${e.getAttribute("style") ?? ""}`)).toBe("false|");
  await expect(artikel).toBeVisible();
});

test("korte veeg veert terug en laat het artikel staan", async ({ page }) => {
  await openArtikel(page);
  const y = await startY(page);
  const g = await veeg(page, [60, y], [90, y + 2], 4);
  await expect.poll(() => page.locator("article.detail").evaluate((e) => e.style.transform)).toContain("translateX");
  await g.eind();
  await expect.poll(() => page.locator("article.detail").evaluate((e) => e.style.transform)).toBe("");
  await expect(page.locator("article.detail")).toBeVisible();
});

test("genegeerde gebaren: linkerrand (iOS), verticaal scrollen, buiten het artikel, deelknop en uitgesloten kind doen niets", async ({ page }) => {
  await openArtikel(page);
  const y = await startY(page);
  const rand = await veeg(page, [5, y], [300, y + 5]);
  expect(await page.locator("article.detail").evaluate((e) => e.style.transform)).toBe("");
  await rand.eind();
  await expect(page.locator("article.detail")).toBeVisible();
  const vert = await veeg(page, [200, 600], [230, 200]);
  await vert.eind();
  await expect(page.locator("article.detail")).toBeVisible();
  expect(await page.locator("article.detail").evaluate((e) => e.style.transform)).toBe("");
  await page.evaluate(() => {
    const buiten = document.createElement("div");
    buiten.id = "veeg-buiten";
    buiten.style.cssText = "position:fixed;z-index:9999;left:40px;top:100px;width:300px;height:40px";
    document.body.append(buiten);
    const kind = document.createElement("input");
    kind.id = "veeg-invoer";
    kind.style.cssText = "position:fixed;z-index:9999;left:40px;top:200px;width:300px;height:40px";
    document.querySelector("article.detail").append(kind);
  });
  for (const selector of ["#veeg-buiten", ".deel-knop", "#veeg-invoer"]) {
    const vak = await page.locator(selector).boundingBox();
    const y = Math.round(vak.y + vak.height / 2);
    const x = Math.max(25, Math.round(vak.x + Math.min(vak.width / 2, 20)));
    const g = await veeg(page, [x, y], [x + 200, y]);
    expect(await page.locator("article.detail").evaluate((e) => e.style.transform)).toBe("");
    await g.eind();
    await expect(page.locator("article.detail")).toBeVisible();
  }
});


test("reduced motion: terugvegen sluit zonder animatie en herstelt de feed", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openArtikel(page);
  const y = await startY(page);
  const g = await veeg(page, [60, y], [300, y + 10]);
  expect(await page.locator("article.detail").evaluate((e) => e.style.transition)).toBe("none");
  await g.eind();
  await expect(page.locator("article.detail")).toHaveCount(0);
  await expect(page.locator(ARTIKEL).filter({ visible: true }).nth(2)).toBeVisible();
  await expect.poll(() => page.evaluate(() => Math.abs(window.scrollY - window.positie583))).toBeLessThan(3);
});

test("reduced motion: terugvegen bij behouden vergroting", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openArtikel(page);
  const y = await startY(page);
  const cdp = await page.context().newCDPSession(page);
  const punten = (d) => [{ x: 180 - d, y, id: 1 }, { x: 180 + d, y, id: 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: punten(10) });
  for (let d = 15; d <= 100; d += 5) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: punten(d) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  const g = await veeg(page, [40, y], [200, y + 5]);
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await g.eind();
  await expect(page.locator("article.detail")).toBeVisible();
});

test("terugvegen als onderdeel van een pinch sluit het artikel niet", async ({ page }) => {
  await openArtikel(page);
  const y = await startY(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 60, y, id: 1 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 60, y, id: 1 }, { x: 100, y, id: 2 }] });
  for (let d = 0; d <= 140; d += 10) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 60, y: y - d / 2, id: 1 }, { x: 100 + d, y: y + d / 2, id: 2 }] });
  }
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator("article.detail")).toBeVisible();
});
