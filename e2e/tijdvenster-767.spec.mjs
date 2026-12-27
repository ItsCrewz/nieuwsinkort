import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { ARTIKEL, openKaartFeed } from "./hulp.mjs";

const bron = JSON.parse(readFileSync("public/data.json", "utf8"));
const nu = Date.parse("2026-10-28T12:00:00Z");
// Bericht 0 valt 10 s na het laden uit het venster "laatste uur"; de andere zeven blijven er ruim in.
async function voorbereiden(page) {
  await page.clock.install({ time: nu });
  await page.addInitScript(() => localStorage.setItem("nieuwsinkort-filters", JSON.stringify({ tijd: "1u", sort: "oud" })));
  const data = structuredClone(bron);
  data.gegenereerd = new Date(nu).toISOString();
  data.items = data.items.slice(0, 8).map((item, i) => ({ ...item, t: nu - 3600e3 + (i === 0 ? 10000 : 600000 + i * 1000) }));
  await page.route("**/data.json", (route) => route.fulfill({ json: data }));
  return data.items;
}

// Wat werkt: de tijdpil (aantal in het venster) volgt de klok van een open pagina (useKlok, #767).
test("een open pagina werkt het tijdvenster bij: aantal in de filterbalk", async ({ page }) => {
  await voorbereiden(page);
  await page.goto("#/");
  await expect(page.locator(".fpill-n")).toHaveText("8");
  await page.clock.fastForward(11000);
  await expect(page.locator(".fpill-n")).toHaveText("7");
});

// Bekende app-bug (bewijs: git log -S"const zoekFilter = useMemo" → 1ba01689, 19-11-2026, na de #767-fix van 11-11):
// `zoekFilter` in src/App.tsx is gememoïseerd zonder `klok` (useKlok) als afhankelijkheid, terwijl de filterbalk
// (`uitkomst`, niet gememoïseerd) wel bijwerkt. De verlopen kaart blijft daardoor op een open pagina staan, zowel op de
// redactionele voorpagina als in de kaartfeed. De asserties blijven ongewijzigd; verdwijnt de bug, dan meldt Playwright
// "unexpected pass" en kan test.fail weg.
const BUG = "App.tsx: zoekFilter-useMemo mist `klok`, verlopen berichten blijven staan op een open pagina (regressie na #767)";

test("voorpagina: een verlopen bericht verdwijnt op een open pagina", async ({ page }) => {
  test.fail(true, BUG);
  const items = await voorbereiden(page);
  await page.goto("#/");
  const verlopen = page.locator(ARTIKEL).filter({ hasText: items[0].kop.slice(0, 30) });
  await expect(verlopen.first()).toBeVisible();
  await page.clock.fastForward(11000);
  await expect(page.locator(".fpill-n")).toHaveText("7"); // de klok heeft dus gelopen
  await expect(verlopen).toHaveCount(0);
});

test("kaartfeed: een open pagina werkt het tijdvenster bij en behoudt de leespositie", async ({ page }) => {
  test.fail(true, BUG);
  await voorbereiden(page);
  await openKaartFeed(page);
  const kaarten = page.locator(".nf .nc");
  await expect(kaarten).toHaveCount(8);
  const id = await kaarten.nth(3).getAttribute("data-id");
  await kaarten.nth(3).scrollIntoViewIfNeeded();
  const positie = () => page.locator(".nf").evaluate((feed, doel) => {
    const element = [...feed.querySelectorAll(".nc")].find((el) => el.dataset.id === doel);
    return element.getBoundingClientRect().top - feed.getBoundingClientRect().top;
  }, id);
  const voor = await positie();
  await page.clock.fastForward(11000);
  await expect(kaarten).toHaveCount(7);
  expect(Math.abs((await positie()) - voor)).toBeLessThan(5);
});
