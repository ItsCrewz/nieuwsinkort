// Fase 3 + 4 (#2612): design tokens, compacte mobiele kopbalk (hide-on-scroll), rubriekbalk (fade + actieve rubriek in beeld),
// feed in drie niveaus, desktopkolommen en onderste navigatie. Mocks zonder netwerk of AI.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const nu = Date.now();
const BREEDTES = [[320, 640], [375, 667], [390, 844], [430, 932], [768, 1024], [1024, 768], [1280, 800], [1363, 936], [1440, 900], [1920, 1080]];
const items = Array.from({ length: 36 }, (_, i) => ({
  id: i.toString(16).padStart(8, "0"), cat: ["nl", "tech", "voetbal", "buitenland", "showbizz", "sport"][i % 6],
  kop: i % 7 === 0 ? "Verkeersinfarct door ingrijpende werkzaamheden aan de ringweg rond de stad zorgt voor uren vertraging voor alle forenzen" : `Kort nieuws nummer ${i} over de stad`,
  ai: `Dit is de eerste samenvattingszin van bericht ${i}. De tweede zin geeft iets meer uitleg over wat er gebeurd is.`,
  samenvatting: `Uitgebreidere samenvatting van bericht ${i}.`, punten: ["Het eerste kernpunt", "Het tweede kernpunt"], tijd: "12:30", t: nu - i * 60000, meer: `meer-${i}`,
  ...(i % 3 === 2 ? {} : { beeld: `https://images.cdn.nos.nl/image/${i}/1200x800.jpg` }),
  bronnen: [{ site: "NOS", href: `https://nos.nl/artikel/${i}` }, ...(i % 2 ? [{ site: "RTL Nieuws", href: `https://rtl.nl/nieuws/${i}` }, { site: "AD", href: `https://ad.nl/${i}` }] : [])],
}));
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#4a6fa5"/></svg>';

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (r) => r.abort());
  await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: new Date(nu).toISOString().slice(0, 10), gegenereerd: new Date(nu).toISOString(), dag_samenvatting: "Het nieuws van vandaag.", items, filmpjes: [], dumpert: [] } }));
});
const open = async (page, b, h, thema = "light", hash = "#/") => {
  await page.setViewportSize({ width: b, height: h });
  await page.emulateMedia({ colorScheme: thema, reducedMotion: "reduce" });
  await page.goto(hash);
  await expect(page.locator(".redactie .held")).toBeVisible();
};
const scrollNaar = async (page, y) => { await page.evaluate((y) => window.scrollTo(0, y), y); await page.waitForTimeout(250); };

// ---------- Fase 3: tokens ----------
test("tokens: spacing 4/8, radii, z-lagen en typografie staan als variabelen en worden toegepast", async ({ page }) => {
  await open(page, 1363, 936);
  const t = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement), v = (n) => cs.getPropertyValue(n).trim();
    const kaart = document.querySelector(".kaart:not(.rij)");
    return { sp: ["--sp1", "--sp2", "--sp3", "--sp4", "--sp5", "--sp6"].map(v), rad: ["--rad1", "--rad2", "--rad3", "--rad4"].map(v), z: ["--z-tabs", "--z-balk", "--z-nav", "--z-menu"].map(v), kaartRadius: getComputedStyle(kaart).borderTopLeftRadius, zTop: getComputedStyle(document.querySelector(".topbar")).zIndex, zTabs: getComputedStyle(document.querySelector(".nf-tabs")).zIndex, font: getComputedStyle(document.body).fontFamily };
  });
  expect(t.sp).toEqual(["4px", "8px", "12px", "16px", "24px", "32px"]);
  expect(t.rad).toEqual(["8px", "12px", "16px", "20px"]);
  expect(t.z).toEqual(["21", "22", "25", "40"]);
  expect(t.kaartRadius).toBe("20px"); // kaartradius ligt vast door tests/redesign-v3.test.ts (v3-ontwerp)
  expect(t.zTop).toBe("22");
  expect(t.zTabs).toBe("21");
  expect(t.font).toMatch(/^"?Inter/); // Inter blijft overal (besluit Joey 26-12)
});

for (const [b, h] of [[390, 844], [1363, 936]]) for (const thema of ["light", "dark"]) {
  test(`kleurcontrast WCAG AA op de voorpagina (${b}px ${thema})`, async ({ page }) => {
    await open(page, b, h, thema);
    const audit = await new AxeBuilder({ page }).withTags(["wcag2aa"]).options({ runOnly: ["color-contrast"] }).analyze();
    expect(audit.violations.map((v) => v.nodes.map((n) => n.html.slice(0, 80)))).toEqual([]);
  });
}

// ---------- Fase 4: kopbalk ----------
test("mobiel: compacte kopbalk, geen zoekknop bovenaan, zoeken via de onderste navigatie", async ({ page }) => {
  await open(page, 390, 844);
  const kop = await page.locator(".topbar").boundingBox();
  expect(kop.height).toBeLessThanOrEqual(53);
  // Fase 6: de kopknop is mobiel weg (display:none), dus ook niet via toetsenbord focusbaar; de onderste navigatie is de enige zoekingang
  expect(await page.locator(".zoek-knop").evaluate((e) => getComputedStyle(e).display)).toBe("none");
  // permanent zichtbare iconen in de kop: alleen de leesinstellingen
  expect(await page.locator(".topbar .iconbtn:visible, .topbar .tema:visible").count()).toBe(0);
  await page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true }).click();
  await expect(page.getByRole("searchbox", { name: "Zoek in het nieuws" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true })).toBeFocused(); // focus keert terug naar de zichtbare zoekingang
  // toetsenbordgebruiker bereikt geen onzichtbare kopknop meer
  await page.locator(".topbar a.brand").focus();
  for (let i = 0; i < 12; i++) { await page.keyboard.press("Tab"); expect(await page.evaluate(() => document.activeElement?.classList.contains("zoek-knop"))).toBe(false); }
});

test("desktop: zoekknop in de kop blijft zichtbaar", async ({ page }) => {
  await open(page, 1363, 936);
  await expect(page.getByRole("button", { name: "Zoeken", exact: true })).toBeVisible();
  expect(await page.locator(".zoek-knop").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
});

for (const [b, h] of [[390, 844], [1363, 936]]) test(`thematoggle in de leesinstellingen (${b}px): bereikbaar, voorkeur blijft na herladen`, async ({ page }) => {
  await open(page, b, h);
  await expect(page.locator(".topbar > .bar > .ctrls > .tema, .topbar .ctrls > .iconbtn.tema")).toHaveCount(0);
  await page.getByLabel("Leesinstellingen", { exact: true }).click();
  await page.getByRole("button", { name: "Schakel naar donkere modus" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => localStorage.getItem("nieuwsinkort-thema"))).toBe("dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByLabel("Leesinstellingen", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Schakel naar lichte modus" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".leesinstellingen")).not.toHaveAttribute("open", "");
});

test("mobiel: kopbalk verdwijnt bij omlaag scrollen, komt terug bij omhoog, zonder layout shift", async ({ page }) => {
  await open(page, 390, 844);
  const voor = await page.evaluate(() => ({ hoog: document.documentElement.scrollHeight, held: document.querySelector(".held").getBoundingClientRect().top + scrollY }));
  await scrollNaar(page, 400);
  await scrollNaar(page, 900);
  await expect(page.locator("html")).toHaveAttribute("data-balk", "weg");
  expect((await page.locator(".topbar").boundingBox()).y + (await page.locator(".topbar").boundingBox()).height).toBeLessThanOrEqual(1);
  // de rubriekbalk schuift mee naar boven en blijft bruikbaar
  expect((await page.locator(".nf-tabs").boundingBox()).y).toBeLessThanOrEqual(1);
  const midden = await page.evaluate(() => ({ hoog: document.documentElement.scrollHeight, held: document.querySelector(".held").getBoundingClientRect().top + scrollY }));
  expect(midden).toEqual(voor); // geen verschuiving van de inhoud
  await scrollNaar(page, 700);
  await expect(page.locator("html")).not.toHaveAttribute("data-balk", "weg");
  expect((await page.locator(".topbar").boundingBox()).y).toBeGreaterThanOrEqual(-1);
  await scrollNaar(page, 0);
  await expect(page.locator("html")).not.toHaveAttribute("data-balk", "weg");
});

test("mobiel: een open leesmenu houdt de kopbalk zichtbaar, focus in de kop brengt hem terug", async ({ page }) => {
  await open(page, 390, 844);
  await scrollNaar(page, 900);
  await scrollNaar(page, 1300);
  await expect(page.locator("html")).toHaveAttribute("data-balk", "weg");
  await page.locator(".leesinstellingen summary").focus();
  await expect(page.locator("html")).not.toHaveAttribute("data-balk", "weg");
});

test("desktop: kopbalk verdwijnt niet bij scrollen", async ({ page }) => {
  await open(page, 1363, 936);
  await scrollNaar(page, 900); await scrollNaar(page, 1600);
  expect((await page.locator(".topbar").boundingBox()).y).toBeGreaterThanOrEqual(0);
});

// ---------- Fase 4: rubriekbalk ----------
test("rubriekbalk: fade rechts bij meer rubrieken, actieve rubriek scrolt zichtbaar zonder paginasprong", async ({ page }) => {
  await open(page, 390, 844);
  const seg = page.locator(".tabs.horizontaal .seg:has(.seg-tabs)");
  await expect(seg).toHaveAttribute("data-r", "");
  await expect(seg).not.toHaveAttribute("data-l", "");
  expect(await page.locator(".seg-tabs").evaluate((e) => getComputedStyle(e).maskImage)).toContain("linear-gradient");
  await scrollNaar(page, 300);
  const y = await page.evaluate(() => scrollY);
  await page.getByRole("tab", { name: "Showbizz", exact: true }).click();
  await expect(page).toHaveURL(/#\/showbizz$/);
  await expect.poll(() => page.locator(".seg-tabs").evaluate((e) => e.scrollLeft)).toBeGreaterThan(100);
  await expect(seg).toHaveAttribute("data-l", "");
  const binnen = await page.evaluate(() => { const r = document.querySelector('.seg-tabs'); const t = r.querySelector('[aria-selected="true"]'); const a = r.getBoundingClientRect(), b = t.getBoundingClientRect(); return b.left >= a.left - 1 && b.right <= a.right + 1; });
  expect(binnen).toBe(true);
  expect(Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThanOrEqual(1200); // rubriekwissel begint bovenaan (PR 1), maar nooit een sprong naar beneden
});

test("rubriekbalk: een directe link naar een late rubriek toont die rubriek in beeld", async ({ page }) => {
  await open(page, 390, 844, "light", "#/");
  await page.goto("#/sport");
  await expect(page.getByRole("tab", { name: "Sport", exact: true })).toHaveAttribute("aria-selected", "true");
  const binnen = await page.evaluate(() => { const r = document.querySelector(".seg-tabs"); const b = r.querySelector('[aria-selected="true"]').getBoundingClientRect(), a = r.getBoundingClientRect(); return b.left >= a.left - 1 && b.right <= a.right + 1; });
  expect(binnen).toBe(true);
});

// ---------- Fase 4: ritme in drie niveaus ----------
for (const [b, h] of [[390, 844], [1363, 936]]) test(`feed in drie niveaus: hero, middelgrote kaarten en compacte regels (${b}px)`, async ({ page }) => {
  await open(page, b, h);
  const m = await page.evaluate(() => {
    const zicht = (e) => e.getBoundingClientRect().height > 0;
    const medium = [...document.querySelectorAll(".redactie-raster > .verhaal.kaart:not(.rij)")].filter(zicht);
    const rijen = [...document.querySelectorAll(".redactie-raster > .rij")].filter(zicht);
    const hoog = (l) => l.map((e) => e.getBoundingClientRect().height), mediaan = (l) => hoog(l).sort((a, b) => a - b)[Math.floor(l.length / 2)];
    return { medium: medium.length, rijen: rijen.length, hMed: mediaan(medium), hRij: mediaan(rijen), somRij: rijen.some((r) => r.querySelector(".verhaal-som")), somMed: medium.every((r) => r.querySelector(".verhaal-som")), held: document.querySelector(".held").getBoundingClientRect().height };
  });
  expect(m.medium).toBe(3);
  expect(m.rijen).toBeGreaterThan(10);
  expect(m.somRij).toBe(false); // niveau 3: geen samenvatting, wel meer berichten per scherm
  expect(m.somMed).toBe(true);
  expect(m.hRij).toBeLessThan(m.hMed * 0.6);
  expect(m.held).toBeGreaterThan(m.hMed * 0.9);
});

for (const [b, h] of [[390, 844], [1363, 936]]) test(`fallback zonder afbeelding is verzorgd (${b}px)`, async ({ page }) => {
  await open(page, b, h);
  const m = await page.evaluate(() => {
    const k = [...document.querySelectorAll(".redactie-raster > .verhaal.kaart.geenbeeld:not(.rij)")].find((e) => e.getBoundingClientRect().height > 0);
    const r = [...document.querySelectorAll(".redactie-raster > .rij.geenbeeld")].find((e) => e.getBoundingClientRect().height > 0);
    const balk = k && getComputedStyle(k.querySelector(".verhaal-tekst"), "::before");
    const tek = r?.querySelector(".verhaal-tekst").getBoundingClientRect(), rb = r?.getBoundingClientRect();
    return { kaart: !!k, accent: balk?.content, hoogte: balk?.height, rij: !!r, rijBreedte: tek && rb ? tek.width / rb.width : 0, rijImg: !!r?.querySelector(".row-img"), titel: k?.querySelector("h2").getBoundingClientRect().width / k?.getBoundingClientRect().width };
  });
  expect(m.kaart).toBe(true);
  expect(m.accent).toBe('""');
  expect(m.hoogte).toBe("3px");
  expect(m.rij).toBe(true);
  expect(m.rijImg).toBe(false);
  expect(m.rijBreedte).toBeGreaterThan(0.95); // tekst gebruikt de volle breedte, geen scheve lege thumbnailplek
});

test("Snel bijgepraat: aanklikbare regels, tijd, laatste update en onderscheid belangrijk/recent", async ({ page }) => {
  await open(page, 390, 844);
  const snel = page.getByRole("region", { name: "Snel bijgepraat" });
  await expect(snel.locator("li")).toHaveCount(4);
  await expect(snel.locator("header span")).toContainText("Stand");
  expect(await snel.locator("li button").first().evaluate((e) => e.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  expect(await snel.locator("li small").count()).toBeGreaterThan(0); // alleen berichten met 3+ bronnen krijgen de markering
  expect(await snel.locator("li").evaluateAll((l) => l.some((e) => !e.querySelector("small")))).toBe(true);
  await snel.locator("li button").first().click();
  await expect(page.locator(".detail")).toBeVisible();
});

// ---------- Desktop en alle breedtes ----------
for (const [b, h] of BREEDTES) for (const thema of ["light", "dark"]) test(`geen horizontale overflow, geen overlap, kolommen in balans (${b}px ${thema})`, async ({ page }) => {
  await open(page, b, h, thema);
  const m = await page.evaluate(() => {
    const r = (s) => document.querySelector(s)?.getBoundingClientRect();
    const held = r(".held"), bes = document.querySelector(".besproken"), br = bes && getComputedStyle(bes).display !== "none" ? bes.getBoundingClientRect() : null;
    return { overflow: document.documentElement.scrollWidth - innerWidth, held, bes: br, breedte: r(".redactie").width, zweef: getComputedStyle(document.querySelector(".zweef")).display, titelBuiten: [...document.querySelectorAll(".verhaal h2")].filter((e) => e.getBoundingClientRect().height > 0).filter((e) => e.scrollWidth > e.clientWidth + 1).length };
  });
  expect(m.overflow).toBeLessThanOrEqual(0);
  expect(m.breedte).toBeLessThanOrEqual(1312 + 1);
  expect(m.titelBuiten).toBe(0);
  if (b >= 1024) { // hero links, Meest besproken rechts, ongeveer even hoog
    expect(m.bes).not.toBeNull();
    expect(m.held.right).toBeLessThanOrEqual(m.bes.left);
    expect(Math.abs(m.held.height - m.bes.height)).toBeLessThan(120);
  }
});

// ---------- Onderste navigatie ----------
test("onderste navigatie: glas, safe-area, actieve staat en geen overlap met de laatste inhoud", async ({ page }) => {
  await open(page, 390, 844);
  const nav = page.locator(".zweef");
  const s = await nav.evaluate((e) => { const c = getComputedStyle(e); return { blur: c.backdropFilter || c.webkitBackdropFilter, bottom: c.bottom, z: c.zIndex, pos: c.position }; });
  expect(s.blur).toContain("blur");
  expect(parseFloat(s.bottom)).toBeGreaterThanOrEqual(12);
  expect(s).toMatchObject({ z: "25", pos: "fixed" });
  await expect(nav.getByRole("button", { name: "Vandaag" })).toHaveAttribute("aria-current", "page");
  for (const knop of await nav.getByRole("button").all()) expect((await knop.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await scrollNaar(page, 1e6); await scrollNaar(page, 1e6);
  const eind = await page.evaluate(() => ({ voet: [...document.querySelectorAll(".redactie > *:last-child, .foot")].map((e) => e.getBoundingClientRect().bottom).filter(Boolean).pop(), nav: document.querySelector(".zweef").getBoundingClientRect().top }));
  expect(eind.voet).toBeLessThanOrEqual(eind.nav + 1);
});

test("reduced motion: kopbalk en navigatie bewegen zonder animatie", async ({ page }) => {
  await open(page, 390, 844);
  await scrollNaar(page, 900); await scrollNaar(page, 1300);
  expect(await page.locator(".topbar").evaluate((e) => getComputedStyle(e).transitionDuration)).toMatch(/^0\.00?1?s$|^1e-05s$|^0s$/);
  expect(await page.locator(".zweef button").first().evaluate((e) => parseFloat(getComputedStyle(e).transitionDuration))).toBeLessThan(0.01);
});

test("rubriekbalk: na verkleinen van desktop naar mobiel blijft de actieve rubriek (Sport) in beeld, zonder paginasprong", async ({ page }) => {
  await open(page, 1363, 936, "light", "#/sport");
  await expect(page.getByRole("tab", { name: "Sport", exact: true })).toHaveAttribute("aria-selected", "true");
  await scrollNaar(page, 300);
  const y = await page.evaluate(() => scrollY);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".tabs.horizontaal")).toBeVisible();
  await expect.poll(() => page.evaluate(() => { const r = document.querySelector(".seg-tabs"); const b = r.querySelector('[aria-selected="true"]').getBoundingClientRect(), a = r.getBoundingClientRect(); return b.left >= a.left - 1 && b.right <= a.right + 1; })).toBe(true);
  expect(Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThanOrEqual(400);
  // en weer terug: geen fouten, tab blijft geselecteerd
  await page.setViewportSize({ width: 1363, height: 936 });
  await expect(page.getByRole("tab", { name: "Sport", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("zoekformulier is gestileerd bij vroeg openen, ook zonder uitgesteld.css", async ({ page }) => {
  await page.route((u) => /uitgesteld/.test(u), (route) => route.abort("failed")); // nooit geladen: alleen de kritieke CSS telt
  await open(page, 390, 844);
  await page.getByRole("navigation", { name: "Hoofdnavigatie" }).getByRole("button", { name: "Zoek", exact: true }).click();
  const veld = page.getByRole("searchbox", { name: "Zoek in het nieuws" });
  await expect(veld).toBeVisible();
  const s = await page.evaluate(() => {
    const f = getComputedStyle(document.querySelector(".zoek-formulier")), i = getComputedStyle(document.querySelector(".zoek-invoer"));
    const st = document.querySelector(".zoek-status"), sb = st ? st.getBoundingClientRect() : null;
    return { pos: f.position, disp: f.display, pad: f.paddingTop, rand: i.borderTopWidth, radius: i.borderTopLeftRadius, font: i.fontSize, status: sb ? [sb.width, sb.height] : null };
  });
  expect(s.pos).toBe("absolute");
  expect(s.disp).toBe("flex");
  expect(s.pad).toBe("10px");
  expect(s.rand).toBe("1px");
  expect(s.radius).toBe("8px");
  expect(s.font).toBe("16px");
  if (s.status) expect(s.status).toEqual([1, 1]);
});
