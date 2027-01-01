// Fase 5 (#2612): Rubrieken-ontdekkingspagina (#/rubrieken) en artikelpagina met contextbewuste bronbalk. Mocks zonder netwerk of AI.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const nu = Date.now();
// Gereduceerde layoutmatrix (#2712): fase678 is de hoofdaudit; hier alleen rubrieken- en artikelpagina op vijf breedtes licht plus 390/1363 donker.
const LAYOUT = [[320, 640, "light"], [390, 844, "light"], [768, 1024, "light"], [1363, 936, "light"], [1920, 1080, "light"], [390, 844, "dark"], [1363, 936, "dark"]];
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
// Thema via de opgeslagen keuze: sinds #2812 volgt de site de OS-voorkeur niet meer (standaard licht).
const zet = async (page, b, h, thema = "light") => { await page.setViewportSize({ width: b, height: h }); await page.emulateMedia({ colorScheme: thema, reducedMotion: "reduce" }); await page.addInitScript((t) => { if (localStorage.getItem("nieuwsinkort-thema") === null) localStorage.setItem("nieuwsinkort-thema", t); }, thema); };
const themaOk = (page, thema) => expect(page.locator("html")).toHaveAttribute("data-theme", thema);
const rubrieken = async (page, b = 390, h = 844, thema = "light") => { await zet(page, b, h, thema); await page.goto("/#/rubrieken"); await expect(page.locator(".rub-pagina")).toBeVisible(); await themaOk(page, thema); };
const artikel = async (page, item, b = 390, h = 844, thema = "light") => { await zet(page, b, h, thema); await page.goto(`/#/bericht/${item.id}`); await expect(page.locator(".detail h1")).toBeVisible(); await themaOk(page, thema); };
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
  await expect(page.locator('.rub-rij[data-rub="dumpert"] .rub-aantal')).toHaveCount(0);
  await expect(page.locator('.rub-rij[data-rub="politiek"]')).toHaveCount(0); // geen berichten: geen verzonnen rij
  const tekst = await page.locator(".rub-pagina").innerText();
  expect(tekst).not.toMatch(/\p{Extended_Pictographic}/u);
});

test("geen ongestileerde flits bij een deeplink: de stijlen zijn er zodra de pagina in de DOM komt", async ({ page }) => {
  await zet(page, 390, 844);
  await page.addInitScript(() => {
    window.__eerste = {};
    new MutationObserver(() => {
      for (const [sel, eig] of [[".rub-pagina", "display"], [".rub-seg", "display"], [".d-acties .deel-knop", "position"], [".d-kort", "borderLeftWidth"]]) {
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
  await expect(page.locator(".d-acties .deel-knop")).toBeVisible();
  expect(await page.evaluate(() => window.__eerste)).toMatchObject({ ".d-acties .deel-knop": "relative", ".d-kort": "3px" });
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
  await expect(page.locator(".d-acties .deel-knop")).toBeVisible();
  expect(await page.locator(".d-acties .deel-knop").evaluate((e) => getComputedStyle(e).position)).toBe("relative");
  await expect(page.getByRole("heading", { name: "Bronnen", exact: true })).toBeVisible();
  expect(await geenOverflow(page)).toBe(true);
const naast = await page.evaluate(() => { const rect = (q) => document.querySelector(q).getBoundingClientRect(); const a = rect(".deel-knop"), b = rect(".detail .bewaar"), t = rect(".d-top .back"); const raakt = (q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && e.contains(t); }; const bots = (x, y) => x.left < y.right - 0.5 && y.left < x.right - 0.5 && x.top < y.bottom - 0.5 && y.top < x.bottom - 0.5; return { overlap: bots(a, b) || bots(t, b) || bots(t, a), deel: raakt(".deel-knop"), bewaar: raakt(".detail .bewaar") }; });
  expect(naast).toEqual({ overlap: false, deel: true, bewaar: true });
});

test("voorpagina, idle-CSS-fout, daarna navigatie naar Rubrieken en artikel: blijft gestileerd", async ({ page }) => {
  await zet(page, 390, 844);
  await page.route(/uitgesteld[^/]*\.css/, (r) => r.abort());
  const mislukt = page.waitForEvent("requestfailed", (r) => /uitgesteld[^/]*\.css/.test(r.url())); // het idle-pad in main.tsx doet de mislukte import: wacht op dat verzoek
  await page.goto("/");
  await expect(page.locator(".nf-kaart, article").first()).toBeVisible();
  await page.waitForLoadState("load");
  await mislukt;
  await page.evaluate(() => { location.hash = "#/rubrieken"; });
  await expect(page.locator(".rub-seg")).toBeVisible();
  expect(await page.locator(".rub-pagina").evaluate((e) => getComputedStyle(e).display)).toBe("flex");
  expect(await page.locator("style[data-noodstijl]").count()).toBe(1);
  await page.evaluate((id) => { location.hash = `#/bericht/${id}`; }, MEER.id);
  await expect(page.locator(".detail h1")).toBeVisible();
  await expect(page.locator(".d-acties .deel-knop")).toBeVisible();
  expect(await page.locator("style[data-noodstijl]").count()).toBe(1);
const naast = await page.evaluate(() => { const rect = (q) => document.querySelector(q).getBoundingClientRect(); const a = rect(".deel-knop"), b = rect(".detail .bewaar"), t = rect(".d-top .back"); const raakt = (q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && e.contains(t); }; const bots = (x, y) => x.left < y.right - 0.5 && y.left < x.right - 0.5 && x.top < y.bottom - 0.5 && y.top < x.bottom - 0.5; return { overlap: bots(a, b) || bots(t, b) || bots(t, a), deel: raakt(".deel-knop"), bewaar: raakt(".detail .bewaar") }; });
  expect(naast).toEqual({ overlap: false, deel: true, bewaar: true });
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

for (const breedte of [375, 768, 1280]) {
  for (const thema of ["light", "dark"]) {
    for (const beweging of ["no-preference", "reduce"]) {
      test(`rubrieken slepen en met toetsenbord verplaatsen op ${breedte}px, ${thema}, ${beweging}`, async ({ page }) => {
        await rubrieken(page, breedte, 900, thema);
        await page.emulateMedia({ reducedMotion: beweging });
        const rijen = page.locator(".rub-rij");
        const namen = () => rijen.locator(".rub-naam").allInnerTexts();
        const eerst = await namen();
        const aanpassen = page.getByRole("button", { name: "Volgorde aanpassen" });
        await expect(page.locator(".rub-greep")).toHaveCount(0);
        await aanpassen.focus();
        await page.keyboard.press("Enter");
        const grepen = page.locator(".rub-greep");
        await expect(grepen).toHaveCount(eerst.length);
        const van = await grepen.first().boundingBox(), naar = await grepen.nth(2).boundingBox();
        expect(van.width).toBeGreaterThanOrEqual(44);
        expect(await grepen.first().evaluate((el) => getComputedStyle(el).touchAction)).toBe("none");
        expect(await rijen.first().locator("a").evaluate((el) => getComputedStyle(el).touchAction)).toBe("auto");
        await expect(rijen.nth(1)).toHaveCSS("transition-property", "none");
        await page.mouse.move(van.x + van.width / 2, van.y + van.height / 2);
        await page.mouse.down();
        await page.mouse.move(naar.x + naar.width / 2, naar.y + naar.height / 2 + 8, { steps: 6 });
        await expect.poll(() => rijen.nth(1).evaluate((rij) => new DOMMatrix(getComputedStyle(rij).transform).m42)).toBeLessThan(-10);
        if (beweging === "no-preference") await expect(rijen.nth(1)).toHaveCSS("transition-property", "transform");
        else await expect(rijen.nth(1)).toHaveCSS("transition-property", "none");
        expect(await namen()).toEqual(eerst);
        await page.mouse.up();
        expect((await namen()).slice(0, 3)).toEqual([eerst[1], eerst[2], eerst[0]]);
        await expect(page.getByRole("status").filter({ hasText: `${eerst[0]} staat nu op plaats 3` })).toHaveCount(1);

        await page.getByRole("button", { name: "Klaar" }).focus();
        await page.keyboard.press("Tab");
        await expect(rijen.first().locator("a")).toBeFocused();
        await page.keyboard.press("Tab");
        const omlaag = page.getByRole("button", { name: `${eerst[1]} omlaag verplaatsen` });
        await expect(omlaag).toBeFocused();
        await page.evaluate(() => {
          document.addEventListener("click", () => {
            window.rubriekAnimaties = [...document.querySelectorAll(".rub-rij")].flatMap((rij) => rij.getAnimations()).length;
          }, { once: true });
        });
        await page.keyboard.press("Enter");
        const animaties = await page.evaluate(() => window.rubriekAnimaties);
        if (beweging === "no-preference") expect(animaties).toBeGreaterThan(0);
        else expect(animaties).toBe(0);
        await expect(omlaag).toBeFocused();
        await expect(page.getByRole("status").filter({ hasText: `${eerst[1]} staat nu op plaats 2` })).toHaveCount(1);
        await page.reload();
        await expect(rijen.nth(0).locator(".rub-naam")).toHaveText(eerst[2]);
        await expect(rijen.nth(1).locator(".rub-naam")).toHaveText(eerst[1]);
        await expect(rijen.nth(2).locator(".rub-naam")).toHaveText(eerst[0]);
      });
    }
  }
}

test("een kleine aanwijzerbeweging aan de onderrand scrolt niet en behoudt de rubriekvolgorde", async ({ page }) => {
  await rubrieken(page, 1280, 900);
  await page.getByRole("button", { name: "Volgorde aanpassen" }).click();
  const namen = page.locator(".rub-rij .rub-naam");
  const eerst = await namen.allInnerTexts();
  const greep = page.locator(".rub-greep").first();
  const plek = await greep.boundingBox();
  await page.setViewportSize({ width: 1280, height: Math.ceil(plek.y + plek.height / 2) + 32 });
  const { x, y, width, height } = await greep.boundingBox();
  const scroll = () => page.evaluate(() => scrollY);
  const begin = await scroll();
  await page.clock.install();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await expect(page.locator("[data-rub-sleept]")).toHaveCount(1);
  await page.clock.runFor(480);
  expect(await scroll()).toBe(begin);
  await page.mouse.move(x + width / 2 + 1, y + height / 2);
  await page.clock.runFor(480);
  expect(await scroll()).toBe(begin);
  await page.mouse.move(x + width / 2 + 1, y + height / 2 + 1);
  await page.clock.runFor(480);
  await page.mouse.up();
  await expect(page.locator("[data-rub-sleept]")).toHaveCount(0);
  expect(await scroll()).toBe(begin);
  await expect(namen).toHaveText(eerst);
});

for (const eerste of [true, false]) {
  test(`rubriek slepen naar de ${eerste ? "eerste" : "laatste"} plek behoudt focus in de rij`, async ({ page }) => {
    await rubrieken(page, 1280, 900);
    await page.getByRole("button", { name: "Volgorde aanpassen" }).click();
    const rijen = page.locator(".rub-rij");
    const rand = eerste ? rijen.first() : rijen.last();
    const rij = rijen.nth(eerste ? 1 : -2);
    const id = await rij.getAttribute("data-rub");
    const verplaatst = page.locator(`.rub-rij[data-rub="${id}"]`);
    const knop = verplaatst.locator(eerste ? ".rub-omhoog" : ".rub-omlaag");
    const alternatief = verplaatst.locator(eerste ? ".rub-omlaag" : ".rub-omhoog");
    await knop.focus();
    await expect(knop).toBeFocused();
    const begin = await verplaatst.locator(".rub-greep").boundingBox();
    const doel = await rand.locator(".rub-greep").boundingBox();
    await page.mouse.move(begin.x + begin.width / 2, begin.y + begin.height / 2);
    await page.mouse.down();
    await page.mouse.move(doel.x + doel.width / 2, doel.y + doel.height / 2 + (eerste ? -8 : 8));
    await page.mouse.up();
    await expect(rand).toHaveAttribute("data-rub", id);
    await expect(knop).toBeDisabled();
    await expect(alternatief).toBeFocused();
  });
}

test("rubrieken slepen met aanraking, randscroll in beide richtingen en annuleren", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Aanraakgebaren via Chromium-CDP");
  await rubrieken(page, 375, 550);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const raak = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  const scroll = () => page.evaluate(() => scrollY);
  await page.getByRole("button", { name: "Volgorde aanpassen" }).click();
  const rijen = page.locator(".rub-rij");
  const namen = () => rijen.locator(".rub-naam").allInnerTexts();
  const eerst = await namen();
  const greep = rijen.first().locator(".rub-greep");
  const start = await greep.boundingBox(), x = start.x + start.width / 2;
  await raak("touchStart", x, start.y + start.height / 2);
  await raak("touchMove", x, 540);
  await expect.poll(scroll).toBeGreaterThan(80);
  const onder = await scroll();
  await raak("touchMove", x, 12);
  await expect.poll(scroll).toBeLessThan(onder - 30);
  await page.keyboard.press("Escape");
  await raak("touchEnd");
  await expect(page.locator("[data-rub-sleept]")).toHaveCount(0);
  expect(await namen()).toEqual(eerst);
  await expect(page).toHaveURL(/#\/rubrieken$/);

  await page.evaluate(() => scrollTo(0, 0));
  const link = await rijen.first().locator("a").boundingBox();
  const linkX = link.x + link.width / 2;
  await raak("touchStart", linkX, link.y + 20);
  await raak("touchMove", linkX, link.y - 100);
  await raak("touchEnd");
  await expect.poll(scroll).toBeGreaterThan(30);
  expect(await namen()).toEqual(eerst);

  await page.reload();
  await page.getByRole("button", { name: "Volgorde aanpassen" }).click();
  const midden = await greep.boundingBox(), doel = await rijen.nth(1).locator(".rub-greep").boundingBox();
  await raak("touchStart", midden.x + midden.width / 2, midden.y + midden.height / 2);
  await expect(page.locator("[data-rub-sleept]")).toHaveCount(1);
  await raak("touchMove", midden.x + midden.width / 2, doel.y + doel.height / 2 + 10);
  await expect.poll(() => rijen.nth(1).evaluate((rij) => new DOMMatrix(getComputedStyle(rij).transform).m42)).toBeLessThan(-10);
  await raak("touchEnd");
  await expect(rijen.first().locator(".rub-naam")).toHaveText(eerst[1]);
  await expect(page.getByRole("status").filter({ hasText: `${eerst[0]} staat nu op plaats 2` })).toHaveCount(1);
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

// ---------- Artikelpagina: geen zwevende bronbalk (#2812) ----------
test("één bron: geen zwevende balk; kop Bronnen met link naar de bron en delen bovenaan", async ({ page }) => {
  await artikel(page, EEN);
  await expect(page.locator(".bronnen-balk")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Vergelijk/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Bronnen", exact: true })).toBeVisible();
  const link = page.locator("#artikel-bronnen").getByRole("link", { name: /NOS/ }).first();
  await expect(link).toHaveAttribute("href", EEN.bronnen[0].href);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(page.locator(".d-top").getByRole("button", { name: "Deel dit bericht" })).toBeVisible();
});

test("meerdere bronnen: gewone lijst onder de kop Bronnen, geen vergelijkknop of balk", async ({ page }) => {
  await artikel(page, MEER);
  await expect(page.locator(".bronnen-balk")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Vergelijk bronnen" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Bronnen vergelijken" })).toHaveCount(0);
  await expect(page.locator("#artikel-bronnen .srcrow")).toHaveCount(MEER.bronnen.length);
});

test("er is maar één deelknop en die zit bovenaan naast Terug (niet zwevend)", async ({ page }) => {
  await artikel(page, MEER);
  await expect(page.locator(".deel-knop")).toHaveCount(1);
  await expect(page.locator(".d-top .d-acties .deel-knop")).toHaveCount(1);
  expect(await page.locator(".deel-knop").evaluate((e) => getComputedStyle(e).position)).toBe("relative");
  const b = await page.locator(".deel-knop").boundingBox();
  expect(b.width).toBeGreaterThanOrEqual(44);
  expect(b.height).toBeGreaterThanOrEqual(44);
  await expect(page.locator(".deel-knop")).toBeInViewport();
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

// ---------- Alle viewports, licht en donker ----------
for (const [i, [b, h, thema]] of LAYOUT.entries()) {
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
  // één/meerdere bronnen wisselen per combinatie, zodat beide bronbalkvarianten op meerdere breedtes en in beide thema's voorkomen
  const [naam, item] = i % 2 ? ["meerdere bronnen", MEER] : ["één bron", EEN];
  test(`artikel (${naam}) ${b}px ${thema}: geen overflow, deelknop binnen beeld, geen zwevende balk`, async ({ page }) => {
    await artikel(page, item, b, h, thema);
    expect(await geenOverflow(page)).toBe(true);
    await expect(page.locator(".bronnen-balk")).toHaveCount(0);
    const r = await page.evaluate(() => { const e = document.querySelector(".deel-knop").getBoundingClientRect(); return { l: e.left, r: e.right, w: innerWidth, h: e.height }; });
    expect(r.l).toBeGreaterThanOrEqual(0); expect(r.r).toBeLessThanOrEqual(r.w + 1); expect(r.h).toBeGreaterThanOrEqual(44);
    // Deel- en bewaarknop liggen naast elkaar (geen overlap) en zijn aanklikbaar: het middelpunt van elke knop raakt de knop zelf.
    const naast = await page.evaluate(() => { const rect = (q) => document.querySelector(q).getBoundingClientRect(); const a = rect(".deel-knop"), b = rect(".detail .bewaar"), t = rect(".d-top .back"); const raakt = (q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && e.contains(t); }; const bots = (x, y) => x.left < y.right - 0.5 && y.left < x.right - 0.5 && x.top < y.bottom - 0.5 && y.top < x.bottom - 0.5; return { overlap: bots(a, b) || bots(t, b) || bots(t, a), deel: raakt(".deel-knop"), bewaar: raakt(".detail .bewaar") }; });
    expect(naast).toEqual({ overlap: false, deel: true, bewaar: true });
    const afgekapt = await page.evaluate(() => [...document.querySelectorAll(".d-title, .d-lead, .d-body p, .points li")].filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    expect(afgekapt).toBe(0);
  });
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
