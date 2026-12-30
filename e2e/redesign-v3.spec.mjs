import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import "../tests/regressie/1561-rubriekpillen.mjs";
// Thema en Bionic reader staan direct in de kopbalk (#2812).

const basis = { beeld: "https://images.cdn.nos.nl/image/2512/1200x800.jpg", cat: "nl", ai: "Treinen rijden weer, maar reizigers moeten rekening houden met vertraging.", samenvatting: "Het herstel duurt nog enkele dagen. Bekijk voor vertrek de reisplanner.", punten: ["Het treinverkeer wordt stap voor stap hervat.", "Reizigers kunnen de actuele vertrektijden in de reisplanner bekijken."], tijd: "12:30", bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/1" }, { site: "RTL Nieuws", href: "https://rtl.nl/nieuws/1" }] };
test.beforeEach(async ({ page }) => {
  await page.route(new RegExp("^https?:\\/\\/(?!127\\.0\\.0\\.1:" + (process.env.PW_PORT || "4173") + ")"), (r) => r.abort());
  await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#EAB308"/><path d="M0 400h1200v400H0Z" fill="#1E293B"/></svg>' }));
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: "2026-12-25", gegenereerd: new Date().toISOString(), dag_samenvatting: basis.ai, items: Array.from({ length: 12 }, (_, i) => ({ ...basis, id: i.toString(16).padStart(8, "0"), cat: i % 2 ? "tech" : "nl", kop: i % 2 ? `Nieuwe technologie voor reizigers ${i}` : `Treinen rijden weer na de storing ${i}`, t: Date.now() - i * 60000 })), filmpjes: [], dumpert: [] } }));
  await page.goto("#/");
  await expect(page.locator(".redactie .held")).toBeVisible();
});

test("v3: thema, rubrieken, bewaren, dagwissel, zoeken en artikelbronnen", async ({ page, isMobile }) => {
  const fouten = [];
  page.on("pageerror", (e) => fouten.push(e.message));
  await page.getByRole("button", { name: "Donkere modus", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Donkere modus", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const bewaren = page.locator(".held .bewaar");
  const titel = await page.locator(".held h2").innerText();
  await bewaren.click();
  await expect(bewaren).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => {
    const sleutel = "nieuwsinkort-bewaard-v3";
    const lijst = JSON.parse(localStorage.getItem(sleutel));
    lijst[0].dag = "2026-12-24";
    localStorage.setItem(sleutel, JSON.stringify(lijst));
  });
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: "2026-12-25", gegenereerd: new Date().toISOString(), dag_samenvatting: basis.ai, items: Array.from({ length: 12 }, (_, i) => ({ ...basis, id: (100 + i).toString(16).padStart(8, "0"), cat: i % 2 ? "tech" : "nl", kop: `Nieuwe technologie voor reizigers ${i}`, t: Date.now() - i * 60000 })), filmpjes: [], dumpert: [] } }));
  await page.reload();
  await page.locator("header").getByRole("link", { name: /^Bewaard:/ }).click();
  await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
  await page.locator(".verhaal-link").first().click();
  await expect(page.locator(".d-title")).toHaveText(titel);
  await expect(page.locator(".detail .bewaar svg")).toBeInViewport();
  expect((await page.locator(".detail .bewaar").boundingBox()).height).toBeLessThanOrEqual(56);
  await expect(page.locator(".bronnen-balk")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Bronnen", exact: true })).toBeVisible();
  const artikelAudit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(artikelAudit.violations.filter((v) => ["serious", "critical"].includes(v.impact))).toEqual([]);
  await page.getByRole("button", { name: "Terug naar het nieuws" }).click();
  await page.getByRole("tab", { name: "Voor jou" }).click();
  await expect(page.locator(".redactie .held")).toBeVisible();
  // Pijltjestoets in de rubriekbalk (overgenomen uit de verwijderde contrastvariant; contrast zelf staat in fase678-audit).
  await page.getByRole("tab", { name: "Home" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Nederland", exact: true })).toBeFocused();
  await expect(page).toHaveURL(/#\/nederland$/);
  await page.getByRole("tab", { name: "Tech & AI", exact: true }).click();
  await expect(page).toHaveURL(/#\/tech$/);
  await expect(page.locator(".held h2")).toContainText("technologie");
  // Fase 4 (#2612, brief §7): op mobiel staat zoeken alleen nog in de onderste navigatie (geen dubbele zoekknop bovenaan).
  await (isMobile ? page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true }) : page.getByRole("button", { name: "Zoeken", exact: true })).click();
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await expect(invoer).toBeFocused();
  await invoer.fill("reizigers 3");
  await expect(page.locator(".redactie .verhaal")).toHaveCount(1);
  await invoer.press("Escape");
  await expect(invoer).toBeHidden();
  expect(fouten).toEqual([]);
});

test("v3: leesinstellingen en bestaande kaartfeed blijven bereikbaar", async ({ page }) => {
  await page.getByRole("button", { name: "Bionic reader (focuslezen)" }).click();
  await expect(page.locator(".held .verhaal-som b").first()).toBeVisible();
  await page.getByLabel("Leesinstellingen", { exact: true }).click();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Sluit filters" }).filter({ visible: true }).last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByLabel("Leesinstellingen", { exact: true }).click();
  await page.getByRole("button", { name: "Eén voor één lezen" }).click();
  await expect(page.locator(".nf")).toBeVisible();
  await expect(page.locator(".nc-title a").first()).toBeAttached();
  await page.getByRole("button", { name: "Terug naar overzicht" }).click();
  await expect(page.locator(".held")).toBeVisible();
});

for (const width of [390, 1440]) {
  for (const thema of ["light", "dark"]) {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      test(`de eerste leeskaart is zichtbaar in het eerste frame (${width}px, ${thema}, ${reducedMotion})`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion });
        if (thema === "dark") await page.getByRole("button", { name: "Donkere modus", exact: true }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
        await page.evaluate(() => {
          window.eersteKaartZichtbaar = new Promise((klaar) => {
            const observer = new MutationObserver(() => {
              const kop = document.querySelector(".nf .nc-title a");
              if (!kop) return;
              observer.disconnect();
              requestAnimationFrame(() => klaar(kop.checkVisibility({ opacityProperty: true })));
            });
            observer.observe(document.querySelector(".redactie"), { childList: true, subtree: true });
          });
        });
        await page.getByRole("button", { name: "Eén voor één lezen" }).click();
        expect(await page.evaluate(() => window.eersteKaartZichtbaar)).toBe(true);
      });
    }
  }
}

// #2812: briefingknop, ⌘K-hint (ook als ::after) en Minuut-banner zijn weg.
test("#2812: geen Ochtendbriefing-knop, ⌘K-hint of Minuut-banner", async ({ page }) => {
  await expect(page.getByRole("button", { name: /briefing/i })).toHaveCount(0);
  await expect(page.locator(".briefing-knop, .minuut, #ochtendbriefing")).toHaveCount(0);
  await expect(page.getByText(/\d van \d|Lees het bericht/)).toHaveCount(0);
  const hint = await page.evaluate(() => { const k = document.querySelector(".zoek-knop"); return k ? getComputedStyle(k, "::after").content + k.textContent : ""; });
  expect(hint).not.toMatch(/⌘|Ctrl|\bK\b/);
  await expect(page.locator("kbd")).toHaveCount(0);
});
