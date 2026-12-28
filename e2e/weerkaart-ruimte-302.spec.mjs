import { test, expect } from "@playwright/test";

// #302/#2812: weer in de header; laden zonder verspringen, bediening met toetsenbord en verbergen van ontbrekend of oud weer.
// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium", "alleen het chromium-project"); });
test.use({ launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });

const TIJD = new Date("2026-12-28T09:50:00Z");
const WEER = {
  plaats: "Nederland", bijgewerkt: "10:45", verwachting: "Droog.", waarschuwing: "",
  nu: { temp: 10, omschrijving: "Bewolkt" },
  vandaag: { min: 6, max: 11, neerslagkans: 90, wind: "W 5 Bft" },
  dagen: [
    { dag: "di", min: 5, max: 9, omschrijving: "Regen" },
    { dag: "wo", min: -1, max: 4, omschrijving: "Zonnig" },
    { dag: "do", min: 3, max: 6, omschrijving: "Half bewolkt" },
  ],
  bronnen: [
    { site: "Buienradar", href: "https://www.buienradar.nl/weer/nederland" },
    { site: "Open-Meteo", href: "https://open-meteo.com/en/docs" },
    { site: "KNMI", href: "https://www.knmi.nl/nederland-nu/weer/verwachtingen" },
  ],
};
const VIEWPORTS = { mobiel: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };

async function open(page, { weer = WEER, oud = false, chunk = "ok", wacht = false } = {}) {
  const poort = Promise.withResolvers();
  if (!wacht) poort.resolve();
  await page.clock.install({ time: TIJD });
  await page.addInitScript(() => {
    window.__locatie = 0;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition = () => { window.__locatie++; };
      navigator.geolocation.watchPosition = () => { window.__locatie++; };
    }
  });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.abort("blockedbyclient"));
  await page.route("**/data.json*", async (route) => {
    const r = await route.fetch();
    const d = await r.json();
    d.gegenereerd = oud ? "2026-12-28T07:45:00Z" : "2026-12-28T09:45:00Z";
    d.weer = oud && weer ? { ...weer, bijgewerkt: "08:45" } : weer;
    await route.fulfill({ response: r, json: d });
  });
  await page.route(/\/(src\/app-weer\.tsx|assets\/app-weer[^/]*\.js)(\?.*)?$/, async (route) => {
    await poort.promise;
    if (chunk === "fout") await route.abort("failed"); else await route.continue();
  });
  await page.goto("/");
  await page.locator(".redactie .verhaal-link").first().waitFor();
  return poort;
}

const meet = (page) => page.evaluate(() => [".topbar", ".topbar .brand", ".leesinstellingen"].map((s) => {
  const r = document.querySelector(s).getBoundingClientRect();
  return [r.x, r.y, r.width, r.height].map((n) => Math.round(n));
}));

for (const [naam, viewport] of Object.entries(VIEWPORTS)) {
  test("headerweer " + naam + ": stabiel laden, paneel en toetsenbord", async ({ page }) => {
    await page.setViewportSize(viewport);
    const poort = await open(page, { wacht: true, weer: { ...WEER, waarschuwing: "Code oranje: zware windstoten." } });
    await expect(page.locator(".wx")).toHaveCount(0);
    await page.waitForTimeout(300);
    const voor = await meet(page);
    poort.resolve();

    const knop = page.locator("header .wx-knop");
    const paneel = page.locator("header .wx-paneel");
    await expect(knop).toBeVisible();
    await expect(page.locator(".wx")).toHaveCount(1);
    expect(await meet(page)).toEqual(voor);
    await expect(knop).toContainText("10°");
    await expect(knop.locator(".wx-plaats")).toHaveText("Nederland");
    await expect(knop).toHaveAttribute("aria-expanded", "false");
    await expect(paneel).toBeHidden();

    await knop.focus();
    await page.keyboard.press("Enter");
    await expect(knop).toHaveAttribute("aria-expanded", "true");
    await expect(paneel).toBeVisible();
    expect(await knop.getAttribute("aria-controls")).toBe(await paneel.getAttribute("id"));
    await expect(paneel).toContainText("Weer nu in Nederland");
    await expect(paneel).toContainText("Regenkans vandaag");
    await expect(paneel).toContainText("90%");
    await expect(paneel).not.toContainText(/luchtvochtigheid/i);
    await expect(paneel).toContainText("west 5 Bft");
    await expect(paneel.locator(".wx-verwachting li")).toHaveCount(4);
    await expect(paneel.locator(".wx-verwachting li svg")).toHaveCount(4);
    await expect(paneel.locator(".wx-bereik")).toHaveText(["11° / 6°", "9° / 5°", "4° / -1°", "6° / 3°"]);
    await expect(paneel.locator(".wx-src a")).toHaveText(["Buienradar", "Open-Meteo", "KNMI"]);
    await expect(paneel.locator(".alert")).toContainText("zware windstoten");
    const box = await paneel.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(await paneel.evaluate((e) => {
      const r = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.left + 10, r.top + 10));
    })).toBe(true);
    expect(await meet(page)).toEqual(voor);

    await page.keyboard.press("Tab");
    await expect(paneel.locator("a").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(paneel).toBeHidden();
    await expect(knop).toBeFocused();
    await expect(knop).toHaveAttribute("aria-expanded", "false");

    await page.keyboard.press("Space");
    await expect(paneel).toBeVisible();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(paneel).toBeHidden();

    await knop.click();
    await expect(paneel).toBeVisible();
    await page.mouse.click(5, viewport.height - 100);
    await expect(paneel).toBeHidden();

    await knop.click();
    await knop.click();
    await expect(paneel).toBeHidden();

    const footer = page.locator("footer.foot");
    await expect(footer.locator(".wx")).toHaveCount(0);
    await expect(footer).not.toContainText(/Buienradar|Open-Meteo|KNMI/);
    expect(await page.evaluate(() => window.__locatie)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    await knop.click();
    await page.clock.fastForward(2 * 60 * 60 * 1000);
    await expect(page.locator(".wx")).toHaveCount(0);
  });

  for (const staat of ["ontbrekend", "verouderd", "fout"]) {
    test("headerweer " + naam + ": " + staat + " toont niets", async ({ page }) => {
      await page.setViewportSize(viewport);
      await open(page, {
        weer: staat === "ontbrekend" ? null : WEER,
        oud: staat === "verouderd",
        chunk: staat === "fout" ? "fout" : "ok",
      });
      await page.waitForLoadState("networkidle");
      await expect(page.locator(".wx, .wx-knop, .wx-paneel")).toHaveCount(0);
      await expect(page.locator("footer.foot")).toBeAttached();
    });
  }
}

test("headerweer: plaatsnaam verdwijnt alleen op een te volle mobiele header", async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 844 });
  await open(page);
  const plaats = page.locator("header .wx-plaats");
  await expect(plaats).toBeVisible();
  // Met de bewaarknop in de header is er op 390 px geen ruimte meer voor de plaatsnaam.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(plaats).toBeHidden();
  await expect(page.locator("header .wx-knop")).toBeVisible();
  await expect(page.locator("header .wx-knop")).toHaveAttribute("aria-label", /Nederland/);
  await expect(page.locator("header .kop-bewaard")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 700 });
  await expect(plaats).toBeHidden();
  await expect(page.locator("header .wx-knop")).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(plaats).toBeVisible();
});
