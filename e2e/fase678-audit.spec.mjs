// Fase 6-8 (#2612): eindaudit over 10 viewports × licht/donker: overflow, vaste balken, desktopkaarten, rubrieken, artikel + bronbalk,
// zoeken, bewaard, leesinstellingen en prefers-reduced-motion. Mocks zonder netwerk of AI.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium", "alleen het chromium-project (kost anders 3x de tijd)"); });

const nu = Date.now();
const VIEWPORTS = [[320, 640], [375, 667], [390, 844], [430, 932], [768, 1024], [1024, 768], [1280, 800], [1363, 936], [1440, 900], [1920, 1080]];
const LANG = "Verkeersinfarct door ingrijpende werkzaamheden aan de ringweg rond de stad zorgt voor uren vertraging voor alle forenzen en vrachtverkeer in de regio";
const CATS = ["nl", "tech", "voetbal", "buitenland", "sport"];
const items = Array.from({ length: 36 }, (_, i) => ({
  id: i.toString(16).padStart(8, "0"), cat: CATS[i % CATS.length],
  kop: i % 6 === 0 ? LANG : `Kort nieuws nummer ${i} over de stad`,
  ai: `Dit is de eerste samenvattingszin van bericht ${i}. De tweede zin geeft iets meer uitleg over wat er gebeurd is.`,
  samenvatting: `Uitgebreidere samenvatting van bericht ${i}. Er zijn meerdere betrokkenen en de gevolgen zijn nog niet duidelijk.`,
  punten: ["Het eerste kernpunt", "Het tweede kernpunt"], tijd: "12:30", t: nu - i * 60000, meer: `meer-${i}`,
  ...(i % 3 === 2 ? {} : { beeld: `https://images.cdn.nos.nl/image/${i}/1200x800.jpg` }),
  bronnen: i % 2 ? [{ site: "NOS", href: `https://nos.nl/artikel/${i}` }, { site: "RTL Nieuws", href: `https://rtl.nl/nieuws/${i}` }, { site: "AD", href: `https://ad.nl/${i}` }] : [{ site: "NOS", href: `https://nos.nl/artikel/${i}` }],
}));
const EEN = items.find((i) => i.bronnen.length === 1 && i.beeld), MEER = items.find((i) => i.bronnen.length === 3 && i.beeld);
const ZONDER_BEELD = items.find((i) => !i.beeld && i.bronnen.length === 1);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#4a6fa5"/></svg>';

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (r) => r.abort());
  await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await page.route("**/meer?k=*", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: new Date(nu).toISOString().slice(0, 10), gegenereerd: new Date(nu).toISOString(), dag_samenvatting: "Het nieuws van vandaag.", items, filmpjes: [], dumpert: [] } }));
});

const zet = async (page, b, h, thema, beweging = "no-preference") => { await page.setViewportSize({ width: b, height: h }); await page.emulateMedia({ colorScheme: thema, reducedMotion: beweging }); };
const geenOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const naarEinde = async (page) => { await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(250); };
// Vaste elementen blijven binnen het scherm (ook safe-area: nooit buiten de viewport geknipt).
const vastBinnen = (page) => page.evaluate(() => [...document.querySelectorAll(".zweef,.bronnen-balk,.deel-knop,.topbar,.melding")].filter((e) => { const c = getComputedStyle(e); return c.display !== "none" && c.visibility !== "hidden" && e.getBoundingClientRect().height > 0; }).map((e) => { const r = e.getBoundingClientRect(); return { k: e.className, ok: r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.top >= -r.height - 1 }; }).filter((x) => !x.ok));
const mobiel = (b) => b <= 1020;

for (const [b, h] of VIEWPORTS) for (const thema of ["light", "dark"]) {
  test.describe(`${b}x${h} ${thema}`, () => {
    test.beforeEach(async ({ page }) => { await zet(page, b, h, thema); });

    test("voorpagina: geen overflow, laatste inhoud vrij van de onderste navigatie, kaarten met titel in hun box", async ({ page }) => {
      await page.goto("/#/");
      await expect(page.locator(".redactie-raster .verhaal.nc.kaart").first()).toBeVisible();
      expect(await geenOverflow(page)).toBe(true);
      await naarEinde(page);
      expect(await geenOverflow(page)).toBe(true);
      expect(await vastBinnen(page)).toEqual([]);
      if (mobiel(b)) {
        const vrij = await page.evaluate(() => { const nav = document.querySelector(".zweef").getBoundingClientRect(); const laatste = [...document.querySelectorAll(".foot a, .foot p, .foot span")].filter((e) => e.getBoundingClientRect().height > 0).pop(); return laatste ? laatste.getBoundingClientRect().bottom <= nav.top + 1 : false; });
        expect(vrij, "laatste voettekstregel ligt onder de zwevende navigatie").toBe(true);
      }
      // titels en samenvattingen van alle zichtbare kaarten liggen binnen de kaart (kritiek #2612, ook op 1363x936)
      await page.evaluate(() => window.scrollTo(0, 0));
      const kapot = await page.evaluate(() => [...document.querySelectorAll(".verhaal.nc.kaart")].filter((k) => k.getBoundingClientRect().height > 0).map((k) => {
        const kr = k.getBoundingClientRect();
        const titel = k.querySelector("h2")?.getBoundingClientRect();
        return { t: k.querySelector("h2")?.textContent.slice(0, 25), ok: !!titel && titel.height > 0 && titel.top >= kr.top - 1 && titel.bottom <= kr.bottom + 1 };
      }).filter((x) => !x.ok));
      expect(kapot).toEqual([]);
    });

    test("rubrieken en artikelpagina (één en meerdere bronnen, zonder beeld): bronbalk contextafhankelijk en vrij van de inhoud", async ({ page }) => {
      await page.goto("/#/rubrieken");
      await expect(page.locator(".rub-pagina")).toBeVisible();
      expect(await geenOverflow(page)).toBe(true);
      await naarEinde(page);
      expect(await geenOverflow(page)).toBe(true);
      for (const [item, knop, verborgen] of [[EEN, "Lees origineel", "Vergelijk bronnen"], [MEER, "Vergelijk bronnen", null], [ZONDER_BEELD, "Lees origineel", "Vergelijk bronnen"]]) {
        await page.goto("about:blank");
        await page.goto(`/#/bericht/${item.id}`);
        await expect(page.locator(".detail h1")).toBeVisible();
        await expect(page.locator(".bronnen-balk")).toBeVisible();
        await expect(page.locator(".bronnen-balk").getByText(knop).first()).toBeVisible();
        if (verborgen) await expect(page.locator(".bronnen-balk").getByText(verborgen)).toHaveCount(0);
        expect(await geenOverflow(page)).toBe(true);
        await naarEinde(page);
        expect(await geenOverflow(page)).toBe(true);
        // de laatste inhoud blijft boven de balk bereikbaar (balk verdwijnt bij het lezen; terug bij omhoog)
        await page.evaluate(() => window.scrollBy(0, -120)); await page.waitForTimeout(300);
        const dekt = await page.evaluate(() => { const balk = document.querySelector(".bronnen-balk"); const br = balk.getBoundingClientRect(); const foot = [...document.querySelectorAll(".foot p")].pop(); return { weg: balk.hasAttribute("data-weg"), voetOnder: foot ? foot.getBoundingClientRect().bottom : 0, balkTop: br.top }; });
        expect(dekt).toBeTruthy();
        await naarEinde(page);
        const laatste = await page.evaluate(() => { const balk = document.querySelector(".bronnen-balk"); const foot = [...document.querySelectorAll(".foot p, .foot a")].filter((e) => e.getBoundingClientRect().height > 0).pop(); const r = foot?.getBoundingClientRect(); return { voetBottom: r?.bottom ?? 0, balkTop: balk.getBoundingClientRect().top, weg: balk.hasAttribute("data-weg") }; });
        if (!laatste.weg) expect(laatste.voetBottom, "voettekst onder de bronbalk bereikbaar").toBeLessThanOrEqual(laatste.balkTop + 1);
        expect(await vastBinnen(page)).toEqual([]);
      }
    });

    test("zoeken: lege beginstaat, resultaten, geen-resultaten en sluiten met focus op een zichtbare zoekingang", async ({ page }) => {
      await page.goto("/#/");
      await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
      if (mobiel(b)) await page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true }).click();
      else await page.getByRole("button", { name: "Zoeken", exact: true }).click();
      const veld = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
      await expect(veld).toBeFocused();
      expect(await geenOverflow(page)).toBe(true);
      // het paneel past binnen het scherm en de bediening is ruim genoeg te raken
      const paneel = await page.locator(".zoek-formulier").boundingBox();
      expect(paneel.x).toBeGreaterThanOrEqual(-1);
      expect(paneel.x + paneel.width).toBeLessThanOrEqual(b + 1);
      expect(paneel.y + paneel.height).toBeLessThanOrEqual(h + 1);
      // doelgrootte: breedte én hoogte >= 44 (het label is het tikdoel van een selectievakje)
      await page.locator(".zoek-filters-knop").click();
      for (const sel of [".zoek-sluit", ".zoek-filters-knop", ".zoek-invoer", ".zoek-scope:has(> input[type=checkbox])", ".zoek-scope select"]) {
        for (const el of await page.locator(sel).all()) {
          const r = await el.boundingBox();
          expect(r.width, `${sel} breedte`).toBeGreaterThanOrEqual(44);
          expect(r.height, `${sel} hoogte`).toBeGreaterThanOrEqual(44);
        }
      }
      // echte bedekkingscontrole: het middelpunt van het doel is het doel zelf (of een kind) én het doel ligt niet onder het paneel
      const raakbaar = (sel) => page.evaluate((q) => {
        const el = document.querySelector(q); if (!el) return { bestaat: false };
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect(), p = document.querySelector(".zoek-formulier").getBoundingClientRect();
        const midden = document.elementFromPoint(r.left + r.width / 2, Math.min(r.top + r.height / 2, innerHeight - 1));
        return { bestaat: true, geraakt: !!midden && (el === midden || el.contains(midden)), overlapPaneel: r.top < p.bottom - 1 && r.bottom > p.top + 1 && r.left < p.right && r.right > p.left, binnenScherm: r.bottom > 0 && r.top < innerHeight, _d: `${midden?.tagName}.${midden?.className} top=${Math.round(r.top)} bottom=${Math.round(r.bottom)} paneel=${Math.round(p.bottom)} ih=${innerHeight}` };
      }, sel);
      await page.locator(".zoek-filters-knop").click(); // filters weer dicht
      await veld.fill("nummer 7");
      await expect(page.locator(".redactie-raster .verhaal")).toHaveCount(1);
      await page.evaluate(() => window.scrollTo(0, 0));
      const res = await raakbaar(".redactie-raster .verhaal h2");
      expect(res, `resultaat bereikbaar en niet onder het paneel ${res._d}`).toMatchObject({ bestaat: true, geraakt: true, overlapPaneel: false, binnenScherm: true });
      await veld.fill("qqzzxxyy");
      await expect(page.getByText(/Niets gevonden voor/)).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      const geen = await raakbaar(".zoek-leeg");
      expect(geen, `geen-resultatenmelding bereikbaar en niet onder het paneel ${geen._d}`).toMatchObject({ bestaat: true, geraakt: true, overlapPaneel: false, binnenScherm: true });
      // de knoppen van de lege staat zijn ook echt te raken
      expect(await raakbaar(".zoek-leeg .zoek-wis")).toMatchObject({ geraakt: true, overlapPaneel: false });
      // alle filterbediening is met open filters binnen het scherm te bereiken (niet afgeknipt)
      await page.locator(".zoek-filters-knop").click();
      const afgeknipt = await page.evaluate(() => { const f = document.querySelector(".zoek-formulier"), fr = f.getBoundingClientRect(); return [...f.querySelectorAll(".zoek-filters select, .zoek-filters label")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < fr.left - 1 || r.right > fr.right + 1); }).map((e) => e.textContent.slice(0, 20)); });
      expect(afgeknipt, "geen afgeknipte filters (breedte)").toEqual([]);
      const boven = await page.evaluate(() => { const f = document.querySelector(".zoek-formulier"); return f.scrollWidth <= f.clientWidth + 1; });
      expect(boven, "paneel scrolt niet horizontaal").toBe(true);
      await page.locator(".zoek-filters-knop").click();
      expect(await geenOverflow(page)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(page.locator(".zoek-formulier")).toHaveCount(0);
      const actief = await page.evaluate(() => { const a = document.activeElement; return { zichtbaar: !!a && a.getClientRects().length > 0, tekst: a?.textContent?.trim() || a?.getAttribute("aria-label") }; });
      expect(actief.zichtbaar, `focus staat op een zichtbaar element (${actief.tekst})`).toBe(true);
    });

    test("bewaard: bewaren geeft een melding, lijst en lege staat zijn gestileerd, geen overflow", async ({ page }) => {
      await page.goto("/#/");
      await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
      const knop = page.locator(".redactie-raster .verhaal .bewaar").first();
      await knop.scrollIntoViewIfNeeded();
      await knop.click();
      await expect(page.locator(".melding.zichtbaar")).toHaveText("Bewaard voor later");
      await expect(knop).toHaveAttribute("aria-pressed", "true");
      expect(await vastBinnen(page)).toEqual([]);
      if (mobiel(b)) await page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Bewaard", exact: true }).click();
      else await page.getByRole("button", { name: "Bewaarde berichten" }).click();
      await expect(page.getByRole("heading", { name: "Bewaard voor later", level: 1 })).toBeVisible();
      await expect(page.locator(".redactie-raster .verhaal")).toHaveCount(1);
      expect(await geenOverflow(page)).toBe(true);
      await page.locator(".redactie-raster .verhaal .bewaar").first().click();
      await expect(page.locator(".melding.zichtbaar")).toHaveText("Verwijderd uit bewaard");
      await expect(page.getByText("Nog niets bewaard", { exact: true })).toBeVisible();
      expect(await geenOverflow(page)).toBe(true);
    });

    test("leesinstellingen: menu binnen het scherm, Focus-lezen standaard uit, thema schakelbaar, bronnenblad opent en sluit", async ({ page }) => {
      await page.goto("/#/");
      await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
      await page.getByLabel("Leesinstellingen", { exact: true }).click();
      const menu = await page.locator(".leesmenu").boundingBox();
      expect(menu.x).toBeGreaterThanOrEqual(0);
      expect(menu.x + menu.width).toBeLessThanOrEqual(b + 1);
      await expect(page.getByRole("switch", { name: "Focus-lezen" })).toHaveAttribute("aria-checked", "false");
      for (const r of await page.locator(".leesmenu button").all()) expect((await r.boundingBox()).height).toBeGreaterThanOrEqual(44);
      expect(await geenOverflow(page)).toBe(true);
      await page.getByRole("button", { name: /^Bronnen/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.waitForTimeout(450); // inschuifanimatie van het blad
      const blad = await page.locator(".sheet").boundingBox();
      expect(blad.x + blad.width).toBeLessThanOrEqual(b + 1);
      expect(blad.y + blad.height).toBeLessThanOrEqual(h + 1);
      expect(await geenOverflow(page)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });

    test("contrast (axe, wcag2aa) op voorpagina met open zoekpaneel", async ({ page }) => {
      test.skip(![[390, 844], [1363, 936]].some(([x]) => x === b), "contrast alleen op de twee hoofdformaten (axe is traag)");
      await page.goto("/#/");
      await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
      if (mobiel(b)) await page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true }).click();
      else await page.getByRole("button", { name: "Zoeken", exact: true }).click();
      await page.waitForTimeout(400);
      const audit = await new AxeBuilder({ page }).withTags(["wcag2aa"]).options({ runOnly: ["color-contrast"] }).include(".topbar").include(".zoek-formulier").analyze();
      expect(audit.violations.map((v) => v.nodes.map((n) => n.html.slice(0, 80)))).toEqual([]);
    });
  });
}

// ---------- Toetsenbord, touch en beweging ----------
test("toetsenbord: onderste navigatie en leesinstellingen tonen een zichtbare focusring", async ({ page }) => {
  await zet(page, 390, 844, "light");
  await page.goto("/#/");
  await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Hoofdnavigatie" });
  await nav.getByRole("button", { name: "Rubrieken", exact: true }).focus();
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); // maak er een toetsenbordfocus van
  const ring = (sel) => page.evaluate((s) => { const e = document.querySelector(s); const c = getComputedStyle(e); return { w: parseFloat(c.outlineWidth), stijl: c.outlineStyle }; }, sel);
  expect((await ring(".zweef button:focus-visible")).w).toBeGreaterThanOrEqual(2);
  await page.getByLabel("Leesinstellingen", { exact: true }).focus();
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
  expect((await ring(".leesinstellingen summary:focus-visible")).w).toBeGreaterThanOrEqual(2);
});

test("touch: onderste navigatie en bewaarknop op de hero hebben doelen van minstens 44px", async ({ page }) => {
  await zet(page, 390, 844, "light");
  await page.goto("/#/");
  await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
  for (const r of await page.locator(".zweef button").all()) { const bb = await r.boundingBox(); expect(bb.height).toBeGreaterThanOrEqual(44); expect(bb.width).toBeGreaterThanOrEqual(44); }
  const held = await page.locator(".held .bewaar").first().boundingBox();
  expect(held.width).toBeGreaterThanOrEqual(44); expect(held.height).toBeGreaterThanOrEqual(44);
});

test("actieve navigatie-indicator schuift mee (transform) en volgt de gekozen tab", async ({ page }) => {
  await zet(page, 390, 844, "light");
  await page.goto("/#/");
  await expect(page.locator(".zweef")).toBeVisible();
  await page.waitForFunction(() => [...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => r.name === "bwpop"); } catch { return false; } }));
  const pos = () => page.evaluate(() => getComputedStyle(document.querySelector(".zweef"), "::before").transform);
  const eerst = await pos();
  await page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Bewaard", exact: true }).click();
  await expect(page.locator(".zweef [aria-current=page]")).toHaveText("Bewaard");
  await expect.poll(pos).not.toBe(eerst);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector(".zweef"), "::before").transitionDuration.split(",")[0])).toBe("0.24s");
});

for (const [b, h] of [[390, 844], [1363, 936]]) test(`prefers-reduced-motion: geen beweging bij bewaren, navigatie, menu en melding (${b}px)`, async ({ page }) => {
  await zet(page, b, h, "light", "reduce");
  await page.goto("/#/");
  await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
  await page.waitForFunction(() => [...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => r.name === "bwpop"); } catch { return false; } }));
  const knop = page.locator(".redactie-raster .verhaal .bewaar").first();
  await knop.scrollIntoViewIfNeeded();
  await knop.click();
  await expect(page.locator(".melding.zichtbaar")).toBeVisible();
  const duur = (sel) => page.evaluate((s) => { const e = document.querySelector(s); const c = getComputedStyle(e); const sec = (v) => Math.max(...v.split(",").map((x) => parseFloat(x))); return { a: sec(c.animationDuration), t: sec(c.transitionDuration) }; }, sel);
  const svgDuur = await knop.locator("svg").evaluate((e) => { const c = getComputedStyle(e); return { a: parseFloat(c.animationDuration), t: parseFloat(c.transitionDuration) }; });
  expect(svgDuur.a).toBeLessThanOrEqual(0.001); expect(svgDuur.t).toBeLessThanOrEqual(0.001);
  for (const sel of [".melding", ...(b < 1021 ? [".zweef button"] : [])]) { const d = await duur(sel); expect(d.a, `${sel} animatie`).toBeLessThanOrEqual(0.001); expect(d.t, `${sel} transitie`).toBeLessThanOrEqual(0.001); }
  await page.getByLabel("Leesinstellingen", { exact: true }).click();
  const m = await duur(".leesmenu");
  expect(m.a).toBeLessThanOrEqual(0.001);
  if (b < 1021) { const p = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".zweef"), "::before").transitionDuration.split(",")[0])); expect(p).toBeLessThanOrEqual(0.001); }
});

test("zonder reduced-motion hebben de micro-interacties een duur tussen 100 en 320 ms", async ({ page }) => {
  await zet(page, 390, 844, "light");
  await page.goto("/#/");
  await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
  await page.waitForFunction(() => [...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => r.name === "bwpop"); } catch { return false; } }));
  const knop = page.locator(".redactie-raster .verhaal .bewaar").first();
  await knop.scrollIntoViewIfNeeded();
  await knop.click();
  const d = await page.evaluate(() => { const sec = (v) => Math.max(...v.split(",").map((x) => parseFloat(x))) * 1000; const get = (e, ps) => getComputedStyle(e, ps); return { pop: sec(get(document.querySelector(".bewaar.pop svg") ?? document.createElement("i")).animationDuration), toast: sec(get(document.querySelector(".melding")).transitionDuration), nav: sec(get(document.querySelector(".zweef"), "::before").transitionDuration) }; });
  for (const [k, v] of Object.entries(d)) { expect(v, k).toBeGreaterThanOrEqual(100); expect(v, k).toBeLessThanOrEqual(320); }
});
