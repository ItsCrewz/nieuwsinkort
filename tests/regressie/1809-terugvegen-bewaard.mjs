import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

const oud = JSON.parse(readFileSync(new URL("../fixtures/1669-bewaard-cbs.json", import.meta.url), "utf8"));

// Zonder kaart om naar terug te gaan: geen los blad, maar horizontaal wegschuiven.
async function veegEnControleerWegschuiven(artikel) {
  const { tijdens, na } = await artikel.evaluate(async (el) => {
    const doel = el.querySelector(".d-lead");
    const links = el.getBoundingClientRect().left;
    const stuur = (type, x) => {
      const punt = new Touch({ identifier: 1, target: doel, clientX: x, clientY: 200 });
      doel.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : [punt], changedTouches: [punt] }));
    };
    const toestand = () => ({ blad: el.classList.contains("blad"), x: el.style.transform });
    stuur("touchstart", 60);
    stuur("touchmove", 260);
    await new Promise(requestAnimationFrame);
    const tijdens = toestand();
    stuur("touchend", 260);
    return { tijdens, na: { ...toestand(), overgang: el.style.transition, afstandTotRand: innerWidth - links } };
  });
  expect(tijdens).toEqual({ blad: false, x: "translateX(200px)" });
  expect(na).toMatchObject({ blad: false, overgang: /transform/ });
  const afstand = Number(na.x.match(/^translateX\(([\d.]+)px\)$/)?.[1]);
  expect(afstand).toBeGreaterThanOrEqual(na.afstandTotRand - 0.5);
}

test("een oud bewaard artikel op zijn hashroute schuift weg bij loslaten (#1809)", async ({ page }) => {
  const tegenwoordigeDag = "2026-12-30";
  const gegenereerd = `${tegenwoordigeDag}T12:00:00Z`;
  await page.clock.setFixedTime(new Date(gegenereerd));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript((bewaard) => localStorage.setItem("nieuwsinkort-bewaard-v3", JSON.stringify([bewaard])), oud);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: tegenwoordigeDag, gegenereerd, items: [], filmpjes: [] } }));
  await page.goto(`/#/bericht/${oud.item.id}`);
  const artikel = page.locator("article.detail");
  await expect(artikel.getByRole("heading", { name: oud.item.kop, exact: true })).toBeVisible();
  await expect(page).toHaveURL(`/#/bericht/${oud.item.id}`);
  expect(await page.evaluate(() => typeof document.startViewTransition)).toBe("function");

  await veegEnControleerWegschuiven(artikel);
  await expect(artikel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/bewaard$/);
});

test("een gedeelde link buiten het filter ‘1 uur’ schuift weg bij loslaten (#1809)", async ({ page }) => {
  const dag = "2026-12-30";
  const gegenereerd = `${dag}T12:00:00Z`;
  const item = { ...oud.item, tijd: "11:00", t: Date.parse(`${dag}T10:00:00Z`) };
  await page.clock.setFixedTime(new Date(gegenereerd));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => localStorage.setItem("nieuwsinkort-filters", JSON.stringify({ tijd: "1u" })));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: dag, gegenereerd, items: [item], filmpjes: [] } }));
  await page.goto(`/bericht/${dag}/${item.id}-cava`);
  const artikel = page.locator("article.detail");
  await expect(artikel.getByRole("heading", { name: item.kop, exact: true })).toBeVisible();
  await veegEnControleerWegschuiven(artikel);
  await expect(artikel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator(`[data-id="${item.id}"]`)).toHaveCount(0);
});

// Opent een zoekresultaat met periode ‘1 uur’ vanaf `route`; het bericht is dan 59 minuten oud.
async function openZoekresultaat(page, route) {
  const dag = "2026-12-30";
  const gegenereerd = `${dag}T12:00:00Z`;
  const item = { ...oud.item, tijd: "12:01", t: Date.parse(`${dag}T11:01:00Z`) };
  await page.clock.setFixedTime(new Date(gegenereerd));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: dag, gegenereerd, items: [item], filmpjes: [] } }));
  await page.goto(route);
  await page.locator("[data-zoek], .zoek-knop").filter({ visible: true }).first().click();
  await page.getByRole("searchbox").fill("cava");
  await page.locator("summary.zoek-filters-knop").click();
  await page.getByRole("combobox", { name: "Periode" }).selectOption("1u");
  await page.locator(`[data-id="${item.id}"] a.verhaal-link`).first().click();
  const artikel = page.locator("article.detail");
  await expect(artikel.locator(".d-lead")).toBeVisible();
  return { artikel, item, dag };
}

// Sleept 200px naar rechts zonder los te laten.
const sleep = (artikel) => artikel.evaluate(async (el) => {
  const doel = el.querySelector(".d-lead");
  const stuur = (type, x) => {
    const punt = new Touch({ identifier: 1, target: doel, clientX: x, clientY: 200 });
    doel.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : [punt], changedTouches: [punt] }));
  };
  stuur("touchstart", 60);
  stuur("touchmove", 260);
  await new Promise(requestAnimationFrame);
  window.laatLos = () => {
    stuur("touchend", 260);
    return { blad: el.classList.contains("blad"), x: el.style.transform, overgang: el.style.transition };
  };
  return el.classList.contains("blad");
});

test("een zoekresultaat vanuit Filmpjes schuift weg bij loslaten (#1809)", async ({ page }) => {
  const { artikel } = await openZoekresultaat(page, "/#/filmpjes");
  await veegEnControleerWegschuiven(artikel);
  await expect(artikel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/filmpjes$/);
});

test("een zoekresultaat dat tijdens het vegen uit ‘1 uur’ valt schuift weg bij loslaten (#1809)", async ({ page }) => {
  const { artikel, item, dag } = await openZoekresultaat(page, "/#/");
  expect(await sleep(artikel)).toBe(true);
  await page.clock.setFixedTime(new Date(`${dag}T12:02:00Z`));
  const na = await page.evaluate(() => window.laatLos());
  expect(na).toMatchObject({ blad: false, overgang: expect.stringContaining("transform") });
  expect(na.x).toMatch(/^translateX\([\d.]+px\)$/);
  await expect(artikel).toHaveCount(0);
  await expect(page.locator(`[data-id="${item.id}"]`)).toHaveCount(0);
});

test("een zoekresultaat binnen ‘1 uur’ houdt het blad bij loslaten (#1809)", async ({ page }) => {
  const { artikel, item } = await openZoekresultaat(page, "/#/");
  expect(await sleep(artikel)).toBe(true);
  expect(await page.evaluate(() => window.laatLos())).toMatchObject({ blad: true });
  await expect(artikel).toHaveCount(0);
  await expect(page.locator(`[data-id="${item.id}"]`).first()).toBeVisible();
});
