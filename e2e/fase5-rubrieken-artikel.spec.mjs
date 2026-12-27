// Fase 5 (#2612): Rubrieken-ontdekkingspagina (#/rubrieken) en artikelpagina met contextbewuste bronbalk. Mocks zonder netwerk of AI.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const nu = Date.now();
const BREEDTES = [[320, 640], [375, 667], [390, 844], [430, 932], [768, 1024], [1024, 768], [1280, 800], [1363, 936], [1440, 900], [1920, 1080]];
const CATS = ["nl", "tech", "voetbal", "buitenland", "showbizz", "sport", "f1"];
const TEL = Object.fromEntries(CATS.map((c) => [c, 0]));
const items = Array.from({ length: 30 }, (_, i) => {
  const cat = CATS[i % CATS.length]; TEL[cat]++;
  return {
    id: i.toString(16).padStart(8, "0"), cat,
    kop: i === 0 ? "Verkeersinfarct door ingrijpende werkzaamheden aan de ringweg rond de stad zorgt voor uren vertraging voor alle forenzen" : `Kort nieuws nummer ${i} over de stad`,
    ai: "Dit is de eerste samenvattingszin van het bericht, die genoeg tekst bevat om op meerdere regels te lopen en zo de regellengte te kunnen meten. De tweede zin geeft iets meer uitleg over wat er gebeurd is.",
    samenvatting: "Dit is een lange alinea met uitgebreidere uitleg over het bericht, bedoeld om de regellengte op desktop te meten. Ze bevat voldoende woorden om meerdere regels te vullen, zodat de eerste regel een representatieve lengte heeft en niet afgebroken wordt door een korte tekst.",
    punten: ["Het eerste kernpunt", "Het tweede kernpunt"], tijd: "12:30", t: nu - i * 60000, meer: `meer-${i}`,
    beeld: `https://images.cdn.nos.nl/image/${i}/1200x800.jpg`,
    bronnen: i % 2 ? [{ site: "NOS", href: `https://nos.nl/artikel/${i}` }, { site: "RTL Nieuws", href: `https://rtl.nl/nieuws/${i}` }, { site: "AD", href: `https://ad.nl/${i}` }] : [{ site: "NOS", href: `https://nos.nl/artikel/${i}` }],
  };
});
const EEN = items.find((i) => i.bronnen.length === 1), MEER = items.find((i) => i.bronnen.length === 3);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#4a6fa5"/></svg>';
const video = (n) => ({ t: nu - n * 60000, titel: `Video ${n}`, ai: "Korte uitleg bij de video.", populariteit: "1k views", tijd: "10:00", bron: "NOS", href: `https://nos.nl/v/${n}`, thumb: `https://images.cdn.nos.nl/image/v${n}/640x360.jpg` });

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (r) => r.abort());
  await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await page.route("**/meer?k=*", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("**/data.json", (r) => r.fulfill({ json: { datum: new Date(nu).toISOString().slice(0, 10), gegenereerd: new Date(nu).toISOString(), dag_samenvatting: "Het nieuws van vandaag.", items, filmpjes: [video(1), video(2)], dumpert: [video(3)] } }));
});
const zet = async (page, b, h, thema = "light") => { await page.setViewportSize({ width: b, height: h }); await page.emulateMedia({ colorScheme: thema, reducedMotion: "reduce" }); };
const rubrieken = async (page, b = 390, h = 844, thema = "light") => { await zet(page, b, h, thema); await page.goto("/#/rubrieken"); await expect(page.locator(".rub-pagina")).toBeVisible(); };
const artikel = async (page, item, b = 390, h = 844, thema = "light") => { await zet(page, b, h, thema); await page.goto(`/#/bericht/${item.id}`); await expect(page.locator(".detail h1")).toBeVisible(); await expect(page.locator(".bronnen-balk")).toBeVisible(); };
const geenOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

// ---------- Rubrieken ----------
test("deeplink #/rubrieken: pagina met drie tabs, zonder horizontale categorieënbalk en zonder Home-regel", async ({ page }) => {
  await rubrieken(page);
  await expect(page.getByRole("heading", { name: "Jouw rubrieken", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveText([/Mijn rubrieken/, /Alle rubrieken/, /Favorieten/]);
  await expect(page.locator(".nf-tabs, .seg-tabs")).toHaveCount(0);
  await expect(page.locator(".rub-pagina").getByText("Home", { exact: true })).toHaveCount(0);
  await expect(page.locator(".rub-link[href='#/']")).toHaveCount(0);
  await expect(page).toHaveTitle(/Rubrieken/);
});

test("aantallen komen uit de data, zonder emoji en met lijniconen in SVG", async ({ page }) => {
  await rubrieken(page);
  for (const [cat, n] of Object.entries(TEL)) {
    const rij = page.locator(`.rub-rij[data-rub="${cat}"]`);
    await expect(rij.locator(".rub-aantal")).toHaveText(new RegExp(`^${n} ${n === 1 ? "bericht" : "berichten"}$`));
    await expect(rij.locator(".rub-pict svg")).toBeVisible();
  }
  await expect(page.locator('.rub-rij[data-rub="filmpjes"] .rub-aantal')).toHaveText("2 video's");
  await expect(page.locator('.rub-rij[data-rub="dumpert"] .rub-aantal')).toHaveText("1 video");
  await expect(page.locator('.rub-rij[data-rub="politiek"]')).toHaveCount(0); // geen berichten: geen verzonnen rij
  const tekst = await page.locator(".rub-pagina").innerText();
  expect(tekst).not.toMatch(/\p{Extended_Pictographic}/u);
});

test("geen ongestileerde flits bij een deeplink: de stijlen zijn er zodra de pagina in de DOM komt", async ({ page }) => {
  await zet(page, 390, 844);
  await page.addInitScript(() => {
    window.__eerste = {};
    new MutationObserver(() => {
      for (const [sel, eig] of [[".rub-pagina", "display"], [".rub-seg", "display"], [".bronnen-balk", "position"], [".d-kort", "borderLeftWidth"]]) {
        const el = document.querySelector(sel);
        if (el && !(sel in window.__eerste)) window.__eerste[sel] = getComputedStyle(el)[eig];
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/#/rubrieken");
  await expect(page.locator(".rub-seg")).toBeVisible();
  expect(await page.evaluate(() => window.__eerste)).toMatchObject({ ".rub-pagina": "flex", ".rub-seg": "flex" });
  await page.goto("about:blank");
  await page.goto(`/#/bericht/${MEER.id}`);
  await expect(page.locator(".bronnen-balk")).toBeVisible();
  expect(await page.evaluate(() => window.__eerste)).toMatchObject({ ".bronnen-balk": "fixed", ".d-kort": "3px" });
});

test("deeplinks met mislukte uitgestelde CSS: pagina blijft zichtbaar en gestileerd (noodstijl)", async ({ page }) => {
  await zet(page, 390, 844);
  await page.route(/uitgesteld[^/]*\.css/, (r) => r.abort());
  await page.goto("/#/rubrieken");
  await expect(page.locator(".rub-seg")).toBeVisible();
  await expect(page.locator(".rub-rij").first()).toBeVisible();
  expect(await page.locator(".rub-pagina").evaluate((e) => getComputedStyle(e).display)).toBe("flex");
  expect(await page.locator("style[data-noodstijl]").count()).toBe(1);
  await page.goto("about:blank");
  await page.goto(`/#/bericht/${MEER.id}`);
  await expect(page.locator(".detail h1")).toBeVisible();
  await expect(page.locator(".bronnen-balk")).toBeVisible();
  expect(await page.locator(".bronnen-balk").evaluate((e) => getComputedStyle(e).position)).toBe("fixed");
  await expect(page.locator(".bronnen-balk").getByRole("button", { name: "Vergelijk bronnen" })).toBeVisible();
  expect(await geenOverflow(page)).toBe(true);
});

test("voorpagina, idle-CSS-fout, daarna navigatie naar Rubrieken en artikel: blijft gestileerd", async ({ page }) => {
  await zet(page, 390, 844);
  await page.route(/uitgesteld[^/]*\.css/, (r) => r.abort());
  await page.goto("/");
  await expect(page.locator(".nf-kaart, article").first()).toBeVisible();
  await page.waitForLoadState("load");
  await page.waitForTimeout(2500); // idle-pad in main.tsx (timeout 1500 ms) heeft de mislukte import dan gedaan
  await page.evaluate(() => { location.hash = "#/rubrieken"; });
  await expect(page.locator(".rub-seg")).toBeVisible();
  expect(await page.locator(".rub-pagina").evaluate((e) => getComputedStyle(e).display)).toBe("flex");
  expect(await page.locator("style[data-noodstijl]").count()).toBe(1);
  await page.evaluate((id) => { location.hash = `#/bericht/${id}`; }, MEER.id);
  await expect(page.locator(".detail h1")).toBeVisible();
  await expect(page.locator(".bronnen-balk")).toBeVisible();
  expect(await page.locator(".bronnen-balk").evaluate((e) => getComputedStyle(e).position)).toBe("fixed");
  expect(await page.locator("style[data-noodstijl]").count()).toBe(1);
});

test("herordenen bewaart de volledige opgeslagen volgorde, ook van tijdelijk lege rubrieken", async ({ page }) => {
  await zet(page, 390, 844);
  await page.addInitScript(() => { if (!localStorage.getItem("nieuwsinkort-rubrieken")) localStorage.setItem("nieuwsinkort-rubrieken", JSON.stringify({ volgorde: ["nl", "politiek", "tech", "haarlem"], fav: [] })); });
  await page.goto("/#/rubrieken");
  await expect(page.locator(".rub-rij").first()).toBeVisible();
  await expect(page.locator('.rub-rij[data-rub="politiek"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Volgorde aanpassen" }).click();
  await page.locator('[data-rub="tech"] .rub-omhoog').click();
  const opgeslagen = await page.evaluate(() => JSON.parse(localStorage.getItem("nieuwsinkort-rubrieken")).volgorde);
  expect(opgeslagen.slice(0, 4)).toEqual(["tech", "politiek", "nl", "haarlem"]);
});

test("favorieten: ster zet vast, blijft na herladen en staat onder Favorieten; leeg-staat zonder favorieten", async ({ page }) => {
  await rubrieken(page);
  await page.getByRole("tab", { name: "Favorieten" }).click();
  await expect(page.getByText("Nog geen favorieten")).toBeVisible();
  await page.getByRole("tab", { name: "Mijn rubrieken" }).click();
  const ster = page.getByRole("button", { name: "Sport als favoriet" });
  await expect(ster).toHaveAttribute("aria-pressed", "false");
  await ster.click();
  await expect(ster).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("button", { name: "Sport als favoriet" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("tab", { name: /Favorieten/ }).click();
  await expect(page.locator(".rub-rij")).toHaveCount(1);
  await expect(page.locator(".rub-rij .rub-naam")).toHaveText("Sport");
});

test("volgorde aanpassen met knoppen en toetsenbord blijft bewaard; eerste/laatste kunnen niet voorbij de rand", async ({ page }) => {
  await rubrieken(page);
  const namen = () => page.locator(".rub-rij .rub-naam").allInnerTexts();
  const eerst = await namen();
  await page.getByRole("button", { name: "Volgorde aanpassen" }).click();
  await expect(page.getByRole("button", { name: `${eerst[0]} omhoog verplaatsen` })).toBeDisabled();
  await expect(page.getByRole("button", { name: `${eerst.at(-1)} omlaag verplaatsen` })).toBeDisabled();
  await page.getByRole("button", { name: `${eerst[1]} omhoog verplaatsen` }).click();
  expect((await namen()).slice(0, 2)).toEqual([eerst[1], eerst[0]]);
  await expect(page.getByRole("status").filter({ hasText: "staat nu op plaats 1" })).toHaveCount(1);
  // Wacht op de uiteindelijke focus van de verplaatsing hierboven (uitgestelde rAF in rubrieken.tsx): eerst daarna verder, anders kan die de volgende focus stelen.
  await expect(page.locator(`.rub-rij[data-rub]`).first().locator(".rub-ster")).toBeFocused();
  // Alt+pijl op een rij werkt ook zonder aanpassen-modus
  await page.locator(".rub-rij").nth(2).locator(".rub-link").focus();
  await expect(page.locator(".rub-rij").nth(2).locator(".rub-link")).toBeFocused();
  await page.keyboard.press("Alt+ArrowUp");
  expect((await namen()).slice(0, 3)).toEqual([eerst[1], eerst[2], eerst[0]]);
  const na = await namen();
  await page.reload();
  await expect(page.locator(".rub-rij").first()).toBeVisible();
  expect(await namen()).toEqual(na);
});

test("alle rubrieken: gegroepeerd met koppen; tabs bedienbaar met pijltjes; rubriek openen toont de rubriek", async ({ page }) => {
  await rubrieken(page);
  await page.getByRole("tab", { name: "Mijn rubrieken" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Alle rubrieken" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Nieuws", level: 2 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sport en auto", level: 2 })).toBeVisible();
  await page.locator('.rub-kaart[data-rub="voetbal"] .rub-link').click();
  await expect(page).toHaveURL(/#\/voetbal$/);
  await expect(page.getByRole("heading", { name: "Voetbal", level: 1 })).toBeAttached();
  await expect(page.locator(".rub-pagina")).toHaveCount(0);
  await expect(page.locator(".nf-tabs")).toBeVisible();
});

test("'nieuw' verschijnt pas na een eerder bezoek en telt alleen echt nieuwere berichten", async ({ page }) => {
  await zet(page, 390, 844);
  await page.addInitScript((t) => { if (!localStorage.getItem("nieuwsinkort-rubrieken-gezien")) localStorage.setItem("nieuwsinkort-rubrieken-gezien", JSON.stringify({ nl: t - 5 * 60000 })); }, nu);
  await page.goto("/#/rubrieken");
  const verwacht = items.filter((i) => i.cat === "nl" && i.t > nu - 5 * 60000).length;
  await expect(page.locator('.rub-rij[data-rub="nl"] .rub-nieuw')).toHaveText(`${verwacht} nieuw`);
  await expect(page.locator('.rub-rij[data-rub="tech"] .rub-nieuw')).toHaveCount(0);
});

test("kapotte opgeslagen voorkeuren breken de pagina niet", async ({ page }) => {
  await zet(page, 390, 844);
  await page.addInitScript(() => { localStorage.setItem("nieuwsinkort-rubrieken", "{kapot"); localStorage.setItem("nieuwsinkort-rubrieken-gezien", "[1"); });
  await page.goto("/#/rubrieken");
  await expect(page.locator(".rub-rij")).not.toHaveCount(0);
});

test("route en onderste navigatie: Rubrieken zet #/rubrieken, terug en Vandaag keren terug naar de voorpagina", async ({ page }) => {
  await zet(page, 390, 844);
  await page.goto("/#/");
  await expect(page.locator(".redactie .held")).toBeVisible();
  await page.locator(".zweef").getByRole("button", { name: "Rubrieken", exact: true }).click();
  await expect(page).toHaveURL(/#\/rubrieken$/);
  await expect(page.locator(".rub-pagina")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".redactie .held")).toBeVisible();
  await page.goForward();
  await expect(page.locator(".rub-pagina")).toBeVisible();
  await page.locator(".zweef").getByRole("button", { name: "Vandaag", exact: true }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator(".redactie .held")).toBeVisible();
});

test("desktop: geen onderste navigatie, wel een link naar alle rubrieken", async ({ page }) => {
  await zet(page, 1363, 936);
  await page.goto("/#/");
  await expect(page.locator(".redactie .held")).toBeVisible();
  await page.getByRole("link", { name: "Alle rubrieken" }).click();
  await expect(page.locator(".rub-pagina")).toBeVisible();
  await expect(page.locator(".nf-tabs")).toHaveCount(0);
});

// ---------- Artikelpagina en bronbalk ----------
test("één bron: naam van de bron, 'Lees origineel' met extern-linkicoon, geen vergelijkoptie", async ({ page }) => {
  await artikel(page, EEN);
  const balk = page.locator(".bronnen-balk");
  await expect(balk.locator(".bb-tekst")).toContainText("NOS");
  const link = balk.getByRole("link", { name: /Lees origineel/ });
  await expect(link).toHaveAttribute("href", EEN.bronnen[0].href);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(link.locator("svg")).toBeVisible();
  await expect(page.getByRole("button", { name: /Vergelijk/ })).toHaveCount(0);
  await expect(balk.getByRole("button", { name: "Deel dit bericht" })).toBeVisible();
});

test("meerdere bronnen: aantal bronnen, 'Vergelijk bronnen' scrollt naar de vergelijking en geeft die focus", async ({ page }) => {
  await artikel(page, MEER);
  const balk = page.locator(".bronnen-balk");
  await expect(balk.locator(".bb-tekst strong")).toHaveText("3 bronnen");
  await expect(balk.getByRole("link", { name: /Lees origineel/ })).toHaveCount(0);
  await balk.getByRole("button", { name: "Vergelijk bronnen" }).click();
  await expect(page.locator("#artikel-bronnen")).toBeFocused();
  const doos = await page.locator("#artikel-bronnen h2").boundingBox();
  const kop = await page.locator(".topbar").boundingBox();
  expect(doos.y).toBeGreaterThanOrEqual(kop.y + kop.height - 1); // niet onder de kopbalk
  await expect(page.getByRole("heading", { name: "Bronnen vergelijken" })).toBeVisible();
});

test("er is maar één deelknop en die zit in de bronbalk", async ({ page }) => {
  await artikel(page, MEER);
  await expect(page.locator(".deel-knop")).toHaveCount(1);
  await expect(page.locator(".bronnen-balk .deel-knop")).toHaveCount(1);
  expect(await page.locator(".deel-knop").evaluate((e) => getComputedStyle(e).position)).toBe("static");
  const b = await page.locator(".deel-knop").boundingBox();
  expect(b.width).toBeGreaterThanOrEqual(44);
  expect(b.height).toBeGreaterThanOrEqual(44);
});

test("bronbalk verdwijnt bij omlaag scrollen en komt terug bij omhoog; bovenaan en onderaan altijd zichtbaar", async ({ page }) => {
  await artikel(page, MEER, 390, 844);
  const balk = page.locator(".bronnen-balk");
  const zichtbaar = () => balk.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top < window.innerHeight - 4 && getComputedStyle(e).opacity !== "0"; });
  expect(await zichtbaar()).toBe(true);
  for (const y of [200, 400, 600]) { await page.evaluate((y) => window.scrollTo(0, y), y); await page.waitForTimeout(120); }
  await expect.poll(zichtbaar).toBe(false);
  await page.evaluate(() => window.scrollBy(0, -120)); await page.waitForTimeout(120);
  await expect.poll(zichtbaar).toBe(true);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(zichtbaar).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await zichtbaar()).toBe(true);
});

test("toetsenbordfocus in de verborgen bronbalk haalt hem terug", async ({ page }) => {
  await artikel(page, EEN, 390, 844);
  for (const y of [200, 400, 600]) { await page.evaluate((y) => window.scrollTo(0, y), y); await page.waitForTimeout(100); }
  await expect(page.locator(".bronnen-balk[data-weg]")).toHaveCount(1);
  await page.locator(".bronnen-balk .bb-actie").focus();
  await expect(page.locator(".bronnen-balk[data-weg]")).toHaveCount(0);
});

test("balk volgt de safe-area (bottom = max(12px, inset)) en dekt onderaan de laatste inhoud niet af", async ({ page }) => {
  await artikel(page, MEER, 390, 844);
  expect(await page.locator(".bronnen-balk").evaluate((e) => getComputedStyle(e).bottom)).toBe("12px");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const balk = document.querySelector(".bronnen-balk").getBoundingClientRect();
    const laatste = [...document.querySelectorAll(".foot, .detail")].map((e) => e.getBoundingClientRect()).sort((a, b) => b.bottom - a.bottom)[0];
    const inhoud = [...document.querySelectorAll(".detail a, .detail p, .foot *")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().height > 0).map((e) => e.getBoundingClientRect().bottom);
    return { balkTop: balk.top, inhoudBottom: Math.max(...inhoud), laatste: laatste.bottom };
  });
  expect(r.inhoudBottom).toBeLessThanOrEqual(r.balkTop + 1);
});

test("desktop: leesregel van 60 tot 75 tekens", async ({ page }) => {
  await artikel(page, EEN, 1363, 936);
  const tekens = await page.evaluate(() => {
    const p = document.querySelector(".d-body p");
    const node = p.firstChild, tekst = node.textContent, rng = document.createRange();
    let top0 = null, n = 0;
    for (; n < tekst.length; n++) { rng.setStart(node, n); rng.setEnd(node, n + 1); const t = rng.getClientRects()[0]?.top; if (t === undefined) continue; if (top0 === null) top0 = t; else if (t > top0 + 4) break; }
    return tekst.slice(0, n).trim().length;
  });
  expect(tekens).toBeGreaterThanOrEqual(60);
  expect(tekens).toBeLessThanOrEqual(75);
});

test("artikelkop op mobiel 36-40px en weinig ruimte tussen terugknop, metadata en titel", async ({ page }) => {
  await artikel(page, EEN, 390, 844);
  const m = await page.evaluate(() => ({ fs: parseFloat(getComputedStyle(document.querySelector(".d-title")).fontSize), rug: document.querySelector(".back").getBoundingClientRect(), meta: document.querySelector(".d-head .meta").getBoundingClientRect(), titel: document.querySelector(".d-title").getBoundingClientRect() }));
  expect(m.fs).toBeGreaterThanOrEqual(36);
  expect(m.fs).toBeLessThanOrEqual(40);
  expect(m.meta.top - m.rug.bottom).toBeLessThanOrEqual(24);
  expect(m.titel.top - m.meta.bottom).toBeLessThanOrEqual(16);
});

// ---------- Alle viewports, licht en donker ----------
for (const [b, h] of BREEDTES) for (const thema of ["light", "dark"]) {
  test(`rubrieken ${b}px ${thema}: geen overflow, aanraakdoelen ≥44px, tekst niet afgebroken`, async ({ page }) => {
    await rubrieken(page, b, h, thema);
    expect(await geenOverflow(page)).toBe(true);
    await page.getByRole("button", { name: "Volgorde aanpassen" }).click();
    const klein = await page.evaluate(() => [...document.querySelectorAll(".rub-pagina button, .rub-pagina a")].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [e.getAttribute("aria-label") || e.textContent.trim(), Math.round(r.width), Math.round(r.height)]; }).filter(([, w, hh]) => hh < 44 || w < 44));
    expect(klein).toEqual([]);
    const afgekapt = await page.evaluate(() => [...document.querySelectorAll(".rub-naam, .rub-aantal, .rub-seg button")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
    expect(afgekapt).toEqual([]);
    await page.getByRole("tab", { name: "Alle rubrieken" }).click();
    expect(await geenOverflow(page)).toBe(true);
  });
  for (const [naam, kies] of [["één bron", () => EEN], ["meerdere bronnen", () => MEER]]) {
    test(`artikel (${naam}) ${b}px ${thema}: geen overflow, balk binnen beeld en zonder overlap met de kop`, async ({ page }) => {
      await artikel(page, kies(), b, h, thema);
      expect(await geenOverflow(page)).toBe(true);
      const r = await page.evaluate(() => { const e = document.querySelector(".bronnen-balk").getBoundingClientRect(); return { l: e.left, r: e.right, b: e.bottom, w: innerWidth, h: innerHeight }; });
      expect(r.l).toBeGreaterThanOrEqual(0); expect(r.r).toBeLessThanOrEqual(r.w + 1); expect(r.b).toBeLessThanOrEqual(r.h);
      const knoppen = await page.evaluate(() => [...document.querySelectorAll(".bronnen-balk a, .bronnen-balk button")].map((e) => Math.round(e.getBoundingClientRect().height)));
      for (const k of knoppen) expect(k).toBeGreaterThanOrEqual(44);
      const afgekapt = await page.evaluate(() => [...document.querySelectorAll(".d-title, .d-lead, .d-body p, .points li")].filter((e) => e.scrollWidth > e.clientWidth + 1).length);
      expect(afgekapt).toBe(0);
    });
  }
}

for (const [b, h] of [[390, 844], [1363, 936]]) for (const thema of ["light", "dark"]) {
  test(`kleurcontrast WCAG AA: rubrieken en artikel (${b}px ${thema})`, async ({ page }) => {
    await rubrieken(page, b, h, thema);
    await page.getByRole("tab", { name: "Alle rubrieken" }).click();
    for (const tab of ["Mijn rubrieken", "Alle rubrieken"]) {
      await page.getByRole("tab", { name: tab }).click();
      const audit = await new AxeBuilder({ page }).withTags(["wcag2aa"]).analyze();
      expect(audit.violations.map((v) => [v.id, v.nodes.map((n) => n.html.slice(0, 80))])).toEqual([]);
    }
    for (const item of [EEN, MEER]) {
      await page.goto("about:blank");
      await artikel(page, item, b, h, thema);
      const audit = await new AxeBuilder({ page }).withTags(["wcag2aa"]).analyze();
      expect(audit.violations.map((v) => [v.id, v.nodes.map((n) => n.html.slice(0, 80))])).toEqual([]);
    }
  });
}

test("scrollherstel blijft: terug uit een artikel zet de voorpagina weer op dezelfde plek", async ({ page }) => {
  await zet(page, 390, 844);
  await page.goto("/#/");
  await expect(page.locator(".redactie .held")).toBeVisible();
  const link = page.locator(".redactie .rij .verhaal-link").first();
  await link.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(300);
  await link.click();
  await expect(page.locator(".bronnen-balk")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".redactie .held")).toBeVisible();
  await expect.poll(() => page.evaluate((y0) => Math.abs(window.scrollY - y0), y)).toBeLessThan(40);
});
