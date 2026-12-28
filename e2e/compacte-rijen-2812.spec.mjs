import { test, expect } from "@playwright/test";

// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium", "alleen het chromium-project"); });

const lang = "Gemeente Haarlem opent een nieuw park aan de rand van de stad met wandelpaden, speelplaatsen en veel extra bomen voor alle bewoners en bezoekers uit de hele regio";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#4a6fa5"/></svg>';

for (const breedte of [390, 768, 1440]) for (const thema of ["light", "dark"]) {
  test(`compacte nieuwsrijen: ${breedte}px ${thema}`, async ({ page, baseURL }) => {
    const nu = Date.now();
    const items = Array.from({ length: 36 }, (_, i) => ({
      id: i.toString(16).padStart(8, "0"), cat: i % 2 ? "nl" : "tech",
      kop: i % 2 ? `${i}: ${lang}` : `Kort bericht ${i}`,
      ai: "Samenvatting.", samenvatting: "Samenvatting.", punten: [], tijd: "12:30", t: nu - i * 60000,
      ...(i % 4 < 2 ? { beeld: `https://images.cdn.nos.nl/image/${i}/1200x800.jpg` } : {}),
      bronnen: [{ site: "NOS", href: `https://nos.nl/artikel/${i}` }],
    }));
    await page.setViewportSize({ width: breedte, height: 1000 });
    await page.emulateMedia({ colorScheme: thema, reducedMotion: "reduce" });
    await page.addInitScript((t) => localStorage.setItem("nieuwsinkort-thema", t), thema);
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => r.abort());
    await page.route("**/media/beeld/**", (r) => r.fulfill({ contentType: "image/svg+xml", body: SVG }));
    await page.route("**/data.json", (r) => r.fulfill({ json: { datum: new Date(nu).toISOString().slice(0, 10), gegenereerd: new Date(nu).toISOString(), dag_samenvatting: "", items, filmpjes: [], dumpert: [] } }));

    for (const gemengd of [true, false]) {
      const url = new URL(gemengd ? "/#/" : "/#/nederland", baseURL).href;
      await page.goto(url);
      // Een hashwissel werkt asynchroon; laad de rubriek opnieuw zodat de meting niet de vorige pagina treft.
      if (!gemengd) await page.reload();
      const rijen = page.locator(".redactie .rij:visible");
      await expect(rijen.first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const m = await page.evaluate(() => {
        const sectie = document.querySelector(".redactie .sectiekop").getBoundingClientRect();
        return [...document.querySelectorAll(".redactie .rij")].filter((e) => e.getClientRects().length > 0).map((r) => {
          const q = (s) => { const e = r.querySelector(s); return e ? e.getBoundingClientRect().toJSON() : null; };
          const a = getComputedStyle(r.querySelector(".verhaal-link")), h = getComputedStyle(r.querySelector("h2")), c = getComputedStyle(r);
          const next = r.nextElementSibling?.getBoundingClientRect();
          return {
            rij: r.getBoundingClientRect().toJSON(), tekst: q(".verhaal-tekst"), kop: q("h2"), beeld: q(".row-img"),
            onder: q(".rij-onder"), bron: q(".bronchips"), tijd: q(".rij-onder time"), knop: q(".bewaar"), icoon: q(".bewaar svg"),
            rubriek: !!r.querySelector(".rij-rubriek"), kort: r.querySelector("h2").textContent.startsWith("Kort"),
            padding: a.padding, marge: c.marginLeft, radius: c.borderRadius, wrap: h.textWrap, max: h.maxWidth, clamp: h.webkitLineClamp,
            sectie: sectie.left, volgende: next ? next.toJSON() : null,
          };
        });
      });
      const dicht = (a, b, reden) => expect(Math.abs(a - b), reden).toBeLessThanOrEqual(1);
      expect(m.some((r) => r.beeld)).toBe(true);
      expect(m.some((r) => !r.beeld)).toBe(true);
      for (const r of m) {
        expect(r.padding).toBe("12px");
        expect(r.marge).toBe("-12px");
        expect(r.radius).toBe("12px");
        expect(r.rubriek).toBe(gemengd);
        expect(r.wrap).toBe("wrap");
        expect(r.max).toBe("none");
        expect(r.clamp).toBe("3");
        expect(r.kop.height).toBeLessThanOrEqual(70.3);
        dicht(r.kop.width, r.tekst.width, "kop gebruikt volle breedte");
        expect(r.onder.top).toBeGreaterThanOrEqual(r.kop.bottom - 1);
        dicht(r.bron.left, r.tekst.left, "bron links");
        dicht(r.icoon.right, r.tekst.right, "bladwijzer rechts");
        dicht(r.bron.top + r.bron.height / 2, r.tijd.top + r.tijd.height / 2, "bron en tijd gecentreerd");
        dicht(r.tijd.top + r.tijd.height / 2, r.icoon.top + r.icoon.height / 2, "bladwijzer gecentreerd");
        dicht(r.knop.width, 44, "klikvlak breedte");
        dicht(r.knop.height, 44, "klikvlak hoogte");
        if (r.beeld) {
          if (r.kort) dicht(r.onder.bottom, r.beeld.bottom, "onderkant foto");
          else expect(r.onder.bottom).toBeGreaterThanOrEqual(r.beeld.bottom - 1);
        } else dicht(r.tekst.width, r.rij.width - 24, "zonder foto volle breedte");
        if (r.volgende && Math.abs(r.volgende.top - r.rij.top) < 1) expect(r.volgende.left).toBeGreaterThanOrEqual(r.rij.right);
      }
      const links = m.find((r) => r.rij.left < r.sectie);
      expect(links).toBeTruthy();
      dicht(links.tekst.left, links.sectie, "uitgelijnd met sectiekop");

      for (const selector of [".redactie .rij:has(.row-img)", ".redactie .rij:not(:has(.row-img))"]) {
        const rij = page.locator(selector).filter({ visible: true }).first();
        const knop = rij.locator(".bewaar");
        for (const [x, y] of [[1, 1], [43, 1], [1, 43], [43, 43]]) {
          await rij.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 250));
          const voor = await knop.getAttribute("aria-pressed");
          const b = await knop.boundingBox();
          await page.mouse.click(b.x + x, b.y + y);
          await expect(knop).toHaveAttribute("aria-pressed", voor === "true" ? "false" : "true");
          expect(page.url()).toBe(url);
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  });
}
