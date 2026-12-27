import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test.use({ timezoneId: "UTC" });

const bron = JSON.parse(readFileSync("public/data.json", "utf8"));

test("zoeken begrenst publicatietijd, combineert bron en herstelt met toetsenbord", async ({ page }) => {
  const nu = Date.parse("2026-10-28T12:00:00Z");
  await page.clock.install({ time: nu });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (route) => route.abort());
  const data = structuredClone(bron);
  data.gegenereerd = new Date(nu).toISOString();
  data.items = [0, 1, 2].map((i) => ({ ...data.items[i], cat: "nl", kop: `Testwoord bericht ${i}`, ai: "Testwoord.", samenvatting: "Testwoord.", punten: [], tijd: `0${9 + i}:00`, t: Date.parse(`2026-10-28T${String(9 + i).padStart(2, "0")}:00:00Z`), bronnen: [{ site: i === 2 ? "NOS" : "AD", href: `https://example.com/${i}` }], beelden: [] }));
  await page.route("**/data.json", (route) => route.fulfill({ json: data }));
  await page.goto("/#/alles");
  await page.getByRole("button", { name: "Zoeken", exact: true }).click();
  await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).fill("Testwoord");
  await page.locator(".zoek-filters-knop").click(); // filters staan achter de knop Filters
  const groep = page.getByRole("group", { name: "Publicatietijd begrenzen" });
  const vanaf = groep.getByLabel("Vanaf");
  const tot = groep.getByLabel("Tot en met");
  const wis = groep.getByRole("button", { name: "Wis tijdvenster" });
  const status = groep.getByRole("status");
  await expect(page.locator(".zoek-status")).toContainText("3 resultaten");
  await vanaf.fill("2026-10-28T10:00");
  await tot.fill("2026-10-28T11:00");
  await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
  await page.getByRole("combobox", { name: "Bron" }).selectOption({ label: "AD (2)" });
  await expect(page.locator(".zoek-status")).toContainText("1 resultaat");
  // Zonder werkende wisknop blijven beide grenzen staan en blijft het aantal 1.
  await wis.focus();
  await page.keyboard.press("Enter");
  await expect(vanaf).toHaveValue("");
  await expect(tot).toHaveValue("");
  await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
  await vanaf.fill("2026-10-28T10:00");
  await tot.fill("2026-10-28T09:00");
  await expect(status).toHaveText("De begintijd moet vóór of gelijk aan de eindtijd zijn.");
  await expect(vanaf).toHaveAttribute("aria-invalid", "true");
  await expect(tot).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
  await vanaf.focus();
  for (let i = 0; i < 10 && !(await tot.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(tot).toBeFocused();
  for (let i = 0; i < 10 && !(await wis.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(wis).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(vanaf).toHaveValue("");
  await expect(tot).toHaveValue("");
  await expect(status).toBeEmpty();
  await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
});

test("de tijdvelden zijn met het toetsenbord bereikbaar, in te vullen en te wissen", async ({ page }) => {
  const nu = Date.parse("2026-10-28T12:00:00Z");
  await page.clock.install({ time: nu });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (route) => route.abort());
  const data = structuredClone(bron);
  data.gegenereerd = new Date(nu).toISOString();
  data.items = [9, 10, 11].map((uur, i) => ({ ...data.items[i], cat: "nl", kop: `Testwoord bericht ${i}`, ai: "Testwoord.", samenvatting: "Testwoord.", punten: [], tijd: `${uur}:00`, t: Date.parse(`2026-10-28T${uur}:00:00Z`), bronnen: [{ site: "AD", href: `https://example.com/${i}` }], beelden: [] }));
  await page.route("**/data.json", (route) => route.fulfill({ json: data }));
  await page.goto("/#/alles");
  await page.getByRole("button", { name: "Zoeken", exact: true }).click();
  await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).fill("Testwoord");
  await page.locator(".zoek-filters-knop").click(); // filters staan achter de knop Filters
  const groep = page.getByRole("group", { name: "Publicatietijd begrenzen" });
  const vanaf = groep.getByLabel("Vanaf"), tot = groep.getByLabel("Tot en met"), wis = groep.getByRole("button", { name: "Wis tijdvenster" });
  await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).focus();
  for (let i = 0; i < 20 && !(await vanaf.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(vanaf).toBeFocused();
  await page.keyboard.type("10282026");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("1000AM");
  await expect(vanaf).toHaveValue("2026-10-28T10:00");
  await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
  for (let i = 0; i < 10 && !(await tot.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(tot).toBeFocused();
  await page.keyboard.type("10282026");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("1000AM");
  await expect(tot).toHaveValue("2026-10-28T10:00");
  await expect(page.locator(".zoek-status")).toContainText("1 resultaat");
  for (let i = 0; i < 10 && !(await wis.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(wis).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(vanaf).toHaveValue("");
  await expect(tot).toHaveValue("");
  await expect(page.locator(".zoek-status")).toContainText("3 resultaten");
  await vanaf.focus();
  await page.keyboard.press("Escape");
  await expect(groep).toBeHidden();
  await expect(page.getByRole("button", { name: "Zoeken", exact: true })).toBeFocused();
});
