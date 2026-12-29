import { test, expect } from "@playwright/test";

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium", "alleen het chromium-project"); });
test.use({ launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });

for (const [naam, width, height] of [["desktop", 1440, 900], ["tablet", 1000, 800], ["mobiel", 390, 844], ["smal", 320, 700]]) {
  test(`footer ${naam}: uitgelijnd met de header op voorpagina, artikel en kaartfeed`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const port = process.env.PW_PORT || "4173";
    await page.route(new RegExp("^https?://(?!127\\.0\\.0\\.1:" + port + ")"), (r) => r.abort());
    const controleer = async (waar) => {
      const f = page.locator("footer.foot");
      await expect(f).toHaveCount(1);
      await expect(f.locator(".wx")).toHaveCount(0);
      await expect(f).not.toContainText(/Buienradar|Open-Meteo|KNMI/);
      await expect(f.locator(".brand")).toHaveText("Nieuws in Kort.");
      await expect(f.locator(".mark")).toHaveCount(0);
      await expect(f).not.toContainText("Nieuws in het kort");
      await expect(f).toContainText("Het nieuws van vandaag, samengevat met AI. AI kan fouten maken. Check bij twijfel de bron.");
      await expect(f.locator(".foot-bottom")).toContainText("Elk kwartier bijgewerkt tussen 06:00 en 23:00");
      await expect(f.locator("nav a")).toHaveText(["Over deze site", "Contact"]);
      await expect(f.locator("nav a").first()).toHaveAttribute("href", "/over");
      await expect(f.locator("nav a").last()).toHaveAttribute("href", "/contact");
      await expect.poll(async () => page.evaluate(() => {
        const inner = (el) => { const r = el.getBoundingClientRect(), c = getComputedStyle(el); return [r.left + parseFloat(c.paddingLeft), r.right - parseFloat(c.paddingRight)]; };
        const kop = document.querySelector(".topbar .bar");
        const f = document.querySelector("footer.foot");
        const onder = f && f.querySelector(".foot-bottom");
        if (!kop || !f || !onder) return Infinity; // pagina wisselt nog
        const h = inner(kop);
        const delen = [inner(f), inner(onder)];
        return Math.max(...delen.flatMap((d) => d.map((v, i) => Math.abs(v - h[i]))));
      }), { message: waar + ": zelfde breedte als header" }).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      if (width <= 700) {
        const hoogtes = await f.locator("a").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
        for (const h of hoogtes) expect(h).toBeGreaterThanOrEqual(44);
        const onder = await f.locator(".foot-top").evaluate((el) => {
          const [a, b] = el.children;
          return b.getBoundingClientRect().top >= a.getBoundingClientRect().bottom - 1;
        });
        expect(onder).toBe(true);
      }
    };
    await page.goto("/#/");
    await controleer("voorpagina");
    await page.locator(".redactie .verhaal-link").first().click();
    await expect(page).toHaveURL(/bericht/);
    await controleer("artikel");
    await page.goto("/#/");
    await page.getByRole("button", { name: /Eén voor één lezen/ }).click();
    await expect(page.locator(".nc-end footer.foot")).toHaveCount(1);
    await controleer("kaartfeed");
  });
}
