import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";

const fixture = JSON.parse(readFileSync("tests/regressie/fixtures/zoeken-1629.json", "utf8"));
const basis = JSON.parse(readFileSync("public/data.json", "utf8"));
const items = fixture.items.map((i) => ({ ai: "", samenvatting: "", punten: [], ...i }));

async function bereidZoekenVoor(page, nieuws = items) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:\d+)/, (route) => route.fulfill({ body: "" }));
  await page.clock.install({ time: Date.parse(fixture.gegenereerd) });
  await page.route("**/data.json", (route) => route.fulfill({ json: { ...basis, gegenereerd: fixture.gegenereerd, items: nieuws, filmpjes: [] } }));
}

const zoekveld = (page) => page.getByRole("searchbox", { name: "Zoek in het nieuws" });
const resultaten = (page) => page.locator("#zoek-resultaten article.verhaal");
const openZoeken = (page) => (page.viewportSize().width <= 1020
  ? page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true })
  : page.getByRole("button", { name: "Zoeken", exact: true })).click();

test("#1629: zoeken vanuit Showbizz doorzoekt alles; filters alleen zelfgekozen en wisbaar", async ({ page }) => {
  await bereidZoekenVoor(page);
  await page.goto("/#/showbizz");
  await expect(page.locator("article.verhaal").first()).toBeVisible();
  await openZoeken(page);
  await expect(page.locator("main")).toBeVisible();
  const invoer = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await invoer.fill("vuurwerk");
  await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(7);
  await expect(page.locator("#zoek-resultaten mark").first()).toBeVisible();
  await expect(page.locator(".zoek-chip")).toHaveCount(0);
  await page.locator(".zoek-filters-knop").click();
  await page.getByRole("combobox", { name: "Rubriek" }).selectOption("showbizz");
  await expect(page.locator(".zoek-leeg")).toContainText("Controleer de spelling");
  await page.getByRole("button", { name: "Wis filter Showbizz" }).click();
  await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(7);
  await page.locator(".zoek-filters-knop").click();
  // Een resultaat openen toont alleen het artikel; terug toont weer de resultaten.
  await page.locator("#zoek-resultaten article.verhaal a.verhaal-link").first().click();
  await expect(page.locator(".zoek-formulier")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(7);
});

test("#1629: ook een bewaard bericht van een eerdere dag is vindbaar en terug komt bij de resultaten", async ({ page }) => {
  await bereidZoekenVoor(page);
  const oud = { cat: "nl", kop: "Vuurwerkshow van vorige week", ai: "Een show.", samenvatting: "Een show.", punten: [], tijd: "20:00", id: "abcd1234", geverifieerd: true, bronnen: [{ site: "NOS", href: "https://nos.nl/a" }] };
  await page.addInitScript((b) => localStorage.setItem("nieuwsinkort-bewaard-v3", b), JSON.stringify([{ item: oud, dag: "2026-12-22" }]));
  await page.goto("/#/");
  await expect(page.locator("article.verhaal").first()).toBeVisible();
  await openZoeken(page);
  await page.getByRole("searchbox", { name: "Zoek in het nieuws" }).fill("vuurwerk");
  await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(8);
  const resultaat = page.locator("#zoek-resultaten article.verhaal").filter({ hasText: "vorige week" });
  await expect(resultaat).toContainText("22 december 2026");
  await resultaat.locator("a.verhaal-link").click();
  await expect(page.locator(".detail .d-title")).toHaveText(oud.kop);
  await page.locator(".detail .back").first().click();
  await expect(page.locator("#zoek-resultaten article.verhaal")).toHaveCount(8);
});

test("#1629: een rechtstreekse link naar een ouder zoekresultaat keert binnen de site terug", async ({ page }) => {
  const oud = items.find((i) => /vuurwerk/i.test(i.kop));
  const id = "abcd1234";
  await bereidZoekenVoor(page, items.filter((i) => i !== oud));
  await page.addInitScript((lijst) => localStorage.setItem("nieuwsinkort-bewaard-v3", lijst),
    JSON.stringify([{ item: { ...oud, id, geverifieerd: true }, dag: "2026-12-22" }]));
  await page.goto(`/?q=vuurwerk#/bericht/${id}`);
  await expect(page.locator(".detail .d-title")).toHaveText(oud.kop);
  await page.getByRole("button", { name: "Terug naar het nieuws" }).first().click();
  await expect(page).toHaveURL(/\?q=vuurwerk#\/$/);
  await expect(zoekveld(page)).toHaveValue("vuurwerk");
  await expect(resultaten(page).getByRole("heading", { name: oud.kop })).toBeVisible();
});

for (const [width, height, thema] of [[390, 260, "light"], [390, 260, "dark"], [1440, 900, "light"], [1440, 900, "dark"]]) {
  test(`#1629: ga naar resultaten houdt het eerste resultaat vrij op ${width}×${height} in ${thema}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await bereidZoekenVoor(page);
    await page.addInitScript((kleur) => localStorage.setItem("nieuwsinkort-thema", kleur), thema);
    await page.goto("/?q=vuurwerk#/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
    const eerste = resultaten(page).first().locator("a.verhaal-link");
    await expect(eerste).toBeVisible();
    await page.getByRole("link", { name: /^Ga naar resultaten/ }).click();
    await expect(eerste).toBeFocused();
    await expect.poll(() => eerste.evaluate((link) => {
      const { top, bottom } = link.getBoundingClientRect();
      const balk = document.querySelector(".topbar").getBoundingClientRect();
      return top >= Math.max(0, balk.bottom) && bottom <= window.innerHeight;
    })).toBe(true);
  });
}

for (const breedte of [390, 1440]) {
  for (const thema of ["light", "dark"]) {
    test(`#1629: Filmpjes gebruikt de artikelzoekweergave op ${breedte}px in ${thema}`, async ({ page }) => {
      const fouten = [];
      page.on("pageerror", (fout) => fouten.push(fout.message));
      page.on("console", (melding) => {
        if (melding.type() === "error") fouten.push(melding.text());
      });
      await page.setViewportSize({ width: breedte, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await bereidZoekenVoor(page);
      await page.addInitScript((kleur) => {
        localStorage.setItem("nieuwsinkort-thema", kleur);
        localStorage.setItem("nieuwsinkort-filters", JSON.stringify({ tijd: "1u" }));
      }, thema);
      await page.goto("/#/filmpjes");
      await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
      await expect(page.locator(".pagina-video .fpill")).toHaveText("Laatste uur");
      await openZoeken(page);
      await expect(zoekveld(page)).toBeFocused();
      if (breedte <= 1020) await expect(page.locator("main")).toBeHidden();
      else await expect(page.locator("main")).toBeVisible();
      await expect(page.locator("#zoek-scope")).toHaveText("Zoekt in alle rubrieken en beschikbare berichten");
      await zoekveld(page).fill("vuurwerk");
      await expect(resultaten(page)).toHaveCount(7);
      await expect(page.locator(".pagina-video,.zoek-chip")).toHaveCount(0);
      await expect(page.locator(".zweef")).toBeHidden();
      await page.locator(".zoek-filters-knop").click();
      await expect(page.getByRole("combobox", { name: "Periode" })).toHaveValue("");
      const rapport = await new AxeBuilder({ page }).include(".zoek-formulier").include("#zoek-resultaten")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(rapport.violations.map(({ id, nodes }) => ({ id, doelen: nodes.map((n) => n.target) }))).toEqual([]);
      await page.getByRole("button", { name: "Sluiten", exact: true }).click();
      await expect(page).toHaveURL(/#\/filmpjes$/);
      await expect(page.locator(".pagina-video .fpill")).toHaveText("Laatste uur");
      expect(fouten).toEqual([]);
    });
  }
}

test("#1629: een zoeklink naar een lege bewaarlijst toont geen telling van zoekresultaten", async ({ page }) => {
  await bereidZoekenVoor(page);
  await page.goto("/?q=vuurwerk#/bewaard");
  await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
  await expect(page.getByText("Nog niets bewaard")).toBeVisible();
  await expect(page.locator(".zoek-telling")).toHaveCount(0);
  await expect(resultaten(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Terug naar zoeken" }).click();
  await expect(zoekveld(page)).toHaveValue("vuurwerk");
  await expect(page.locator(".zoek-telling")).toHaveText("7 resultaten");
  await expect(resultaten(page)).toHaveCount(7);
});

test("#1629: het bewaaricoon opent de bewaarlijst en terug herstelt de zoekopdracht", async ({ page }) => {
  await bereidZoekenVoor(page);
  const bewaard = basis.items.find((i) => i.kop === "Zelensky in Den Haag");
  await page.addInitScript((lijst) => localStorage.setItem("nieuwsinkort-bewaard-v3", lijst),
    JSON.stringify([{ item: { ...bewaard, geverifieerd: true }, dag: "2026-10-28" }]));
  await page.goto("/#/showbizz");
  await expect(page.locator("article.verhaal").first()).toBeVisible();
  await openZoeken(page);
  await zoekveld(page).fill("vuurwerk");
  await expect(resultaten(page)).toHaveCount(7);
  await page.getByRole("link", { name: /^Bewaard:/ }).click();
  await expect(page).toHaveURL(/\?q=vuurwerk#\/bewaard$/);
  await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
  await expect(page.locator(".zoek-telling")).toHaveCount(0);
  await expect(resultaten(page).getByRole("heading")).toHaveText([bewaard.kop]);
  await page.goBack();
  await expect(resultaten(page)).toHaveCount(7);
  await page.goForward();
  await page.getByRole("button", { name: "Terug naar zoeken" }).click();
  await expect(page).toHaveURL(/\?q=vuurwerk#\/showbizz$/);
  await expect(zoekveld(page)).toHaveValue("vuurwerk");
  await expect(resultaten(page)).toHaveCount(7);
  await page.getByRole("button", { name: "Sluiten", exact: true }).click();
  await expect(page).toHaveURL(/\/#\/showbizz$/);
  await expect(page.getByRole("heading", { name: "Showbizz", exact: true }).last()).toBeVisible();
});

const ondernav = (page, naam) => page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: naam, exact: true });
const naarVandaag = (page) => ondernav(page, "Vandaag");
const naarRubrieken = (page) => ondernav(page, "Rubrieken");
const naarHome = (page) => page.getByRole("link", { name: /naar de voorpagina/ });
const bestemmingen = [
  ["Vandaag", naarVandaag, "#/", ".bento"],
  ["Rubrieken", naarRubrieken, "#/rubrieken", ".rub-pagina"],
  ["Showbizz", (page) => page.getByRole("tab", { name: "Showbizz", exact: true }), "#/showbizz", ".bento"],
  ["Filmpjes", (page) => page.getByRole("tab", { name: "Filmpjes", exact: true }), "#/filmpjes", ".pagina-video"],
  ["logo", naarHome, "#/", ".bento"],
];

for (const vanaf of ["Bewaard", "artikel"]) {
  for (const [naam, link, hash, inhoud] of bestemmingen) {
    if (vanaf === "artikel" && ["Showbizz", "Filmpjes"].includes(naam)) continue;
    test(`#1629: via ${naam} weg van ${vanaf} wist de actieve zoekopdracht`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      await bereidZoekenVoor(page);
      await page.goto("/#/showbizz");
      await expect(page.locator("article.verhaal").first()).toBeVisible();
      await openZoeken(page);
      await zoekveld(page).fill("vuurwerk");
      await page.locator(".zoek-filters-knop").click();
      await page.getByRole("combobox", { name: "Rubriek" }).selectOption("nl");
      await expect(resultaten(page)).toHaveCount(7);
      if (vanaf === "Bewaard") {
        await page.getByRole("link", { name: /^Bewaard:/ }).click();
        await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
        await expect(page).toHaveURL(/\?q=vuurwerk#\/bewaard$/);
      } else {
        await resultaten(page).first().locator("a.verhaal-link").click();
        await expect(page.locator(".detail .d-title")).toBeVisible();
        await expect(page).toHaveURL(/\/bericht\/\d{4}-\d{2}-\d{2}\/[a-z0-9]{8}-[^?]*\?q=vuurwerk$/);
      }
      await link(page).click();
      await expect(page).toHaveURL(new URL(`/${hash}`, page.url()).href);
      await expect(page.locator(inhoud).first()).toBeVisible();
      await expect(zoekveld(page)).toHaveCount(0);
      await openZoeken(page);
      await expect(zoekveld(page)).toHaveValue("");
      await page.locator(".zoek-filters-knop").click();
      await expect(page.getByRole("combobox", { name: "Rubriek" })).toHaveValue("");
      await page.getByRole("button", { name: "Sluiten", exact: true }).click();
      await page.goBack();
      if (vanaf === "Bewaard") {
        await expect(page).toHaveURL(/\?q=vuurwerk#\/bewaard$/);
        await page.getByRole("button", { name: "Terug naar zoeken" }).click();
      } else {
        await expect(page).toHaveURL(/\/bericht\/\d{4}-\d{2}-\d{2}\/[a-z0-9]{8}-[^?]*\?q=vuurwerk$/);
        await expect(page.locator(".detail .d-title")).toBeVisible();
        await page.goBack();
      }
      await expect(page).toHaveURL(/\?q=vuurwerk#\/showbizz$/);
      await expect(zoekveld(page)).toHaveValue("vuurwerk");
      await expect(page.locator(".zoek-chip")).toHaveCount(1);
      await expect(resultaten(page)).toHaveCount(7);
    });
  }
}

test("#1629: uitgezette bronnen verdwijnen uit oudere bewaarde zoekresultaten", async ({ page }) => {
  await bereidZoekenVoor(page);
  const item = basis.items.find((i) => i.kop === "Zelensky in Den Haag");
  const bronnen = item.bronnen.filter((bron) => ["NOS", "NU.nl"].includes(bron.site));
  await page.addInitScript((b) => localStorage.setItem("nieuwsinkort-bewaard-v3", b),
    JSON.stringify([{ item: { ...item, bronnen, geverifieerd: true }, dag: "2026-10-28" }]));
  await page.goto("/?q=zelensky#/");
  const kaart = resultaten(page).filter({ hasText: item.kop });
  await expect(kaart).toContainText("NOS");
  await expect(kaart).toContainText("NU.nl");
  await page.locator(".zoek-filters-knop").click();
  const bronkeuze = page.getByRole("combobox", { name: "Bron", exact: true });
  await bronkeuze.selectOption("nl|nos");
  for (const [bron, sleutel] of [["NOS", "nl|nos"], ["NU.nl", "nl|nunl"]]) {
    await page.locator(".leesinstellingen summary").click();
    await page.getByRole("button", { name: /^Bronnen/ }).click();
    const dialoog = page.getByRole("dialog");
    await dialoog.getByRole("switch", { name: `${bron} (Nederland)`, exact: true }).click();
    await dialoog.getByRole("button", { name: "Sluit bronnen" }).last().click();
    await expect(dialoog).toBeHidden();
    await expect(bronkeuze.locator(`option[value="${sleutel}"]`)).toHaveCount(0);
    if (bron === "NOS") {
      await expect(bronkeuze).toHaveValue("");
      await expect(kaart).not.toContainText("NOS");
      await expect(kaart).toContainText("NU.nl");
      await kaart.locator("a.verhaal-link").click();
      const detailBronnen = page.getByRole("region", { name: "Bronnen", exact: true });
      await expect(detailBronnen).toContainText("NU.nl");
      await expect(detailBronnen).not.toContainText("NOS");
      await page.goBack();
      await expect(kaart).toBeVisible();
      const filters = page.locator(".zoek-filters");
      if (await filters.getAttribute("open") === null) await page.locator(".zoek-filters-knop").click();
    }
  }
  await expect(kaart).toHaveCount(0);
});

test("#1629: filterzoeken verdwijnt op detail en Ctrl+K heropent zoeken met de zoekterm", async ({ page }) => {
  await bereidZoekenVoor(page);
  await page.goto("/#/");
  await expect(page.locator("article.verhaal").first()).toBeVisible();
  await openZoeken(page);
  await page.locator(".zoek-filters-knop").click();
  await page.getByRole("combobox", { name: "Rubriek" }).selectOption("showbizz");
  await expect(zoekveld(page)).toHaveValue("");
  await expect(resultaten(page)).toHaveCount(3);
  await resultaten(page).first().locator("a.verhaal-link").click();
  await expect(page.locator(".detail .d-title")).toBeVisible();
  await expect(zoekveld(page)).toHaveCount(0);
  await page.goBack();
  await expect(resultaten(page)).toHaveCount(3);
  await page.getByRole("button", { name: "Wis filter Showbizz" }).click();
  await zoekveld(page).fill("vuurwerk");
  await expect(resultaten(page)).toHaveCount(7);
  await resultaten(page).first().locator("a.verhaal-link").click();
  await expect(page.locator(".detail .d-title")).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(zoekveld(page)).toBeFocused();
  await expect(zoekveld(page)).toHaveValue("vuurwerk");
  await expect(page.locator(".detail")).toHaveCount(0);
  await expect(resultaten(page)).toHaveCount(7);
});
