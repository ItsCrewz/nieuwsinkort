import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";

// Review ronde 1: op deze breedtes verdwenen rubrieken onder de kopknoppen.
// De echte dagdata bevat alle tien nieuwsrubrieken, inclusief Haarlem en Showbizz.
const fixture = JSON.parse(readFileSync(new URL("../fixtures/1469-meting/data.json", import.meta.url), "utf8"));

test.describe("v3: regressie #1561 rubriekpillen", () => {
  test.beforeEach(async ({ page }) => {
    const nu = Date.now();
    await page.route("**/data.json", (r) => r.fulfill({ json: {
      ...fixture, datum: new Date(nu).toISOString().slice(0, 10), gegenereerd: new Date(nu).toISOString(),
      dag_samenvatting: "Het nieuws van vandaag.",
      items: fixture.items.map((item, i) => ({ ...item, punten: item.punten ?? [], t: nu - i * 1000 })), filmpjes: [], dumpert: [],
    } }));
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  // Vier combinaties dekken de gemelde botsing (1200 en 1366 licht, 1280 en 1920 donker).
  for (const [breedte, thema] of [[1200, "light"], [1366, "light"], [1280, "dark"], [1920, "dark"]]) {
    {
      test(`${breedte}px ${thema}: alle pillen vrij, klik en toetsenbord bereikbaar`, async ({ page, isMobile }) => {
        test.skip(isMobile, "Desktopregressie; mobiele v3-tests staan in de hoofdsuite.");
        await page.setViewportSize({ width: breedte, height: 900 });
        await page.evaluate((t) => localStorage.setItem("nieuwsinkort-thema", t), thema);
        await page.reload();
        await expect(page.locator(".redactie .held")).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("data-theme", thema);

        // Ook zonder het containing block van backdrop-filter blijft de rij op zijn plek.
        if (thema === "dark") await page.addStyleTag({ content: ".topbar,.nf-tabs{backdrop-filter:none!important}" });
        const pillen = page.getByRole("tablist", { name: "Rubrieken" }).getByRole("tab");
        await expect(pillen).toHaveCount(13);
        const vrij = (pil) => pil.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const strook = el.closest('[role="tablist"]').getBoundingClientRect();
          const boven = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          const knoppen = [...document.querySelectorAll(".ctrls > button,.ctrls > details > summary,.zoek-knop")];
          return el.contains(boven) && r.x + r.width / 2 >= Math.max(0, strook.left) && r.x + r.width / 2 <= Math.min(innerWidth, strook.right)
            && knoppen.every((knop) => {
              const k = knop.getBoundingClientRect();
              return r.right <= k.left || r.left >= k.right || r.bottom <= k.top || r.top >= k.bottom;
            });
        });

        for (const pil of await pillen.all()) {
          await pil.focus();
          await expect(pil).toBeFocused();
          await expect.poll(() => vrij(pil)).toBe(true);
        }

        let briefings = 0;
        await page.exposeFunction("telBriefing1561", () => { briefings++; });
        await page.evaluate(() => window.addEventListener("nk-briefing", () => window.telBriefing1561()));
        for (const naam of ["Showbizz", "Haarlem"]) {
          const pil = page.getByRole("tab", { name: naam, exact: true });
          await pil.click();
          await expect(page).toHaveURL(new RegExp(`#/${naam.toLowerCase()}$`));
          await expect(pil).toHaveAttribute("aria-selected", "true");
          await expect.poll(() => vrij(pil)).toBe(true);
        }

        await page.getByRole("tab", { name: "Tech & AI", exact: true }).focus();
        for (const naam of ["Haarlem", "Showbizz"]) {
          await page.keyboard.press("ArrowRight");
          const pil = page.getByRole("tab", { name: naam, exact: true });
          await expect(pil).toBeFocused();
          await expect(pil).toHaveAttribute("aria-selected", "true");
          await expect(page).toHaveURL(new RegExp(`#/${naam.toLowerCase()}$`));
          await expect.poll(() => vrij(pil)).toBe(true);
        }
        expect(briefings).toBe(0);
      });
    }
  }
});
