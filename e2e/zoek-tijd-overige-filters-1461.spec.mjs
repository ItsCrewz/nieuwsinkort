import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test.use({ timezoneId: "UTC" });
const bron = JSON.parse(readFileSync("public/data.json", "utf8"));
const gevallen = [
  ["rubriek", { cats: ["tech"] }],
  ["regio", { regio: ["haarlem"] }],
  ["met video", { video: true }],
  ["meerdere bronnen", { samen: true }],
  ["relatieve tijd", { tijd: "1u" }],
];
for (const [naam, filter] of gevallen) {
  test(`publicatietijd met ${naam}`, async ({ page }) => {
    const nu = Date.parse("2026-10-28T12:00:00Z");
    await page.clock.install({ time: nu });
    await page.addInitScript((f) => localStorage.setItem("nieuwsinkort-filters", JSON.stringify(f)), filter);
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (route) => route.abort());
    const data = structuredClone(bron);
    data.gegenereerd = new Date(nu).toISOString();
    data.items = [0, 1, 2].map((i) => ({ ...data.items[i], cat: i < 2 ? "tech" : "nl", kop: i < 2 ? `Testwoord Haarlem ${i}` : "Testwoord Nederland", ai: "Testwoord.", samenvatting: "Testwoord.", punten: [], tijd: ["11:30", "11:10", "10:00"][i], t: Date.parse(`2026-10-28T${["11:30", "11:10", "10:00"][i]}:00Z`), bronnen: i < 2 ? [{ site: "AD", href: `https://example.com/video/${i}` }, { site: "NOS", href: `https://example.org/${i}` }] : [{ site: "AD", href: "https://example.com/nieuws" }], beelden: [] }));
    await page.route("**/data.json", (route) => route.fulfill({ json: data }));
    await page.goto("/#/alles");
    await page.getByRole("button", { name: "Zoeken", exact: true }).click();
    await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).fill("Testwoord");
    await page.locator(".zoek-filters-knop").click(); // filters staan achter de knop Filters
    await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
    await page.getByLabel("Vanaf").fill("2026-10-28T11:20");
    await expect(page.locator(".zoek-status")).toContainText("1 resultaat");
    await page.getByLabel("Tot en met").fill("2026-10-28T11:00");
    await expect(page.getByRole("status").filter({ hasText: "De begintijd" })).toBeVisible();
    await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
    await page.getByRole("button", { name: "Wis tijdvenster" }).click();
    await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
  });
}

test("publicatietijd met sortering oudste eerst", async ({ page }) => {
  const nu = Date.parse("2026-10-28T12:00:00Z");
  await page.clock.install({ time: nu });
  await page.addInitScript(() => localStorage.setItem("nieuwsinkort-filters", JSON.stringify({ sort: "oud" })));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (route) => route.abort());
  const data = structuredClone(bron);
  data.gegenereerd = new Date(nu).toISOString();
  data.items = ["11:30", "11:10", "10:00"].map((tijd, i) => ({ ...data.items[i], cat: "nl", kop: `Testwoord ${i}`, ai: "Testwoord.", samenvatting: "Testwoord.", punten: [], tijd, t: Date.parse(`2026-10-28T${tijd}:00Z`), bronnen: [{ site: "AD", href: `https://example.com/${i}` }], beelden: [] }));
  await page.route("**/data.json", (route) => route.fulfill({ json: data }));
  await page.goto("/#/alles");
  await page.getByRole("button", { name: "Zoeken", exact: true }).click();
  await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).fill("Testwoord");
  await page.locator(".zoek-filters-knop").click(); // filters staan achter de knop Filters
  await page.getByLabel("Vanaf").fill("2026-10-28T11:00");
  await expect(page.locator(".zoek-status")).toContainText("2 resultaten");
  await expect(page.locator(".nf .nc").nth(0)).toHaveAttribute("aria-label", /Testwoord 1/);
  await expect(page.locator(".nf .nc").nth(1)).toHaveAttribute("aria-label", /Testwoord 0/);
});
