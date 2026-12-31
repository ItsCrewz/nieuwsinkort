import { test, expect } from "@playwright/test";
import { frames, layoutStil } from "./hulp.mjs";
// Kaartreis: de foto van de kaart reist naar het artikel en terug. View Transitions bestaan alleen in Chromium: alleen het chromium-project.
const BEELD = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576"><rect width="1024" height="576" fill="#456"/></svg>'; // te kleine plaatjes weigert de site
test.beforeEach(async ({ page }) => {
  await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: BEELD }));
  await page.addInitScript(() => {
    window.reizen = [];
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (cb) => {
      const t = start(cb);
      t.ready.then(() => {
        const root = document.documentElement;
        const animaties = document.getAnimations().filter((a) => a.effect?.pseudoElement);
        if (window.pauzeerVouw && root.hasAttribute("data-vouw")) {
          // Leg het blad halverwege vast, ook als de screenshot even op zich laat wachten.
          for (const animatie of animaties) {
            animatie.pause();
            animatie.currentTime = 120;
          }
          window.hervatVouw = () => animaties.forEach((a) => a.play());
          window.breekVouwAf = () => t.skipTransition();
        }
        const blad = ["--et", "--eb", "--eh"].flatMap((v) => root.style.getPropertyValue(v).match(/-?[\d.]+(?=px)/g) ?? []).map(Number);
        const kaders = (a) => a.effect.getKeyframes();
        const eigenschappen = [...new Set(animaties.flatMap((a) => kaders(a).flatMap(Object.keys)))]
          .filter((k) => !["offset", "computedOffset", "easing", "composite", "mixBlendMode"].includes(k));
        const foto = animaties.find((a) => a.effect.pseudoElement === "::view-transition-group(kaartfoto)");
        const schalen = (foto ? kaders(foto) : []).map(({ transform }) => { const x = new DOMMatrixReadOnly(transform); return [x.a, x.d]; });
        window.reizen.push({ namen: animaties.map((a) => a.effect.pseudoElement), blad, eigenschappen, schalen });
      }, (e) => window.reizen.push({ namen: [String(e)] }));
      return t;
    };
  });
});
const FOTO = "https://redactie.rtl.nl/sites/default/files/content/images/2020/04/28/test.jpg";
const reis = async (page, n) => { await expect.poll(() => page.evaluate(() => window.reizen.length)).toBe(n); return page.evaluate((k) => window.reizen[k], n - 1); };
const schoon = (page) => expect.poll(() => page.evaluate(() => {
  const root = document.documentElement;
  return [document.querySelectorAll("[data-reis]").length, root.style.length, root.hasAttribute("data-overgang"), root.hasAttribute("data-vouw")];
})).toEqual([0, 0, false, false]);

const toegestaan = (r) => expect(r.eigenschappen.filter((k) => !["transform", "opacity", "clipPath"].includes(k))).toEqual([]);
const uniformeFoto = (r) => {
  expect(r.schalen).toHaveLength(2);
  for (const [x, y] of r.schalen) expect(x).toBeCloseTo(y, 5);
};
const metData = (page, foto) => page.route("**/data.json*", async (r) => {
  const data = await (await r.fetch()).json();
  for (const item of data.items) {
    delete item.beeld;
    delete item.beelden;
    if (foto) item.beelden = [FOTO];
    // Maak ook op een hoog scherm de foto helemaal wegscrollbaar.
    delete item.alleenLink;
    item.aanvulling = Array.from({ length: 16 }, (_, i) =>
      `Detail ${i + 1} uit het testartikel, met extra tekst om onder de foto en de samenvatting te kunnen lezen.`);
  }
  await r.fulfill({ json: data });
});

const vensters = {
  desktop: { width: 1440, height: 900 },
  mobiel: { width: 390, height: 844 },
};
const kaarten = {
  hoofdkaart: "article.held",
  kaart: "article.kaart:not(.rij, .kort, .geenbeeld)",
  rij: "article.kaart.rij:not(.besproken-herhaal)",
  "zonder-foto": "article.kaart.geenbeeld:not(.kort, .rij)",
};

for (const [scherm, viewport] of Object.entries(vensters)) {
  for (const thema of ["light", "dark"]) {
    test.describe(`${scherm} ${thema === "light" ? "licht" : "donker"}`, () => {
      test.use({ viewport });
      test.beforeEach(async ({ page }) => {
        await page.addInitScript((keuze) => localStorage.setItem("nieuwsinkort-thema", keuze), thema);
      });

      const kaartsoorten = scherm === "mobiel" ? { ...kaarten, herhaalrij: "article.kaart.rij.besproken-herhaal" } : kaarten;
      for (const [naam, selector] of Object.entries(kaartsoorten)) {
        for (const positie of ["boven", "onder"]) {
          test(`${naam}, terug vanaf ${positie}`, async ({ page }, info) => {
            const foto = naam !== "zonder-foto";
            await metData(page, foto);
            await page.goto("#/");
            await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
            const kaart = page.locator(selector).first();
            const link = kaart.locator("a.verhaal-link");
            if (naam === "herhaalrij") {
              // Maak beide exemplaren zichtbaar om de keuze tussen kaarten met hetzelfde ID te toetsen.
              await page.addStyleTag({ content: ".besproken { display: flex !important; }" });
              const id = await kaart.getAttribute("data-id");
              await expect(page.locator(".besproken article").first()).toHaveAttribute("data-id", id);
              await expect(page.locator(".besproken article").first()).toBeVisible();
              await link.scrollIntoViewIfNeeded();
            }
            const lijstY = naam === "herhaalrij" ? await page.evaluate(() => scrollY) : null;
            await link.click();
            const heen = await reis(page, 1);
            toegestaan(heen);
            if (foto) uniformeFoto(heen);
            if (foto) {
              expect(heen.namen).toContain("::view-transition-group(kaartfoto)");
              expect(heen.namen).toContain("::view-transition-image-pair(kaartfoto)");
            } else {
              expect(heen.namen).toContain("::view-transition-new(artikelkop)");
              expect(heen.namen.some((x) => x.includes("kaartfoto"))).toBe(false);
            }
            await schoon(page);
            await page.evaluate((onder) => {
              if (onder) scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
              window.pauzeerVouw = true;
            }, positie === "onder");
            if (positie === "onder") {
              await expect.poll(() => page.evaluate(() => Math.abs(document.documentElement.scrollHeight - innerHeight - scrollY))).toBeLessThan(2);
              if (foto) expect(await page.locator(".d-img").evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThan(0);
              await page.goBack();
            } else {
              expect(await page.evaluate(() => scrollY)).toBe(0);
              await page.locator(".detail .back").click();
            }

            const terug = await reis(page, 2);
            toegestaan(terug);
            if (foto && positie === "boven") uniformeFoto(terug);
            expect(terug.namen).toContain("::view-transition-group(artikelblad)");
            expect(terug.namen.some((x) => x.includes("kaartfoto"))).toBe(foto && positie === "boven");
            expect(terug.namen.some((x) => x.includes("artikelkop"))).toBe(false);
            await expect(page.locator("html")).toHaveAttribute("data-vouw", "");
            await page.screenshot({ path: info.outputPath("inklap.png") });
            await page.evaluate(() => window.hervatVouw());
            await expect(page.locator(".detail")).toHaveCount(0);
            await schoon(page);
            if (lijstY !== null) {
              await expect(link).toBeFocused();
              expect(Math.abs(await page.evaluate(() => scrollY) - lijstY)).toBeLessThan(2);
            }
            const { x, y, width, height } = await kaart.boundingBox();
            expect(terug.blad).toHaveLength(4);
            terug.blad.forEach((maat, i) => expect(Math.abs(maat - [x, y, width, height][i])).toBeLessThan(1.5));
            await page.screenshot({ path: info.outputPath("kaart.png") });
          });
        }
      }

      test("verminderde beweging slaat de kaartreis over", async ({ page }, info) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await metData(page, true);
        await page.goto("#/");
        await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
        await page.locator("article.held a.verhaal-link").click();
        await expect(page.locator(".detail")).toBeVisible();
        await page.locator(".detail .back").click();
        await expect(page.locator(".detail")).toHaveCount(0);
        await expect(page.locator("article.held")).toBeInViewport();
        expect(await page.evaluate(() => window.reizen)).toEqual([]);
        await schoon(page);
        await page.screenshot({ path: info.outputPath("kaart.png") });
      });
    });
  }
}

test("het artikelblad bereikt de volle breedte van een bredere hoofdkaart", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await metData(page, true);
  await page.goto("#/");
  const kaart = page.locator("article.held");
  await kaart.locator("a.verhaal-link").click();
  await reis(page, 1);
  await schoon(page);
  await page.evaluate(() => { window.pauzeerVouw = true; });
  await page.locator(".detail .back").click();
  await reis(page, 2);
  const { width } = await kaart.boundingBox();
  const maten = await page.evaluate(() => {
    const root = document.documentElement;
    const groep = "::view-transition-group(artikelblad)";
    const blad = document.getAnimations().find((a) => a.animationName === "kr-blad");
    const kaders = blad.effect.getKeyframes();
    return {
      groep: parseFloat(getComputedStyle(root, groep).width),
      paar: parseFloat(getComputedStyle(root, "::view-transition-image-pair(artikelblad)").width),
      begin: kaders[0].clipPath,
      eind: kaders[1].clipPath,
    };
  });
  expect(maten.paar).toBeLessThan(width);
  expect(maten.groep).toBeCloseTo(width);
  expect(maten.begin).toContain(`0px ${width - maten.paar}px`);
  expect(maten.eind).toMatch(/^inset\(0px(?: 0px [\d.]+px)? round 20px\)$/);
  await page.evaluate(() => window.hervatVouw());
  await schoon(page);
});

test("Terug klapt in naar de aangeklikte herhaalrij als ook Meest besproken in beeld staat", async ({ page }) => {
  // Zo hoog dat beide exemplaren tegelijk in beeld staan.
  await page.setViewportSize({ width: 390, height: 6000 });
  await metData(page, true);
  await page.goto("#/");
  await page.addStyleTag({ content: ".besproken { display: flex !important; }" });
  const kaart = page.locator("article.kaart.rij.besproken-herhaal").first();
  const id = await kaart.getAttribute("data-id");
  await expect(page.locator(`.besproken article[data-id="${id}"]`)).toBeInViewport();
  await expect(kaart).toBeInViewport();
  await kaart.locator("a.verhaal-link").click();
  await reis(page, 1);
  await schoon(page);
  await page.locator(".detail .back").click();
  const terug = await reis(page, 2);
  await schoon(page);
  const { x, y, width, height } = await kaart.boundingBox();
  expect(terug.blad).toHaveLength(4);
  terug.blad.forEach((maat, i) => expect(Math.abs(maat - [x, y, width, height][i])).toBeLessThan(1.5));
});

test("Home slaat complete kaarten buiten beeld over en bewaart de ruimte", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await metData(page, true);
  await page.goto("#/");
  await page.evaluate(() => document.fonts.ready);
  const kaart = page.locator(".redactie-raster .verhaal").last();
  await expect(kaart).toHaveCSS("content-visibility", "auto");
  const kopZichtbaar = () => kaart.locator(".kop").evaluate((kop) => kop.checkVisibility({ contentVisibilityAuto: true }));
  await expect.poll(kopZichtbaar).toBe(false);
  const hoogte = await kaart.evaluate((el) => el.getBoundingClientRect().height);
  await kaart.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await expect.poll(kopZichtbaar).toBe(true);
  await layoutStil(page);
  expect(await kaart.evaluate((el) => el.getBoundingClientRect().height)).toBeCloseTo(hoogte, 0);
});

for (const thema of ["light", "dark"]) {
  for (const width of [390, 1440]) {
    test(`de focusring past in de compacte Home-kaart (${width}px, ${thema})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.addInitScript((kleur) => localStorage.setItem("nieuwsinkort-thema", kleur), thema);
      await metData(page, true);
      await page.goto("#/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
      const rijen = page.locator(".redactie-raster > .rij:not(.besproken-herhaal)");
      const rij = rijen.nth(1);
      await expect(rij).toHaveCSS("content-visibility", "auto");
      const link = rij.locator(".verhaal-link");
      await rijen.first().locator(".bewaar").focus();
      await page.keyboard.press("Tab");
      await expect(link).toBeFocused();
      expect(await link.evaluate((el) => {
        const stijl = getComputedStyle(el);
        const buiten = parseFloat(stijl.outlineWidth) + parseFloat(stijl.outlineOffset);
        const a = el.getBoundingClientRect(), b = el.closest(".rij").getBoundingClientRect();
        return el.matches(":focus-visible") && stijl.outlineStyle === "solid"
          && parseFloat(stijl.outlineWidth) > 0 && a.left - buiten >= b.left
          && a.right + buiten <= b.right && a.top - buiten >= b.top && a.bottom + buiten <= b.bottom;
      })).toBe(true);
    });
  }

  test(`de kopbalk verschijnt weer na een rondgang via desktop (${thema})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((kleur) => localStorage.setItem("nieuwsinkort-thema", kleur), thema);
    await metData(page, true);
    await page.goto("#/");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", thema);
    await expect(page.locator(".redactie-raster .verhaal").first()).toBeVisible();
    await page.evaluate(() => scrollTo(0, 500));
    await expect(html).toHaveAttribute("data-balk", "weg");
    await page.setViewportSize({ width: 1440, height: 900 });
    await frames(page);
    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await frames(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await frames(page);
    await expect(html).not.toHaveAttribute("data-balk");
    await expect.poll(() => page.locator(".topbar").evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
    await page.evaluate(() => scrollTo(0, 500));
    await expect(html).toHaveAttribute("data-balk", "weg");
  });
}

test("een afgebroken inklap laat geen vouwattribuut achter", async ({ page }) => {
  await metData(page, true);
  await page.goto("#/");
  await page.locator("article.held a.verhaal-link").click();
  await reis(page, 1);
  await schoon(page);
  await page.evaluate(() => { window.pauzeerVouw = true; });
  await page.goBack();
  expect((await reis(page, 2)).namen).toContain("::view-transition-group(artikelblad)");
  await expect(page.locator("html")).toHaveAttribute("data-vouw", "");
  await page.evaluate(() => window.breekVouwAf());
  await schoon(page);
});

test("veegt het toestel zelf terug, dan volgt geen tweede animatie", async ({ page }) => {
  await metData(page, true);
  await page.goto("#/");
  await page.locator("article.held a.verhaal-link").click();
  await reis(page, 1);
  await schoon(page);
  await page.evaluate(() => Object.defineProperty(PopStateEvent.prototype, "hasUAVisualTransition", { get: () => true }));
  await page.goBack();
  await expect(page.locator(".detail")).toHaveCount(0);
  await expect(page.locator("article.held")).toBeVisible();
  expect(await page.evaluate(() => window.reizen.length)).toBe(1);
});

test("snel heen en terug: geen dubbele namen, geen restanten", async ({ page }) => {
  await metData(page, true);
  await page.goto("#/");
  await page.locator("article.held a.verhaal-link").click();
  await expect(page.locator(".detail")).toHaveCount(1);
  await page.goBack();
  await expect(page.locator(".detail")).toHaveCount(0);
  await schoon(page);
  expect((await page.evaluate(() => window.reizen.flatMap((r) => r.namen))).filter((x) => x.includes("InvalidState"))).toEqual([]);
});
