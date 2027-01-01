import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

const oud = JSON.parse(readFileSync(new URL("../fixtures/1669-bewaard-cbs.json", import.meta.url), "utf8"));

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
  await expect(artikel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/bewaard$/);
});
