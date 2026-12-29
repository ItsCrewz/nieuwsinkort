import { test, expect } from "@playwright/test";
import { ARTIKEL, openKaartFeed, frames } from "./hulp.mjs";

// Fase 4/6 (#2612): op smalle schermen (<=1020px) staat zoeken in de onderste navigatie ("Zoek"); op desktop in de kop ("Zoeken").
const KOP = "article.verhaal h2"; // titel van een verhaal op de redactionele voorpagina
const zoekKnop = (page) => ((page.viewportSize()?.width ?? 1280) <= 1020
  ? page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true })
  : page.getByRole("button", { name: "Zoeken", exact: true }));

test("Enter tijdens compositie behoudt focus en daarna werkt zoeken en sluiten", async ({ page, isMobile }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.goto("#/");
  const knop = zoekKnop(page);
  await knop.click();
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await invoer.fill("東京");
  await invoer.dispatchEvent("compositionstart", { data: "東京" });
  await invoer.press("Enter");
  await expect(invoer).toBeFocused();
  await expect(invoer).toHaveValue("東京");
  await invoer.dispatchEvent("compositionend", { data: "東京" });
  // Safari kan compositionend vóór de bevestigende Enter afvuren.
  const verhinderd = await invoer.evaluate((el) => !el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true })));
  expect(verhinderd).toBe(true);
  await expect(invoer).toBeFocused();
  await invoer.press("Enter");
  if (isMobile) await expect(invoer).not.toBeFocused();
  else await expect(invoer).toBeFocused();
  await expect(invoer).toHaveValue("東京");
  await invoer.focus();
  await invoer.press("Escape");
  await expect(invoer).toBeHidden();
  await expect(knop).toBeFocused();
  await knop.click();
  await invoer.fill("nieuws");
  await page.getByRole("button", { name: "Sluiten", exact: true }).click();
  await expect(invoer).toBeHidden();
  await expect(knop).toBeFocused();
});

test("zoeken op een smal scherm zonder extra verzoeken of opslag", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.goto("#/");
  await expect(page.locator(ARTIKEL).first()).toBeVisible();
  const opslag = await page.evaluate(() => ({ ...localStorage }));
  const verzoeken = [];
  page.on("request", (request) => { if (["fetch", "xhr"].includes(request.resourceType())) verzoeken.push(request.url()); });
  const knop = zoekKnop(page);
  const vak = await knop.boundingBox();
  expect(vak.width).toBeGreaterThanOrEqual(44);
  expect(vak.height).toBeGreaterThanOrEqual(44);
  const titel = await page.locator(KOP).first().innerText();
  const woord = titel.match(/[\p{L}]{4,}/u)?.[0];
  expect(woord).toBeTruthy();
  await knop.click();
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await expect(invoer).toBeFocused();
  await invoer.fill(`!${woord}!`);
  await expect(page.locator(ARTIKEL).first()).toBeVisible();
  await invoer.fill("");
  await expect(page.locator(ARTIKEL).first()).toBeHidden(); // #1629: leeg zoekscherm, niets van de pagina eronder
  expect(await invoer.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  await invoer.fill("onvindbarezoekterm506");
  await expect(page.locator("[aria-live=polite]").filter({ hasText: "0 resultaten" })).toBeAttached();
  await expect(page.getByText("Niets gevonden voor “onvindbarezoekterm506”")).toBeVisible();
  for (const term of [" ", "   ", "\t"]) {
    await invoer.fill(term);
    await expect(page.locator(KOP).first()).toHaveText(titel);
    await expect(page.locator(".zoek-leeg")).toHaveCount(0);
    await expect(page.locator(".zoek-status")).toBeEmpty();
  }
  for (const term of ["!!!", "😀", "...", "?!", "-", "\u200b", "\u200c", "\u200d", "\ufeff", "\u2060", " \u200b\ufeff "]) {
    await invoer.fill(term);
    await expect(page.locator(ARTIKEL)).toHaveCount(0);
    await expect(page.locator(".zoek-leeg")).toContainText("Voer letters of cijfers in om te zoeken.");
    await expect(page.locator(".zoek-status")).toHaveText("Voer letters of cijfers in om te zoeken.");
  }
  await invoer.fill("onvindbarezoekterm506");
  await page.getByRole("button", { name: "Wis zoekopdracht" }).click();
  await expect(invoer).toHaveValue("");
  await expect(invoer).toBeFocused();
  await expect(page.locator(ARTIKEL).first()).toBeHidden();
  await expect(page.locator(".zoek-status")).toBeEmpty();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await invoer.press("Escape");
  await expect(invoer).toBeHidden();
  await expect(knop).toBeFocused();
  await expect(page.locator(ARTIKEL).first()).toBeVisible();
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual(opslag);
  expect(verzoeken).toEqual([]);
});

test("sneltoets opent zoeken en Escape brengt focus terug", async ({ page, isMobile }) => {
  test.skip(isMobile, "De sneltoets is voor desktop.");
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.goto("#/");
  const knop = zoekKnop(page);
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await expect(knop).toBeVisible();
  await page.keyboard.press("/");
  await expect(invoer).toBeFocused();
  await page.keyboard.type("nieuws/");
  await expect(invoer).toHaveValue("nieuws/");
  await page.getByRole("button", { name: "Sluiten" }).focus();
  await page.keyboard.press("Escape");
  await expect(invoer).toBeHidden();
  await expect(knop).toBeFocused();
});

const bronnenSetup = async (page) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.goto("#/");
  await expect(zoekKnop(page)).toBeVisible();
  // Fase 4 (#2612): Bronnen staat in het menu Leesinstellingen.
  return { zoekknop: zoekKnop(page), invoer: page.getByRole("searchbox", { name: "Zoek in het nieuws" }), menu: page.getByLabel("Leesinstellingen", { exact: true }), bronnen: page.getByRole("button", { name: /^Bronnen/ }), venster: page.getByRole("dialog", { name: "Bronnen" }) };
};

test("modaal bronnenvenster krijgt voorrang op de zoeksneltoets", async ({ page, isMobile }) => {
  test.skip(isMobile, "De sneltoets is voor desktop.");
  const { invoer, menu, bronnen, venster, zoekknop } = await bronnenSetup(page);
  await menu.click();
  await bronnen.click();
  await expect(venster).toBeVisible();
  await page.keyboard.press("/");
  await expect(invoer).toHaveCount(0);
  await expect(venster.getByRole("button", { name: "Sluit bronnen" }).last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(venster).toHaveCount(0);
  await page.keyboard.press("/");
  await expect(invoer).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(invoer).toHaveCount(0);
  await expect(zoekknop).toBeFocused();
});

// Bekende app-bug (zie rapport): bij open zoekbalk op desktop (1280x720) ligt de uitgeklapte zoekknop ("Zoek") over de knop
// Leesinstellingen. Daarom opent deze test het menu met het toetsenbord; de muisklik zou tegen die overlap aanlopen.
test("Escape sluit eerst het bronnenvenster en daarna de zoekbalk, met focusherstel", async ({ page, isMobile }) => {
  test.skip(isMobile, "De sneltoets is voor desktop.");
  const { invoer, menu, bronnen, venster, zoekknop } = await bronnenSetup(page);
  await page.keyboard.press("/");
  await expect(invoer).toBeFocused();
  await menu.focus();
  await page.keyboard.press("Enter");
  await bronnen.click();
  await expect(venster).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(venster).toHaveCount(0);
  await expect(invoer).toBeVisible();
  await expect(bronnen).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(invoer).toHaveCount(0);
  await expect(zoekknop).toBeFocused();
});

test("zoekknop opent met toetsenbord (Enter en Space) en het zoekveld krijgt focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.goto("#/");
  await expect(page.locator(ARTIKEL).first()).toBeVisible();
  const knop = zoekKnop(page);
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  for (const toets of ["Enter", "Space"]) {
    await knop.focus();
    await expect(knop).toBeFocused();
    await page.keyboard.press(toets);
    await expect(invoer).toBeFocused();
    await invoer.press("Escape");
    await expect(invoer).toBeHidden();
  }
});

test("spatie bladert nog door de feed als de focus niet op een bedienbaar element staat", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await openKaartFeed(page); // Space/Shift+Space bladeren alleen door de optionele kaartfeed
  await page.evaluate(() => { document.activeElement?.blur?.(); });
  const top = () => page.evaluate(() => document.querySelector(".nf").scrollTop);
  expect(await top()).toBe(0);
  await page.keyboard.press("Space");
  await expect.poll(top).toBeGreaterThan(0);
  const na = await top();
  await page.keyboard.press("Shift+Space");
  await expect.poll(top).toBeLessThan(na);
});

for (const [naam, breedte, hoogte] of [["mobiel", 390, 844], ["desktop", 1280, 800]]) {
  test(`zoeken behoudt toetsenbordfocus na Enter (${naam})`, async ({ page, isMobile }) => {
    await page.setViewportSize({ width: breedte, height: hoogte });
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
    await page.goto("#/");
    const knop = zoekKnop(page);
    await knop.click();
    const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
    await invoer.fill("onvindbarezoekterm506");
    await expect(page.getByText("Niets gevonden voor “onvindbarezoekterm506”")).toBeVisible();
    const url = page.url();
    await invoer.press("Enter");
    if (isMobile) {
      await expect(invoer).not.toBeFocused();
      await invoer.focus();
    } else await expect(invoer).toBeFocused();
    expect(page.url()).toBe(url);
    await page.keyboard.type("x");
    await expect(invoer).toHaveValue("onvindbarezoekterm506x");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Sluiten", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await invoer.press("Escape");
    await expect(knop).toBeFocused();
    await expect(invoer).toBeHidden();
  });
}

test("zoekopdracht blijft bij terug en herladen behouden", async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.goto("/?nietmeten=1#/alles");
  const eerste = page.locator(KOP).first();
  await expect(eerste).toBeVisible();
  const woord = (await eerste.textContent()).trim().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).find((w) => w.length >= 5);
  expect(woord, "De eerste titel moet een zoekbaar woord van minstens vijf tekens bevatten.").toBeTruthy();
  await zoekKnop(page).click();
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await invoer.fill(woord);
  await expect(eerste).toBeVisible();
  const titel = await eerste.textContent();
  await eerste.click();
  await expect(page).toHaveURL(/\/bericht\/\d{4}-\d{2}-\d{2}\//);
  await page.goBack();
  await expect(invoer).toHaveValue(woord);
  await expect(page.locator(KOP).first()).toHaveText(titel);
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(woord);
  expect(new URL(page.url()).searchParams.get("nietmeten")).toBeNull(); // analytics bewaart de keuze en haalt de parameter uit de URL (#1254)
  await page.reload();
  await expect(invoer).toHaveValue(woord);
  await expect(page.locator(KOP).first()).toHaveText(titel);
  await invoer.press("Escape");
  await expect.poll(() => new URL(page.url()).searchParams.has("q")).toBe(false);
});

test("terug naar zoekveld behoudt de zoekterm en de zoekknop sluit", async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("#/");
  const knop = zoekKnop(page);
  const terug = page.getByRole("button", { name: "Terug naar zoekveld" });
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await expect(terug).toHaveCount(0);
  await knop.click();
  await invoer.fill("a");
  await page.locator(".zoek-filters-knop").click(); // filters staan achter de knop Filters
  await page.getByLabel("Vind één van de zoektermen (OF)").check();
  await expect(terug).toHaveCount(0); // veld is nog zichtbaar
  await invoer.blur();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  // Met open filters scrolt het formulier mee (dan is de knop nodig).
  await expect(terug).toBeVisible();
  await terug.click();
  await expect(invoer).toBeFocused();
  await expect(invoer).toHaveValue("a");
  await expect(page.getByLabel("Vind één van de zoektermen (OF)")).toBeChecked();
  // #1629: op mobiel dekt het zoekscherm de onderste navigatie af; sluiten gaat met "Sluiten".
  await page.getByRole("button", { name: "Sluiten", exact: true }).click();
  await expect(invoer).toBeHidden();
  await knop.click();
  await expect(invoer).toHaveValue("");
});

// ---- Overgenomen uit zoekfocus-761, zoekfocus-769 en zoekmeldingen-711 ----
for (const verdwenen of [false, true]) test(`zoekresultaat behoudt focus bij terugkeer (andere rubriek: ${verdwenen})`, async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.goto("#/");
  const eerste = page.locator(ARTIKEL).first();
  await expect(eerste).toBeVisible();
  const titel = (await page.locator(KOP).first().textContent()).trim();
  const href = await eerste.getAttribute("href");
  const knop = zoekKnop(page);
  await knop.focus();
  await page.keyboard.press("Enter");
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await expect(invoer).toBeFocused();
  await invoer.fill(titel);
  const resultaat = page.locator(ARTIKEL).filter({ hasText: titel }).first();
  await resultaat.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Terug naar het nieuws" })).toBeVisible();
  if (verdwenen) {
    await page.evaluate(() => { location.hash = "#/tech"; });
    await expect(page.getByRole("tab", { name: "Tech & AI", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(invoer).toHaveCount(0);
    await page.goBack();
  }
  await page.getByRole("button", { name: "Terug naar het nieuws" }).press("Enter");
  await expect(invoer).toHaveValue(titel);
  await expect(page.locator(`${ARTIKEL}[href="${href}"]`)).toBeFocused();
  await invoer.focus();
  await invoer.press("Escape");
  await expect(knop).toBeFocused();
});

test("artikel sluiten zonder zoekterm zet focus op de hoofdinhoud", async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.goto("#/");
  const eerste = page.locator(ARTIKEL).first();
  await expect(eerste).toBeVisible();
  const href = await eerste.getAttribute("href");
  await eerste.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Terug naar het nieuws" })).toBeVisible();
  await page.evaluate(() => { location.hash = "#/tech"; });
  await expect(page.locator(`a[href="${href}"]`)).toHaveCount(0);
  await expect(page.locator("main#top")).toBeFocused();
  await expect(zoekKnop(page)).not.toBeFocused();
});

test("wissen van een zoekopdracht herstelt de focus en de resultaten", async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  await page.goto("#/");
  const resultaat = page.locator(ARTIKEL).first();
  await expect(resultaat).toBeVisible();
  const knop = zoekKnop(page);
  await knop.focus();
  await page.keyboard.press("Enter");
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await expect(invoer).toBeFocused();
  await page.keyboard.type("onvindbarezoekterm769");
  const wis = page.getByRole("button", { name: "Wis zoekopdracht" });
  await expect(wis).toBeVisible();
  for (let i = 0; i < 100 && !(await wis.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(wis).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(invoer).toBeFocused();
  await expect(invoer).toHaveValue("");
  if ((page.viewportSize()?.width ?? 1280) > 1020) await expect(knop).toHaveAttribute("aria-expanded", "true"); // de onderste navigatie heeft geen aria-expanded
  await expect(resultaat).toBeHidden(); // #1629: leeg zoekscherm
  await page.keyboard.type("onvindbarezoekterm769");
  await expect(wis).toBeVisible();
  await invoer.press("Escape");
  await expect(knop).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Sluiten" }).click();
  await expect(knop).toBeFocused();
  await expect(resultaat).toBeVisible();
});

test("zoekmeldingen volgen alleen de laatste zoekterm", async ({ page }) => {
  await page.addInitScript(() => {
    const start = window.setTimeout.bind(window);
    const stop = window.clearTimeout.bind(window);
    window.zoekTimers = { gestart: [], gestopt: [] };
    window.setTimeout = (callback, delay, ...args) => {
      const id = start(callback, delay, ...args);
      if (delay === 400) window.zoekTimers.gestart.push(id);
      return id;
    };
    window.clearTimeout = (id) => {
      if (window.zoekTimers.gestart.includes(id)) window.zoekTimers.gestopt.push(id);
      stop(id);
    };
  });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort());
  // De bestaande nieuwsfixture blijft actueel voor de datumfilters.
  await page.route("**/data.json", async (route) => {
    const data = await (await route.fetch()).json();
    data.gegenereerd = new Date().toISOString();
    await route.fulfill({ json: data });
  });
  await page.goto("#/");
  await expect(page.locator(ARTIKEL).first()).toBeVisible();
  const titel = await page.locator(KOP).first().innerText();
  const knop = zoekKnop(page);
  await knop.focus();
  await page.keyboard.press("Enter");
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  const status = page.locator(".zoek-status");
  await expect(invoer).toBeFocused();
  await invoer.fill("de");
  await expect(status).toHaveText(/^([2-9]|\d{2,}) resultaten/);
  await invoer.fill(titel);
  await expect(status).toHaveText(/^1 resultaat\b/);
  await invoer.fill("onvindbaar711");
  await expect(page.getByText("Niets gevonden voor “onvindbaar711”")).toBeVisible();
  await expect(status).toHaveText("");
  await expect(status).toHaveText(/^0 resultaten/);
  await invoer.fill(titel);
  await expect(status).toHaveText(/^1 resultaat\b/);
  await invoer.fill("onvindbaar711");
  const wisTimer = await page.evaluate(() => window.zoekTimers.gestart.at(-1));
  await page.getByRole("button", { name: "Wis zoekopdracht" }).click();
  // De melding-timer (400 ms) is geannuleerd; dat is het waarneembare mechanisme, geen vaste pauze.
  await expect.poll(() => page.evaluate((id) => window.zoekTimers.gestopt.includes(id), wisTimer)).toBe(true);
  await frames(page, 3);
  await expect(status).toHaveText("");
  await invoer.fill("onvindbaar711");
  const sluitTimer = await page.evaluate(() => window.zoekTimers.gestart.at(-1));
  await invoer.press("Escape");
  await expect.poll(() => page.evaluate((id) => window.zoekTimers.gestopt.includes(id), sluitTimer)).toBe(true);
  await frames(page, 3);
  await expect(status).toHaveText("");
  await expect(knop).toBeFocused();
});
