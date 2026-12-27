// Gedeelde e2e-hulpjes: actuele artikellinks, kaartfeed openen en wachten op waarneembare toestanden (geen vaste pauzes).
import { expect } from "@playwright/test";

// Redactionele voorpagina (#2612): elk verhaal is een article.verhaal met één link naar het artikel.
export const ARTIKEL = "article.verhaal a.verhaal-link";
export const eersteArtikel = (page) => page.locator(ARTIKEL).first();

// De optionele kaartfeed (.nf .nc, .nc-title a) opent via "Lees kaart voor kaart" op de voorpagina of een rubriek.
export async function openKaartFeed(page, hash = "#/") {
  await page.goto(hash);
  await page.getByRole("button", { name: /Lees kaart voor kaart/ }).click();
  await expect(page.locator(".nf .nc-title a").first()).toBeVisible();
}

// Wacht tot de scrollpositie drie frames stilstaat (vervangt een vaste pauze na scrollen).
export const scrollRust = (page) => page.evaluate(() => new Promise((klaar) => {
  let laatste = -1, stil = 0;
  const kijk = () => { const y = scrollY; stil = y === laatste ? stil + 1 : 0; laatste = y; if (stil >= 3) klaar(); else requestAnimationFrame(kijk); };
  kijk();
}));

// Wacht tot alle eindige animaties/transities klaar zijn (oneindige, zoals spinners, tellen niet mee).
export const animatiesKlaar = (page) => page.evaluate(() => Promise.all(document.getAnimations()
  .filter((a) => a.effect && a.effect.getComputedTiming().endTime !== Infinity)
  .map((a) => a.finished.catch(() => {}))));

// Twee frames laten renderen (layout/paint verwerkt) zonder tijdsgok.
export const frames = (page, n = 2) => page.evaluate((k) => new Promise((klaar) => { const stap = (i) => (i <= 0 ? klaar() : requestAnimationFrame(() => stap(i - 1))); stap(k); }), n);

// Wacht tot een door de app zelf gedefinieerd venster (bijv. de 700 ms-spookklikbeveiliging na het aanzetten van geluid) in
// paginatijd is verstreken. Geen gok: de duur komt uit de app; gemeten met frames zodat een trage machine niet te vroeg doorgaat.
export const naVenster = (page, ms) => page.evaluate((m) => new Promise((klaar) => { const t0 = performance.now(); const kijk = () => (performance.now() - t0 >= m ? klaar() : requestAnimationFrame(kijk)); kijk(); }), ms);

// Wacht tot een element zijn positie 5 frames lang niet meer wijzigt (snap-/scrolloverganden zijn klaar).
export const positieStil = (page, selector) => page.evaluate((sel) => new Promise((klaar) => {
  let vorige = null, stil = 0;
  const kijk = () => { const el = document.querySelector(sel); const y = el ? Math.round(el.getBoundingClientRect().top * 10) : null; stil = y === vorige ? stil + 1 : 0; vorige = y; if (stil >= 5) klaar(); else requestAnimationFrame(kijk); };
  kijk();
}), selector);

// Wacht tot de pagina uitgelegd is: afbeeldingen in beeld klaar (lazy afbeeldingen buiten beeld laden bewust niet) en de documenthoogte vijf frames onveranderd
// (late beeldformaten verschuiven anders de plek die een scrollherstel-test als referentie meet).
export const layoutStil = (page) => page.evaluate(() => new Promise((klaar) => {
  let vorige = -1, stil = 0;
  const kijk = () => {
    const laden = [...document.images].some((i) => { const r = i.getBoundingClientRect(); return !i.complete && r.bottom > 0 && r.top < innerHeight; });
    const h = document.documentElement.scrollHeight;
    stil = !laden && h === vorige ? stil + 1 : 0; vorige = h;
    if (stil >= 5) klaar(); else requestAnimationFrame(kijk);
  };
  kijk();
}));
