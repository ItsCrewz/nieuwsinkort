import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";

const nu = new Date("2026-11-04T12:00:00Z");
let artikelId;
test.use({ launchOptions: { executablePath: process.env.PW_CHROME || undefined } });
test.beforeAll(async () => {
  const { outputFiles } = await build({ entryPoints: ["src/artikelid.ts"], bundle: true, platform: "neutral", format: "esm", write: false });
  ({ artikelId } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`));
});

test("bronlinks en toetsenbord bij één en bij meerdere verwijzingen", async ({ context }) => {
  for (const meerdere of [false, true]) {
    const page = await context.newPage(); // verse pagina: data.json wordt maar één keer opgehaald
    await page.clock.setFixedTime(nu);
    const bronnen = meerdere ? [
      { site: "NOS", href: "https://nos.nl/een" },
      { site: "RTL", href: "https://rtl.nl/twee" },
      { site: "NOS", href: "https://nos.nl/drie" },
      { site: "", href: "https://leeg.nl/vier" },
      { site: "", href: "https://leeg.nl/vijf" },
    ] : [{ site: "NOS", href: "https://nos.nl/een" }];
    const item = { kop: "Testbericht bronlinks", ai: "Een bericht.", samenvatting: "Een samenvatting.", punten: [], cat: "nl", tijd: "12:00", t: nu.getTime(), bronnen, meer: "bron-test" };
    const data = JSON.parse(await readFile("public/data.json", "utf8"));
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, route => route.abort());
    await page.route("**/data.json", route => route.fulfill({ json: { ...data, gegenereerd: nu.toISOString(), items: [item] } }));
    await page.route("**/meer?**", route => route.fulfill({ status: 404, json: { fout: "niet gevonden" } }));
    await page.goto(`/#/bericht/${artikelId(item)}`);
    const lijst = page.locator(".srclist a");
    const verder = page.locator("a.d-more");
    await expect(lijst).toHaveCount(bronnen.length);
    await expect(verder).toHaveCount(0);
    for (let i = 0; i < bronnen.length; i++) {
      const b = bronnen[i];
      const nr = meerdere && b.site === "NOS" ? `, verwijzing ${i === 0 ? 1 : 2} van 2` : "";
      const host = new URL(b.href).hostname;
      await expect(lijst.nth(i)).toHaveAttribute("href", b.href);
      await expect(lijst.nth(i)).toHaveAccessibleName(`${b.site} ${host}${nr ? ` ${nr}` : ""} (opent in nieuw tabblad)`.trim());
      await expect(lijst.nth(i)).toBeVisible();
      await expect(lijst.nth(i)).toHaveAttribute("target", "_blank");
      await expect(lijst.nth(i)).toHaveAttribute("rel", "noopener noreferrer");
      await expect(page.locator(`.detail a[href="${b.href}"]`)).toHaveCount(1);
    }
    // Tab door de echte links, in beide richtingen, zonder ze te openen.
    const links = page.locator(".srclist a");
    const aantal = await links.count();
    await links.first().focus();
    for (let i = 1; i < aantal; i++) { await page.keyboard.press("Tab"); await expect(links.nth(i)).toBeFocused(); }
    for (let i = aantal - 2; i >= 0; i--) { await page.keyboard.press("Shift+Tab"); await expect(links.nth(i)).toBeFocused(); }
    await page.close();
  }
});


for (const meerdere of [false, true]) {
  test(`teruggevallen bericht houdt alleen de bronlinks onder Bronnen (${meerdere ? "meerdere bronnen" : "één bron"})`, async ({ context }) => {
    const page = await context.newPage();
    await page.clock.setFixedTime(nu);
    const bronnen = [
      { site: "NOS", href: "https://nos.nl/een", vermelding: "Bron: NOS", licentie: "CC BY 4.0", licentieUrl: "https://creativecommons.org/licenses/by/4.0/" },
      ...(meerdere ? [{ site: "RTL", href: "https://rtl.nl/twee" }] : []),
    ];
    const item = { kop: "Oorspronkelijke kop", ai: "Lees bij NOS", samenvatting: "", punten: [], cat: "nl", tijd: "12:00", t: nu.getTime(), bronnen, alleenLink: true };
    const data = JSON.parse(await readFile("public/data.json", "utf8"));
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, route => route.abort());
    await page.route("**/data.json", route => route.fulfill({ json: { ...data, gegenereerd: nu.toISOString(), items: [item] } }));
    await page.goto(`/#/bericht/${artikelId(item)}`);
    await expect(page.locator(".detail h1")).toHaveText("Oorspronkelijke kop");
    const sectie = page.locator("#artikel-bronnen");
    await expect(sectie).toBeVisible();
    await expect(sectie.locator(".srcrow")).toHaveCount(bronnen.length);
    await expect(page.locator(".detail a.d-more")).toHaveCount(0);
    for (let i = 0; i < bronnen.length; i++) {
      const link = sectie.locator(".srcrow").nth(i);
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("href", bronnen[i].href);
      await expect(link).toContainText(bronnen[i].site);
      await expect(page.locator(`.detail a[href="${bronnen[i].href}"]`)).toHaveCount(1);
    }
    await expect(sectie.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by/4.0/");
    await page.close();
  });
}
