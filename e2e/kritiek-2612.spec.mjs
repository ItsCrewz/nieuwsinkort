// Fase 1+2 (#2612): vier kritieke problemen uit de externe UI/UX-audit, elk met een regressietest.
import { test, expect } from "@playwright/test";

const BREEDTES = [[320, 640], [375, 667], [390, 844], [430, 932], [768, 1024], [1024, 768], [1280, 800], [1363, 936], [1440, 900], [1920, 1080]];
const LANG = "Verkeersinfarct door ingrijpende werkzaamheden aan de ringweg rond de stad zorgt voor uren vertraging voor alle forenzen en vrachtverkeer in de regio";
const AFGEBROKEN = "De gemeente wil de brug in de zomer van 2027 vervangen. De huidige brug is te zwak voor zwaar verkeer. ".repeat(9).slice(0, 900);
const nu = Date.now();
// Mix van kaarten met beeld, zonder beeld, met lange titel en met meerdere bronnen.
const items = Array.from({ length: 40 }, (_, i) => ({
  id: i.toString(16).padStart(8, "0"), cat: ["nl", "tech", "voetbal", "buitenland"][i % 4],
  kop: i % 5 === 0 ? LANG : `Kort nieuws nummer ${i} over de stad`,
  ai: `Dit is de eerste samenvattingszin van bericht ${i}. De tweede zin geeft iets meer uitleg over wat er gebeurd is.`,
  samenvatting: `Uitgebreidere samenvatting van bericht ${i}. Er zijn meerdere betrokkenen en de gevolgen zijn nog niet duidelijk.`,
  punten: ["Het eerste kernpunt", "Het tweede kernpunt"], tijd: "12:30", t: nu - i * 1000, meer: `meer-${i}`,
  ...(i % 3 === 2 ? {} : { beeld: `https://images.cdn.nos.nl/image/${i}/1200x800.jpg` }),
  bronnen: [{ site: "NOS", href: `https://nos.nl/artikel/${i}` }, ...(i % 2 ? [{ site: "RTL Nieuws", href: `https://rtl.nl/nieuws/${i}` }] : [])],
}));
const SVG = (b, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${b}" height="${h}"><rect width="${b}" height="${h}" fill="#4a6fa5"/></svg>`;

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (r) => r.abort());
  // Verschillende beeldverhoudingen: het probleem hing af van de natuurlijke afmetingen van de foto.
  await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: r.request().url().length % 2 ? SVG(1200, 800) : SVG(800, 1200) }));
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: new Date(nu).toISOString().slice(0, 10), gegenereerd: new Date(nu).toISOString(), dag_samenvatting: "Het nieuws van vandaag.", items, filmpjes: [], dumpert: [] } }));
  await page.route("**/meer?k=*", (r) => r.fulfill({ json: { uitleg: [AFGEBROKEN, AFGEBROKEN.slice(0, 500)], perBron: [{ site: "NOS", href: "https://nos.nl/artikel/0", punten: ["Een compleet kernpunt", "Een kernpunt dat eindigt op een komma,", "Minister Luque van Infrastructuur stuurt hulpdiensten uit"] }] } }));
});

const laadAlles = async (page) => {
  for (let y = 0; y < 14000; y += 500) { await page.evaluate((y) => window.scrollTo(0, y), y); await page.waitForTimeout(40); }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
};

// Probleem 1: titel, samenvatting en bron binnen de kaartbox, op elke viewport en in beide thema's.
for (const [b, h] of BREEDTES) for (const thema of ["light", "dark"]) {
  test(`kaarten tonen titel, samenvatting en bron binnen hun box ${b}px ${thema}`, async ({ page }) => {
    await page.setViewportSize({ width: b, height: h });
    await page.emulateMedia({ colorScheme: thema, reducedMotion: "reduce" });
    await page.goto("#/");
    await expect(page.locator(".redactie-raster .verhaal.nc.kaart").first()).toBeVisible();
    await laadAlles(page);
    // verborgen herhalingen (.besproken-herhaal, vanaf 1021px) hebben geen box en tellen niet mee
    const m = await page.evaluate(() => [...document.querySelectorAll(".verhaal.nc.kaart")].filter((k) => k.getBoundingClientRect().height > 0).map((k) => {
      const kr = k.getBoundingClientRect();
      const binnen = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= kr.top - 1 && r.bottom <= kr.bottom + 1; };
      const img = k.querySelector(".row-img");
      return { klasse: k.className, titel: k.querySelector("h2")?.textContent.slice(0, 30), bronBottom: k.querySelector(".bronchips")?.getBoundingClientRect().bottom, kaartBottom: kr.bottom, kaart: kr.height, kop: binnen(k.querySelector("h2")), som: binnen(k.querySelector(".verhaal-som")), bron: binnen(k.querySelector(".bronchips")), beeld: img ? img.getBoundingClientRect().height : null, kort: k.classList.contains("kort"), beeldDisplay: img && getComputedStyle(img).display };
    }));
    expect(m.length).toBeGreaterThan(20);
    expect(m.filter((k) => k.beeld !== null).length).toBeGreaterThan(8);
    expect(m.filter((k) => k.beeld === null).length).toBeGreaterThan(3);
    for (const k of m) {
      expect(k.kop, JSON.stringify(k)).toBe(true);
      expect(k.som).not.toBe(false); // compacte kaarten (Meest besproken) hebben bewust geen samenvatting
      expect(k.bron, JSON.stringify(k)).toBe(true);
      // het beeld neemt nooit de hele kaart in: er blijft ruimte voor tekst
      if (k.beeld !== null && !k.kort) expect(k.beeld).toBeLessThan(k.kaart * 0.65);
    }
  });
}

// Probleem 2: rubriekwissel begint bovenaan; terug uit een artikel herstelt de oude positie. Alles via de echte knoppen en links.
const scrollY = (page) => page.evaluate(() => window.scrollY);
// Opnieuw scrollen tot de pagina hoog genoeg is (lazy kaarten groeien na het laden): voorkomt een flaky eerste poging.
const naar = async (page, y) => { await expect.poll(async () => { await page.evaluate((y) => window.scrollTo(0, y), y); return scrollY(page); }).toBeGreaterThan(y - 5); };
// Rubriek kiezen zoals een bezoeker: desktop = tab in de rubriekbalk, mobiel = onderste navigatie "Rubrieken" + rubriekkaart.
const kiesRubriek = async (page, naam, mobiel) => {
  if (mobiel) {
    await page.locator(".zweef").getByRole("button", { name: "Rubrieken", exact: true }).click();
    await page.locator(".rub-pagina").getByRole("link", { name: naam }).click();
  } else await page.locator('.nf-tabs [role="tab"]').filter({ hasText: new RegExp(`^${naam}`) }).first().click();
};
// Een kaart met link in beeld openen met een echte klik.
const openZichtbaar = async (page, minY = 120) => {
  const link = page.locator(".redactie-raster .verhaal-link").filter({ visible: true });
  const n = await link.count();
  for (let i = 0; i < n; i++) {
    // alleen een kaart waarvan het midden echt aanklikbaar is (niet achter de zoekbalk of onderste navigatie); echte muisklik zonder extra scrollen
    const pt = await link.nth(i).evaluate((a, minY) => { const r = a.getBoundingClientRect(), x = r.left + r.width / 2, y = Math.min(r.top + 40, innerHeight - 1); return r.top > minY && r.top < innerHeight - 160 && a.contains(document.elementFromPoint(x, y)) ? { x, y } : null; }, minY);
    if (pt) { const id = await link.nth(i).locator("xpath=ancestor::article").getAttribute("data-id"); await page.mouse.click(pt.x, pt.y); return id; }
  }
  throw new Error("geen zichtbare kaart");
};
for (const [b, h, mobiel] of [[390, 844, true], [1363, 936, false]]) {
  test(`scrollpositie: rubriekwissel via de echte knoppen naar boven, artikel-terug herstelt (${b}px)`, async ({ page }) => {
    await page.setViewportSize({ width: b, height: h });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("#/");
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    await naar(page, 1500);
    await kiesRubriek(page, "Voetbal", mobiel);
    await expect(page.locator(".redactie h1").filter({ hasText: "Voetbal" })).toBeVisible();
    await expect.poll(() => scrollY(page)).toBe(0);
    await naar(page, 700); // ook een tweede wissel vanaf een andere plek
    await kiesRubriek(page, "Nederland", mobiel);
    await expect.poll(() => scrollY(page)).toBe(0);
    await naar(page, 1200);
    const voor = await scrollY(page);
    const id = await openZichtbaar(page);
    await expect(page.locator(".detail")).toBeVisible();
    expect(await scrollY(page)).toBeLessThan(5);
    await page.goBack();
    await expect(page.locator(`[data-id="${id}"]`).filter({ visible: true }).first()).toBeVisible();
    await expect.poll(async () => Math.abs((await scrollY(page)) - voor)).toBeLessThanOrEqual(4);
  });
}

// "Meer berichten tonen": de geopende kaart staat na terugkeer nog in de lijst (limiet blijft), op dezelfde plek.
for (const [b, h] of [[390, 844], [1363, 936]]) {
  test(`scrollpositie: na "Meer berichten tonen" herstelt terug uit een artikel plek en lijstlengte (${b}px)`, async ({ page }) => {
    await page.setViewportSize({ width: b, height: h });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("#/");
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    const meer = page.getByRole("button", { name: "Meer berichten tonen" });
    await meer.scrollIntoViewIfNeeded();
    await meer.click();
    const aantal = await page.locator(".redactie-raster .verhaal").count();
    expect(aantal).toBeGreaterThan(26);
    // een kaart die alleen door "meer" zichtbaar werd
    const laat = page.locator(".redactie-raster .verhaal").filter({ visible: true }).nth(28);
    await laat.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -150));
    const voor = await scrollY(page);
    const id = await openZichtbaar(page);
    await expect(page.locator(".detail")).toBeVisible();
    await page.goBack();
    await expect(page.locator(`[data-id="${id}"]`).filter({ visible: true }).first()).toBeVisible();
    expect(await page.locator(".redactie-raster .verhaal").count()).toBe(aantal);
    await expect.poll(async () => Math.abs((await scrollY(page)) - voor)).toBeLessThanOrEqual(4);
    // een andere rubriek begint weer met de korte lijst
    await kiesRubriek(page, "Voetbal", b < 700);
    await expect.poll(() => scrollY(page)).toBe(0);
  });
}

// Zoeken: resultaten openen en terug herstelt de plek.
test("scrollpositie: zoekresultaten (?q=) herstellen na artikel-terug", async ({ page }) => {
  await page.setViewportSize({ width: 1363, height: 936 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?q=nummer#/");
  await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
  await naar(page, 900);
  const voor = await scrollY(page);
  const id = await openZichtbaar(page, -1e4); // het zoekpaneel dekt de bovenkant af: alleen een echt aanklikbare kaart telt
  await expect(page.locator(".detail")).toBeVisible();
  await page.goBack();
  await expect(page.locator(`[data-id="${id}"]`).filter({ visible: true }).first()).toBeVisible();
  await expect.poll(async () => Math.abs((await scrollY(page)) - voor)).toBeLessThanOrEqual(4);
});

// Bewaard: een bewaard bericht openen en terug herstelt de plek in de bewaardlijst.
for (const [b, h, mobiel] of [[390, 844, true], [1363, 936, false]]) {
  test(`scrollpositie: bewaarde berichten herstellen na openen en terug (${b}px)`, async ({ page }) => {
    await page.setViewportSize({ width: b, height: h });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((items) => {
      const dag = new Date().toISOString().slice(0, 10);
      localStorage.setItem("nieuwsinkort-bewaard-v3", JSON.stringify(items.map((item) => ({ item, dag }))));
    }, items.slice(0, 30));
    await page.goto("#/");
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    await page.getByRole("button", { name: mobiel ? "Bewaard" : "Bewaarde berichten", exact: true }).last().click();
    await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
    expect(await page.locator(".redactie-raster .verhaal").count()).toBe(30);
    await naar(page, 1100);
    const voor = await scrollY(page);
    const id = await openZichtbaar(page);
    await expect(page.locator(".detail")).toBeVisible();
    expect(await scrollY(page)).toBeLessThan(5);
    await page.getByRole("button", { name: "Terug naar het nieuws" }).click();
    await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
    await expect(page.locator(`[data-id="${id}"]`).filter({ visible: true }).first()).toBeVisible();
    await expect.poll(async () => Math.abs((await scrollY(page)) - voor)).toBeLessThanOrEqual(4);
  });
}

// Eerder bewaarde berichten met afgebroken tekst: lijst en detail tonen alleen hele zinnen, de kop met bronlink blijft, het bericht blijft verwijderbaar.
for (const [b, h, mobiel] of [[390, 844, true], [1363, 936, false]]) {
  test(`bewaard: afgebroken tekst wordt hersteld in lijst en detail (${b}px)`, async ({ page }) => {
    await page.setViewportSize({ width: b, height: h });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const basis = { cat: "nl", tijd: "12:30", punten: [], bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/bewaard" }], t: nu };
    const bewaard = [
      { ...basis, id: "aaaaaaa1", kop: "Brug bij Haarlem gaat dicht", ai: "De brug wordt vervan", samenvatting: "Eerste hele zin over de brug. En dan een half zi" },
      { ...basis, id: "aaaaaaa2", kop: "Alleen kop blijft over", ai: "De plannen van dr.", samenvatting: "Helemaal onaf" },
    ];
    await page.addInitScript((lijst) => { localStorage.setItem("nieuwsinkort-bewaard-v3", JSON.stringify(lijst.map((item) => ({ item, dag: new Date().toISOString().slice(0, 10) })))); }, bewaard);
    await page.goto("#/");
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    await page.getByRole("button", { name: mobiel ? "Bewaard" : "Bewaarde berichten", exact: true }).last().click();
    await expect(page.getByRole("heading", { name: "Bewaard voor later" })).toBeVisible();
    const tekst = await page.locator(".redactie-raster").innerText();
    expect(tekst).toContain("Eerste hele zin over de brug.");
    expect(tekst).toContain("Alleen kop blijft over");
    expect(tekst).not.toMatch(/vervan\b|half zi\b|onaf|van dr\.(?!\w)/);
    await page.locator(".redactie-raster .verhaal").first().locator("a[href], button").first().click();
    await expect(page.locator(".detail")).toBeVisible();
    const detail = await page.locator(".detail").innerText();
    expect(detail).toContain("Eerste hele zin over de brug.");
    expect(detail).not.toMatch(/vervan\b|half zi\b/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("nieuwsinkort-bewaard-v3")).length)).toBe(2); // niets stilletjes verwijderd
  });
}

// Deeplinks: direct een artikel of rubriek openen, terug en wisselen zonder fouten of een vreemde scrollpositie.
test("scrollpositie: deeplinks naar artikel en rubriek", async ({ page }) => {
  const fouten = [];
  page.on("pageerror", (e) => fouten.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`#/bericht/${items[3].id}`);
  await expect(page.locator(".detail")).toBeVisible();
  expect(await scrollY(page)).toBeLessThan(5);
  await page.getByRole("button", { name: "Terug naar het nieuws" }).click();
  await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
  await expect.poll(() => scrollY(page)).toBeLessThan(5);
  await page.goto("#/voetbal");
  await expect(page.locator(".redactie h1").filter({ hasText: "Voetbal" })).toBeVisible();
  await naar(page, 500);
  const id = await openZichtbaar(page);
  await expect(page.locator(".detail")).toBeVisible();
  await page.goBack();
  await expect(page.locator(`[data-id="${id}"]`).filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator(".redactie h1").filter({ hasText: "Voetbal" })).toBeVisible();
  expect(fouten).toEqual([]);
});

// Races: snel klikken, terug en wisselen mag de plek niet kapotmaken en geen oude positie op een nieuwe rubriek zetten.
test("scrollpositie: races (snel openen en terug, direct daarna van rubriek wisselen)", async ({ page }) => {
  await page.setViewportSize({ width: 1363, height: 936 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("#/");
  await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
  await naar(page, 1400);
  const voor = await scrollY(page);
  const id = await openZichtbaar(page);
  await page.goBack();
  await expect(page.locator(`[data-id="${id}"]`).filter({ visible: true }).first()).toBeVisible();
  await expect.poll(async () => Math.abs((await scrollY(page)) - voor)).toBeLessThanOrEqual(4);
  // direct opnieuw openen en terug, zonder te wachten op een stabiele scroll
  const id2 = await openZichtbaar(page);
  await page.goBack();
  await kiesRubriek(page, "Tech", false); // meteen een rubriekwissel
  await expect(page.locator(".redactie h1").filter({ hasText: "Tech" })).toBeVisible();
  await expect.poll(() => scrollY(page)).toBe(0);
  // artikel openen en vanuit het artikel van rubriek wisselen: de nieuwe rubriek begint bovenaan
  await naar(page, 600);
  await openZichtbaar(page);
  await expect(page.locator(".detail")).toBeVisible();
  await page.goto("#/voetbal");
  await expect(page.locator(".redactie h1").filter({ hasText: "Voetbal" })).toBeVisible();
  await expect.poll(() => scrollY(page)).toBe(0);
  expect(id2).toBeTruthy();
});

// Overlap bovenaan: de plakkende rubriekbalk sluit direct aan op de bovenste balk (geen tussenruimte waar tekst doorheen schijnt).
for (const [b, h] of [[320, 568], [390, 844], [768, 1024], [1020, 800], [1024, 768], [1363, 936]]) {
  test(`geen overlap bovenaan: rubriekbalk sluit aan op de header (${b}px)`, async ({ page }) => {
    await page.setViewportSize({ width: b, height: h });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("#/");
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    await naar(page, 1200);
    const m = await page.evaluate(() => { const bar = document.querySelector(".bar").getBoundingClientRect(), tabs = document.querySelector(".nf-tabs").getBoundingClientRect(); return { barBottom: bar.bottom, tabsTop: tabs.top, barPos: getComputedStyle(document.querySelector(".bar")).position }; });
    expect(Math.abs(m.tabsTop - m.barBottom), JSON.stringify(m)).toBeLessThanOrEqual(1);
  });
}

// Probleem 3: vaste balken dekken de laatste inhoud niet af.
for (const [b, h] of [[320, 568], [390, 844], [768, 1024], [1363, 936]]) {
  test(`geen overlap onderaan: voettekst boven bronbalk en navigatie (${b}px)`, async ({ page }) => {
    await page.setViewportSize({ width: b, height: h });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const onderaan = () => page.evaluate(async () => {
      for (let i = 0; i < 6; i++) { window.scrollTo(0, 1e7); await new Promise((r) => setTimeout(r, 120)); }
      const vast = [...document.querySelectorAll(".zweef,.bronnen-balk,.deel-knop,.zoek-knop")].filter((e) => { const c = getComputedStyle(e); return c.display !== "none" && c.position === "fixed" && e.getBoundingClientRect().top > innerHeight / 2; });
      const top = Math.min(innerHeight, ...vast.map((e) => e.getBoundingClientRect().top));
      const foot = document.querySelector(".foot");
      const blokken = [...foot.querySelectorAll("a,p,span")].map((e) => e.getBoundingClientRect().bottom);
      const balk = document.querySelector(".bronnen-balk");
      return { vast: vast.length, balkZichtbaar: !!balk && !("weg" in balk.dataset) && vast.includes(balk), top, laatste: Math.max(...blokken), voetBottom: foot.getBoundingClientRect().bottom };
    });
    await page.goto("#/");
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    const home = await onderaan();
    expect(home.laatste).toBeLessThanOrEqual(home.top - 8);
    const id = await page.locator(".verhaal.kaart").first().getAttribute("data-id");
    await page.goto(`#/bericht/${id}`);
    await expect(page.locator(".bronnen-balk")).toBeVisible();
    const detail = await onderaan();
    // #2612 fase 5: de deelknop zit in de bronbalk (geen aparte vaste .deel-knop meer): één vast element, en de balk is onderaan zichtbaar (niet verborgen).
    expect(detail.vast).toBeGreaterThanOrEqual(1);
    expect(detail.balkZichtbaar).toBe(true);
    expect(detail.laatste).toBeLessThanOrEqual(detail.top - 8);
  });
}

// Probleem 4: afgebroken uitgebreide tekst (harde knip op 900 tekens) wordt niet getoond.
test("uitgebreid: alinea's eindigen op een hele zin, kernpunten niet halverwege", async ({ page }) => {
  await page.goto("#/");
  const id = await page.locator(".verhaal.kaart").first().getAttribute("data-id");
  await page.goto(`#/bericht/${id}`);
  const uitleg = page.locator(".d-meer .d-body p");
  await expect(uitleg.first()).toBeVisible();
  const teksten = await uitleg.allInnerTexts();
  expect(teksten.length).toBeGreaterThan(0);
  for (const t of teksten) expect(t.trim()).toMatch(/[.!?…]["”’')»\]]*$/);
  const punten = await page.locator(".perbron li").allInnerTexts();
  expect(punten).toEqual(["Een compleet kernpunt", "Minister Luque van Infrastructuur stuurt hulpdiensten uit"]); // geldig zinsdeel op een voorzetsel blijft, open einde (komma) niet
});
