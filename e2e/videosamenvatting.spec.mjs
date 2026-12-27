import { test, expect } from "@playwright/test";
import { frames } from "./hulp.mjs";

// Samengevoegd uit videosamenvatting-684 en videosamenvatting-focus-911. De data.json-fixture krijgt verse tijden,
// anders filtert het dagfilter de filmpjes weg ("Nog geen filmpjes vandaag").
// De videoroute opent via het raster (een directe #/filmpjes/<id> toont eerst het raster).
const blad = (page) => page.getByRole("dialog", { name: "Samenvatting" });
const openVideo = async (page) => {
  await page.goto("/#/filmpjes");
  const slide = page.locator('.fslide[aria-current="true"]');
  // Na een verversing kan het raster nog opnieuw renderen terwijl de klik valt: probeer tot de speler echt open is.
  await expect(async () => { if (!(await slide.count())) await page.locator(".vcard-open").first().click(); await expect(slide).toBeVisible({ timeout: 2000 }); }).toPass({ timeout: 15000 });
};
// Opent de speler en het samenvattingsblad; herhaalt de hele stap als een verversing de speler tussendoor sloot.
const openBlad = async (page) => {
  await expect(async () => {
    await openVideo(page);
    await page.getByRole("button", { name: "Samenvatting" }).first().click({ timeout: 3000 });
    await expect(blad(page)).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 20000 });
};
test.use({ hasTouch: true });
const vers = () => ({ gegenereerd: new Date().toISOString(), t: Date.now() });

// De videogegevens komen uit de bestaande fixture voor #494; de samenvatting is testdata.
test("een opnieuw geopende video toont de beschikbaar gekomen samenvatting", async ({ page }) => {
  const id = "yt-OojWxAiS5ew";
  let nieuw = false;
  let aanvragen = 0;
  // Terugkeren naar het tabblad ververst pas na VIS_COOLDOWN_MS (3 min, H3 #2712): de paginaklok schuift gecontroleerd op in plaats van te wachten.
  await page.addInitScript(() => { const nu = Date.now.bind(Date); window.__klokVerschuiving = 0; Date.now = () => nu() + window.__klokVerschuiving; });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (route) => route.abort());
  await page.route("**/data.json*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.gegenereerd = vers().gegenereerd;
    data.filmpjes = [{ titel: "Video met ondertitels", bron: "YouTube", href: "https://www.youtube.com/shorts/OojWxAiS5ew", embed: "https://www.youtube-nocookie.com/embed/OojWxAiS5ew", tijd: "12:00", soort: "short", ai: "", thumb: "", populariteit: "1 views", t: vers().t }];
    data.samenvattingen = nieuw ? { [id]: { punten: ["Een beschikbaar punt"], bron: "spraak" } } : {};
    await route.fulfill({ response, json: data });
  });
  await page.route("**/samenvatting", (route) => {
    aanvragen++;
    return route.fulfill({ json: { ok: false, code: "geen-tekst", fout: "Geen tekst beschikbaar" } });
  });
  await openBlad(page);
  await expect(blad(page)).toContainText("Geen tekst beschikbaar");
  await page.getByRole("button", { name: "Sluit samenvatting" }).click();
  const naEerste = aanvragen; // de devserver (StrictMode) mag de eerste aanvraag dubbel doen
  nieuw = true;
  const verversing = page.waitForResponse((r) => r.url().includes("/data.json") && r.ok());
  await page.evaluate(() => { window.__klokVerschuiving = 4 * 60e3; document.dispatchEvent(new Event("visibilitychange")); });
  await verversing;
  await page.goto("#/");
  await openBlad(page);
  await expect(blad(page)).toContainText("Een beschikbaar punt");
  expect(aanvragen).toBe(naEerste); // de beschikbaar gekomen samenvatting komt uit data.json, niet opnieuw uit /samenvatting
});

test("focus blijft in de videosamenvatting en keert terug bij sluiten", async ({ page }) => {
  // Eén poort per ronde: de devserver (StrictMode) doet de eerste aanvraag dubbel, dus tellen op verzoeknummer werkt niet.
  const poortMaken = () => { let open; const belofte = new Promise((resolve) => { open = resolve; }); return { belofte, open }; };
  let poort = poortMaken();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (route) => route.abort());
  await page.route("**/data.json*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.gegenereerd = vers().gegenereerd;
    data.filmpjes = [
      { titel: "Video met ondertitels", bron: "YouTube", href: "https://www.youtube.com/shorts/OojWxAiS5ew", embed: "https://www.youtube-nocookie.com/embed/OojWxAiS5ew", tijd: "12:00", soort: "short", ai: "", thumb: "", populariteit: "1 views", t: vers().t },
      { titel: "Volgende video", bron: "YouTube", href: "https://www.youtube.com/shorts/abcdefghijk", embed: "https://www.youtube-nocookie.com/embed/abcdefghijk", tijd: "12:00", soort: "short", ai: "", thumb: "", populariteit: "1 views", t: vers().t - 1000 },
    ];
    data.samenvattingen = {};
    await route.fulfill({ response, json: data });
  });
  await page.route("**/samenvatting", async (route) => {
    await poort.belofte;
    await route.fulfill({ json: { ok: false, code: "fout", fout: "Probeer het later" } });
  });
  await openVideo(page);
  const opener = page.getByRole("button", { name: "Samenvatting" }).first();
  // Een muisklik geeft de knop in onder meer Safari niet altijd focus.
  await opener.evaluate((knop) => { document.activeElement.blur(); knop.click(); });
  const sluit = page.getByRole("button", { name: "Sluit samenvatting" });
  await expect(sluit).toBeFocused();
  const hash = new URL(page.url()).hash;
  const geluid = page.locator(".f-sound");
  await expect(geluid).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await expect(geluid).toHaveAttribute("aria-pressed", "false");
  await frames(page, 5); // een ongewenste routewissel door de pijltjestoets zou binnen enkele frames gebeuren
  expect(new URL(page.url()).hash).toBe(hash);
  await page.keyboard.press("Tab");
  await expect(sluit).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(sluit).toBeFocused();
  poort.open();
  const opnieuw = page.getByRole("button", { name: "Probeer opnieuw" });
  await expect(opnieuw).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(opnieuw).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sluit).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(opnieuw).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(sluit).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(opnieuw).toBeFocused();
  poort = poortMaken();
  await page.keyboard.press("Enter");
  await expect(sluit).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sluit).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(sluit).toBeFocused();
  poort.open();
  await expect(opnieuw).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await expect(blad(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(sluit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(opener).toBeFocused();
  await expect(blad(page)).toHaveCount(0);
});
