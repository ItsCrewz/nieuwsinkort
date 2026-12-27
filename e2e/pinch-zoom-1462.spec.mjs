import { test, expect } from "@playwright/test";
import { ARTIKEL, openKaartFeed } from "./hulp.mjs";

test("mobiele zoom op foto en navigatie laat bediening bereikbaar", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
  await page.goto("/");
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.className = "bl multi";
    host.style.cssText = "position:fixed;top:150px;left:0;width:100%;height:220px;z-index:9999";
    host.innerHTML = '<div class="bl-track"><div class="bl-slide"><img alt="" src="/apple-touch-icon.png"></div></div>';
    document.body.append(host);
  });
  const track = page.locator(".bl-track").last();
  await expect(track).toBeVisible();
  for (const doel of [track, page.locator(".topbar"), page.locator(".tabs")]) {
    await expect(doel).toHaveCSS("touch-action", /pinch-zoom|manipulation/);
  }
  await expect(page.locator(".topbar")).toBeVisible();
});

test("toetsenbord bedient foto's bij vergrote viewport", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele emulatie vereist");
  await page.route("**/foto-*.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>' }));
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
  await page.goto("/");
  if (process.env.PINCH_MUTATIE) await page.addStyleTag({ content: process.env.PINCH_MUTATIE }); // negatieve controle: breek een regel en zie de test rood worden
  await page.evaluate(async () => {
    const React = await import("/node_modules/.vite/deps/react.js");
    const ReactDOM = await import("/node_modules/.vite/deps/react-dom_client.js");
    const { Beelden } = await import("/src/beelden.tsx");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:100px 0 0;z-index:9999;background:white";
    document.body.append(host);
    (ReactDOM.createRoot || ReactDOM.default.createRoot)(host).render((React.createElement || React.default.createElement)(Beelden, { urls: ["/foto-1.svg", "/foto-2.svg"] }));
  });
  const groep = page.getByRole("group", { name: "Foto's" }).last();
  await expect(groep).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
  expect(await page.evaluate(() => window.visualViewport.scale)).toBe(2);
  await groep.focus();
  await page.keyboard.press("ArrowRight");
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 2 van 2");
  await page.keyboard.press("ArrowLeft");
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
  await expect(groep).toBeFocused();
});

test("echt pinchgebaar vergroot foto en navigatie", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
  await page.goto("/");
  await page.route("**/foto-*.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>' }));
  await page.evaluate(async () => {
    const React = await import("/node_modules/.vite/deps/react.js");
    const ReactDOM = await import("/node_modules/.vite/deps/react-dom_client.js");
    const { Beelden } = await import("/src/beelden.tsx");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;top:150px;left:0;width:100%;height:220px;z-index:9999";
    document.body.append(host);
    (ReactDOM.createRoot || ReactDOM.default.createRoot)(host).render((React.createElement || React.default.createElement)(Beelden, { urls: ["/foto-1.svg", "/foto-2.svg"] }));
  });
  await expect(page.getByRole("group", { name: "Foto's" }).last()).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  for (const doel of [page.locator(".bl-track").last(), page.locator(".topbar"), page.locator(".tabs")]) {
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    const box = await doel.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const points = (distance) => [{ x: x - distance, y, id: 1 }, { x: x + distance, y, id: 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(10) });
    for (let distance = 15; distance <= 100; distance += 5) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(distance) });
    }
    expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
    await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
    await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
  }
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await page.locator(".bl-track").last().focus();
  await page.keyboard.press("ArrowRight");
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 2 van 2");
  await page.keyboard.press("ArrowLeft");
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 1 van 2");
  // Het label springt direct om, maar de carrousel scrolt nog soepel terug; een veeg tijdens die animatie
  // wordt onderbroken. Wacht dus op de echte scrollpositie (en de teruggezette paginaschaal) vóór de veeg.
  await expect.poll(() => page.locator(".bl-track").last().evaluate((el) => el.scrollLeft)).toBe(0);
  await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
  await expect.poll(() => page.evaluate(() => visualViewport.scale)).toBe(1);
  const box = await page.locator(".bl-track").last().boundingBox();
  const y = box.y + box.height / 2;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width * 0.8, y }] });
  for (let d = 30; d <= 240; d += 30) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: box.x + box.width * 0.8 - d, y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator(".bl [aria-live=polite]").last()).toHaveText("Foto 2 van 2");
  await expect.poll(() => page.locator(".bl-track").last().evaluate((el) => el.scrollLeft / el.clientWidth)).toBeCloseTo(1, 1);
});

// ---- Restcriteria #1462: hulpfuncties. Alle aanraakpunten zijn schermpixels van de visuele viewport
// (CDP Input.dispatchTouchEvent); `boundingBox()` is onder paginaschaal onbetrouwbaar, dus we rekenen zelf om.
async function zetFotos(page) {
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.route("**/foto-*.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>' }));
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
  await page.goto("/");
  if (process.env.PINCH_MUTATIE) await page.addStyleTag({ content: process.env.PINCH_MUTATIE });
  await page.evaluate(async () => {
    const React = await import("/node_modules/.vite/deps/react.js");
    const ReactDOM = await import("/node_modules/.vite/deps/react-dom_client.js");
    const { Beelden } = await import("/src/beelden.tsx");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;top:150px;left:0;width:100%;height:220px;z-index:9999";
    document.body.append(host);
    (ReactDOM.createRoot || ReactDOM.default.createRoot)(host).render((React.createElement || React.default.createElement)(Beelden, { urls: ["/foto-1.svg", "/foto-2.svg"] }));
  });
  await expect(page.getByRole("group", { name: "Foto's" }).last()).toBeVisible();
  return page.context().newCDPSession(page);
}
const schaal = (page) => page.evaluate(() => visualViewport.scale);
const label = (page) => page.locator(".bl [aria-live=polite]").last();
// Midden van het zichtbare deel van een element, in schermpixels van de visuele viewport.
const midden = (page, selector) => page.evaluate((sel) => {
  const el = [...document.querySelectorAll(sel)].pop(); // laatste match: de fotocarrousel is als laatste toegevoegd
  const r = el.getBoundingClientRect();
  const v = visualViewport;
  const l = Math.max(r.left, v.offsetLeft), rt = Math.min(r.right, v.offsetLeft + v.width);
  const t = Math.max(r.top, v.offsetTop), b = Math.min(r.bottom, v.offsetTop + v.height);
  return { x: (l + rt) / 2 - v.offsetLeft, y: (t + b) / 2 - v.offsetTop, links: l + 8 - v.offsetLeft, rechts: rt - 8 - v.offsetLeft };
}, selector);
const touch = (cdp, type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
// Twee vingers uit elkaar; blijft liggen of laat los (`los`). Geeft de schaal tijdens het gebaar terug.
async function pinch(page, cdp, p, { los = true } = {}) {
  await page.evaluate(() => { window.viewportKlaar = new Promise((resolve) => visualViewport.addEventListener("scrollend", resolve, { once: true })); });
  const punten = (d) => [{ x: p.x - d, y: p.y, id: 1 }, { x: p.x + d, y: p.y, id: 2 }];
  await touch(cdp, "touchStart", punten(10));
  for (let d = 15; d <= 100; d += 5) await touch(cdp, "touchMove", punten(d));
  const tijdens = await schaal(page);
  if (los) {
    await touch(cdp, "touchEnd", []);
    await page.evaluate(() => window.viewportKlaar);
  }
  return tijdens;
}
// Eén vinger horizontaal van `van` naar `naar` (schermpixels), in vaste stappen van 20.
async function veeg(cdp, y, van, naar) {
  const stap = naar < van ? -20 : 20;
  await touch(cdp, "touchStart", [{ x: van, y }]);
  for (let x = van + stap; stap < 0 ? x >= naar : x <= naar; x += stap) await touch(cdp, "touchMove", [{ x, y }]);
  await touch(cdp, "touchEnd", []);
}


async function zetApp(page) {
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
  await openKaartFeed(page, "/#/"); // de foto's staan in de optionele kaartfeed
  if (process.env.PINCH_MUTATIE) await page.addStyleTag({ content: process.env.PINCH_MUTATIE });
  return page.context().newCDPSession(page);
}
const nfTop = (page) => page.evaluate(() => document.querySelector(".nf").scrollTop);
const vvTop = (page) => page.evaluate(() => visualViewport.offsetTop);
// Pinch met twee vingers; de vingers blijven liggen tenzij `los`. Geeft de schaal tijdens het gebaar.
async function pinchOp(page, cdp, selector, { los = true } = {}) {
  const m = await midden(page, selector);
  const tijdens = await pinch(page, cdp, m, { los });
  return tijdens;
}
// Eén vinger verticaal; `pauze` laat de vinger voor het loslaten stilstaan (geen momentum).
async function veegV(cdp, x, van, naar) {
  const stap = naar < van ? -10 : 10;
  await touch(cdp, "touchStart", [{ x, y: van }]);
  for (let y = van + stap; stap < 0 ? y >= naar : y <= naar; y += stap) await touch(cdp, "touchMove", [{ x, y }]);
  await touch(cdp, "touchEnd", []);
}
// Tik met één vinger op het midden van het zichtbare deel van een element (echte aanraakgebeurtenissen).
async function tik(page, cdp, selector) {
  const p = await midden(page, selector);
  await touch(cdp, "touchStart", [{ x: p.x, y: p.y }]);
  await touch(cdp, "touchEnd", []);
}
// Pan met één vinger tot het midden van het element in beeld is (vast maximum), zonder momentum.
async function paneNaar(page, cdp, selector) {
  for (let k = 0; k < 6; k++) {
    const r = await page.evaluate((sel) => {
      const e = document.querySelector(sel).getBoundingClientRect(); const v = visualViewport;
      const nodigX = (e.left + e.right) / 2 - (v.offsetLeft + v.width / 2), nodigY = (e.top + e.bottom) / 2 - (v.offsetTop + v.height / 2);
      return { nodigX, nodigY, okX: Math.abs(nodigX) < v.width / 2 - 8, okY: Math.abs(nodigY) < v.height / 2 - 8, w: v.width, h: v.height };
    }, selector);
    if (r.okX && r.okY) return;
    const ax = r.okX ? 0 : Math.sign(r.nodigX) * Math.min(Math.abs(r.nodigX), r.w * 0.6), ay = r.okY ? 0 : Math.sign(r.nodigY) * Math.min(Math.abs(r.nodigY), r.h * 0.6);
    const x = r.w / 2 + ax / 2, y = r.h / 2 + ay / 2;
    await page.evaluate(() => { window.viewportKlaar = new Promise((resolve) => visualViewport.addEventListener("scrollend", resolve, { once: true })); });
    const voor = await page.evaluate(() => ({ x: visualViewport.offsetLeft, y: visualViewport.offsetTop }));
    await touch(cdp, "touchStart", [{ x, y }]);
    for (let i = 1; i <= 6; i++) await touch(cdp, "touchMove", [{ x: x - (ax * i) / 6, y: y - (ay * i) / 6 }]);
    await expect.poll(() => page.evaluate(({ x, y }) => Math.abs(visualViewport.offsetLeft - x) + Math.abs(visualViewport.offsetTop - y), voor)).toBeGreaterThan(0);
    await touch(cdp, "touchEnd", []);
    await page.evaluate(() => window.viewportKlaar);
  }
  throw new Error(`niet in beeld te pannen: ${selector}`);
}
const mobiel = (browserName, isMobile) => test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");

// Restcriterium 2: foto's vegen bij behouden zoom. NB: CDP rekent aanraakpunten in CSS-pixels van de visuele
// viewport (clientX = x + offsetLeft), niet in schermpixels; een omrekening met `* scale` raakt het verkeerde element.
test("fotoveeg bij behouden pinchvergroting bladert door de carrousel", async ({ page, browserName, isMobile }) => {
  mobiel(browserName, isMobile);
  const cdp = await zetFotos(page);
  const m0 = await midden(page, ".bl-track");
  expect(await pinch(page, cdp, m0)).toBeGreaterThan(1); // schaal tijdens het gebaar
  await expect.poll(() => schaal(page)).toBeGreaterThan(1); // en erna
  await expect(label(page)).toHaveText("Foto 1 van 2");
  const m = await midden(page, ".bl-track");
  const breed = await page.evaluate(() => visualViewport.width);
  // Een veeg van een volle schermbreedte is bij deze vergroting maar een fractie van een foto (breed/schaal) en moet toch bladeren.
  await veeg(cdp, m.y, m.x + breed * 0.45, m.x - breed * 0.45);
  await expect(label(page)).toHaveText("Foto 2 van 2");
  expect(await schaal(page)).toBeGreaterThan(1);
  await expect.poll(() => page.locator(".bl-track").last().evaluate((el) => el.scrollLeft / el.clientWidth)).toBeCloseTo(1, 1);
  await veeg(cdp, m.y, m.x - breed * 0.45, m.x + breed * 0.45);
  await expect(label(page)).toHaveText("Foto 1 van 2");
  expect(await schaal(page)).toBeGreaterThan(1);
});

// Restcriterium 1: verticaal scrollen tijdens en na een pinch.
test("verticaal scrollen tijdens en na een pinch", async ({ page, browserName, isMobile }) => {
  mobiel(browserName, isMobile);
  const cdp = await zetApp(page);
  const m0 = await midden(page, ".nf");
  const punten = (d, dy = 0) => [{ x: m0.x - d, y: m0.y + dy, id: 1 }, { x: m0.x + d, y: m0.y + dy, id: 2 }];
  await touch(cdp, "touchStart", punten(10));
  for (let d = 15; d <= 100; d += 5) await touch(cdp, "touchMove", punten(d));
  expect(await schaal(page)).toBeGreaterThan(1); // tijdens de pinch
  const voor = await vvTop(page);
  // Vingers blijven liggen en schuiven omhoog: tweevingerspan tijdens de pinch verschuift het beeld.
  for (let dy = -20; dy >= -200; dy -= 20) await touch(cdp, "touchMove", punten(100, dy));
  await expect.poll(() => vvTop(page)).toBeGreaterThan(voor);
  expect(await schaal(page)).toBeGreaterThan(1);
  await touch(cdp, "touchEnd", []);
  // Na het loslaten scrolt één vinger de berichtenlijst, met behoud van de vergroting.
  const m1 = await midden(page, ".nf");
  const top1 = await nfTop(page);
  await veegV(cdp, m1.x, m1.y + 40, m1.y - 40);
  await expect.poll(() => nfTop(page)).toBeGreaterThan(top1);
  expect(await schaal(page)).toBeGreaterThan(1);
});

// Restcriterium 3: tabs, topbar en navigatie. Zoom op de bediening zelf (zoals een lezer doet) en bedien hem.
test("tabs en topbar bedienbaar bij behouden vergroting", async ({ page, browserName, isMobile }) => {
  mobiel(browserName, isMobile);
  const cdp = await zetApp(page);
  expect(await pinchOp(page, cdp, ".tabs")).toBeGreaterThan(1);
  expect(await schaal(page)).toBeGreaterThan(1);
  const gekozen = () => page.locator('.tabs [role="tab"][aria-selected="true"]').textContent();
  expect(await gekozen()).toBe("Voor jou");
  // Fase 4 (#2612): de topbar-bediening is nu het menu Leesinstellingen (Focus-lezen zit daarin). Open en sluit het met echte tikken.
  await paneNaar(page, cdp, ".leesinstellingen summary");
  await tik(page, cdp, ".leesinstellingen summary");
  await expect(page.locator(".leesinstellingen[open]")).toHaveCount(1);
  expect(await schaal(page)).toBeGreaterThan(1);
  await tik(page, cdp, ".leesinstellingen summary");
  await expect(page.locator(".leesinstellingen[open]")).toHaveCount(0);
  expect(await schaal(page)).toBeGreaterThan(1);
  // De rubriekbalk scrolt horizontaal; kies een rubriek die na de pinch al in de zichtbare viewport staat (niet de actieve) en tik erop.
  const doel = await page.evaluate(() => {
    const v = visualViewport;
    const tab = [...document.querySelectorAll('.tabs [role="tab"]')].find((t) => { const r = t.getBoundingClientRect(); const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2; return t.getAttribute("aria-selected") !== "true" && x > v.offsetLeft + 4 && x < v.offsetLeft + v.width - 4 && y > v.offsetTop && y < v.offsetTop + v.height; });
    if (!tab) return null;
    tab.setAttribute("data-pinch-doel", "1");
    return tab.textContent;
  });
  expect(doel, "er staat een niet-actieve rubriek in beeld").toBeTruthy();
  await paneNaar(page, cdp, '[data-pinch-doel="1"]');
  await tik(page, cdp, '[data-pinch-doel="1"]');
  await expect.poll(gekozen).toBe(doel);
  expect(await schaal(page)).toBeGreaterThan(1);
});

// ---- Overgenomen uit pinch-zoom (videofeed) ----
test("pinch op geopende videofeed en negatieve touch-actioncontrole", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "Chromium mobiele aanraakemulatie vereist");
  await page.route(/^(?!http:\/\/127\.0\.0\.1:4173\/)/, (route) => route.abort());
  await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
  const tijd = Date.parse("2026-01-15T12:00:00Z");
  const items = Array.from({ length: 3 }, (_, n) => ({ titel: `Testfilmpje ${n}`, ai: "", bron: "Dumpert", href: `https://www.dumpert.nl/item/${n}_abc`, embed: `https://media.test/${n}.mp4`, thumb: "", populariteit: "1 views", tijd: "12:00", soort: "short", t: tijd - n * 60000 }));
  await page.route("**/data.json*", (route) => route.fulfill({ json: { gegenereerd: new Date(tijd).toISOString(), datum: "15 januari 2026", dag_samenvatting: "", weer: {}, items: [], dumpert: items, filmpjes: [] } }));
  await page.goto("/#/dumpert");
  await page.locator(".vcard-open").first().tap();
  const feed = page.locator(".feed");
  await expect(feed).toHaveCSS("touch-action", /pinch-zoom/);
  await expect(feed).toBeVisible();
  if (process.env.PINCH_ZONDER_FIX === "1") await feed.evaluate((el) => { el.style.touchAction = "pan-y"; });
  const cdp = await page.context().newCDPSession(page);
  async function pinch() {
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    const box = await feed.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const punten = (d) => [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: punten(10) });
    for (let d = 15; d <= 100; d += 5) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: punten(d) });
    const tijdens = await page.evaluate(() => visualViewport.scale);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return { tijdens, na: await page.evaluate(() => visualViewport.scale) };
  }
  const zoom = await pinch();
  expect(zoom.tijdens).toBeGreaterThan(1);
  expect(zoom.na).toBeGreaterThan(1);
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  const scroller = page.locator(".feed-scroll");
  const viewport = await page.evaluate(() => ({ width: visualViewport.width, height: visualViewport.height }));
  const x = viewport.width / 2;
  const y = viewport.height * 0.8;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let d = 30; d <= viewport.height * 0.65; d += 10) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - d }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await feed.evaluate((el) => { el.style.touchAction = "pan-y"; });
  expect(await pinch()).toEqual({ tijdens: 1, na: 1 });
});

// ---- Overgenomen uit zoom-artikel-1462 ----
test("artikel blijft open tijdens pinch en pan bij vergroting", async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== "chromium" || !isMobile, "mobiele Chromium-emulatie vereist");
  await page.clock.setFixedTime(new Date("2026-10-28T12:00:00Z"));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await page.goto("/#/");
  await page.locator(ARTIKEL).first().click();
  const artikel = page.locator("article.detail");
  await expect(artikel).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const rect = await artikel.boundingBox();
  const y = Math.max(100, Math.min(rect.y + 100, 400));
  const punten = (d) => [{ x: 180 - d, y, id: 1 }, { x: 180 + d, y, id: 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: punten(10) });
  for (let d = 15; d <= 100; d += 5) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: punten(d) });
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  await expect(artikel).toBeVisible();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  // Vang elke tijdelijke veeg op: de klasse `veegt` mag nooit verschijnen terwijl de pagina vergroot is.
  await page.evaluate(() => {
    window.__veegt = 0;
    new MutationObserver(() => { if (document.querySelector("article.detail.veegt")) window.__veegt++; })
      .observe(document.querySelector("article.detail"), { attributes: true, attributeFilter: ["class"] });
  });
  // Pan meerdere keren naar rechts tot de visuele viewport de linkerrand raakt; daar levert de browser de aanraakbeweging volledig door.
  for (let ronde = 0; ronde < 4; ronde++) {
    // Begin op lopende tekst (kop of lead): knoppen en links starten bewust geen veeg.
    const py = await page.evaluate(() => {
      for (let y = 20; y < 390; y += 10) if (document.elementFromPoint(40, y)?.closest("article.detail .d-title, article.detail .d-lead")) return y;
      return 0;
    });
    if (!py) break; // artikel is al weg: de asserties hieronder melden dat
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 40, y: py }] });
    for (let x = 60; x <= 400; x += 20) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: py }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  expect(await page.evaluate(() => visualViewport.scale)).toBeGreaterThan(1);
  expect(await page.evaluate(() => window.__veegt)).toBe(0);
  await expect(artikel).toBeVisible();
  await expect(artikel).not.toHaveClass(/veegt/);
});
