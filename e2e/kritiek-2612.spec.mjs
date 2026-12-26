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
  punten: ["Het eerste kernpunt", "Het tweede kernpunt"], tijd: "12:30", t: nu - i * 60000, meer: `meer-${i}`,
  ...(i % 3 === 2 ? {} : { beeld: `https://images.cdn.nos.nl/image/${i}/1200x800.jpg` }),
  bronnen: [{ site: "NOS", href: `https://nos.nl/artikel/${i}` }, ...(i % 2 ? [{ site: "RTL Nieuws", href: `https://rtl.nl/nieuws/${i}` }] : [])],
}));
const SVG = (b, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${b}" height="${h}"><rect width="${b}" height="${h}" fill="#4a6fa5"/></svg>`;

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (r) => r.abort());
  // Verschillende beeldverhoudingen: het probleem hing af van de natuurlijke afmetingen van de foto.
  await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: r.request().url().length % 2 ? SVG(1200, 800) : SVG(800, 1200) }));
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: new Date(nu).toISOString().slice(0, 10), gegenereerd: new Date(nu).toISOString(), dag_samenvatting: "Het nieuws van vandaag.", items, filmpjes: [], dumpert: [] } }));
  await page.route("**/meer?k=*", (r) => r.fulfill({ json: { uitleg: [AFGEBROKEN, AFGEBROKEN.slice(0, 500)], perBron: [{ site: "NOS", href: "https://nos.nl/artikel/0", punten: ["Een compleet kernpunt", "Een kernpunt dat eindigt op de"] }] } }));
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

// Probleem 2: rubriekwissel begint bovenaan; terug uit een artikel herstelt de oude positie.
for (const [b, h] of [[390, 844], [1363, 936]]) {
  test(`scrollpositie: rubriekwissel naar boven en herstel na artikel (${b}px)`, async ({ page }) => {
    await page.setViewportSize({ width: b, height: h });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("#/");
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 1500));
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000);
    // rubriek wisselen
    await page.evaluate(() => { location.hash = "#/voetbal"; });
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await page.evaluate(() => { location.hash = "#/"; });
    await expect.poll(() => page.locator(".redactie-raster .verhaal").count()).toBeGreaterThan(20); // home, niet meer de rubriekslijst
    // artikel openen op een bekende positie en terug
    await page.evaluate(() => window.scrollTo(0, 1200));
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(900);
    const voor = await page.evaluate(() => scrollY);
    await page.evaluate(() => { const k = [...document.querySelectorAll(".redactie-raster .verhaal-link")].find((a) => { const r = a.getBoundingClientRect(); return r.top > 100 && r.top < innerHeight - 100 && r.height > 0; }); k.click(); });
    await expect(page.locator(".detail")).toBeVisible();
    expect(await page.evaluate(() => scrollY)).toBeLessThan(5);
    await page.goBack();
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(voor - 4);
    expect(Math.abs((await page.evaluate(() => scrollY)) - voor)).toBeLessThanOrEqual(4);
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
      return { vast: vast.length, top, laatste: Math.max(...blokken), voetBottom: foot.getBoundingClientRect().bottom };
    });
    await page.goto("#/");
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    const home = await onderaan();
    expect(home.laatste).toBeLessThanOrEqual(home.top - 8);
    const id = await page.locator(".verhaal.kaart").first().getAttribute("data-id");
    await page.goto(`#/bericht/${id}`);
    await expect(page.locator(".bronnen-balk")).toBeVisible();
    const detail = await onderaan();
    expect(detail.vast).toBeGreaterThan(1);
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
  expect(punten).toEqual(["Een compleet kernpunt"]);
});
