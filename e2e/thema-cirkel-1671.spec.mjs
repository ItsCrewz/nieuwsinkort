import { test, expect } from "@playwright/test";

async function openPagina(page, reducedMotion, zonderOvergang) {
  await page.emulateMedia({ reducedMotion });
  await page.route("**/*", (r) => new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort());
  await page.addInitScript((zonder) => {
    localStorage.setItem("nieuwsinkort-thema", "light");
    const start = document.startViewTransition?.bind(document);
    if (zonder) {
      document.startViewTransition = undefined;
      return;
    }
    window.themaOvergangen = [];
    document.startViewTransition = (update) => {
      const overgang = start(update);
      window.themaOvergangen.push(overgang.ready.then(() => {
        const nieuw = document.getAnimations().find((a) => a.animationName === "thema-cirkel");
        const oud = getComputedStyle(document.documentElement, "::view-transition-old(root)");
        return {
          duur: nieuw?.effect.getTiming().duration,
          vormen: nieuw?.effect.getKeyframes().map((frame) => frame.clipPath),
          oud: [oud.animationName, oud.opacity, oud.mixBlendMode],
        };
      }));
      return overgang;
    };
  }, zonderOvergang);
  await page.goto("/");
  await expect.poll(() => page.locator("html").evaluate((root) => getComputedStyle(root).getPropertyValue("--thema-duur"))).toBe("350ms");
}

for (const width of [375, 768, 1280]) {
  for (const reducedMotion of ["no-preference", "reduce"]) {
    test(`themawissel met toetsenbord op ${width}px, ${reducedMotion}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openPagina(page, reducedMotion, false);
      const knop = page.getByRole("button", { name: "Donkere modus", exact: true });
      const root = page.locator("html");
      for (let i = 0; i < 20 && !(await knop.evaluate((el) => el === document.activeElement)); i++) {
        await page.keyboard.press("Tab");
      }
      await expect(knop).toBeFocused();
      for (const [index, thema] of ["dark", "light"].entries()) {
        const { x, y, straal } = await knop.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          const straal = Math.max(...[0, innerWidth].flatMap((w) => [0, innerHeight].map((h) => Math.hypot(w - x, h - y))));
          return { x, y, straal };
        });
        await page.keyboard.press(index === 0 ? "Enter" : "Space");
        await expect(root).toHaveAttribute("data-theme", thema);
        await expect(knop).toBeFocused();
        await expect(knop).toHaveAttribute("aria-pressed", String(thema === "dark"));
        if (reducedMotion === "reduce") {
          expect(await page.evaluate(() => window.themaOvergangen.length)).toBe(0);
        } else {
          const overgang = await page.evaluate((i) => window.themaOvergangen[i], index);
          expect(overgang.duur).toBe(350);
          expect(overgang.oud).toEqual(["none", "1", "normal"]);
          const [begin, eind] = overgang.vormen.map((vorm) => vorm.match(/[\d.]+(?=px)/g).map(Number));
          expect(begin[0]).toBe(0);
          expect(eind[0]).toBeCloseTo(straal, 1);
          for (const vorm of [begin, eind]) {
            expect(vorm[1]).toBeCloseTo(x, 1);
            expect(vorm[2]).toBeCloseTo(y, 1);
          }
        }
        await expect(root).not.toHaveAttribute("data-overgang", "thema");
      }
    });
  }
}

test("thema wisselt direct zonder View Transitions", async ({ page }) => {
  await openPagina(page, "no-preference", true);
  const knop = page.getByRole("button", { name: "Donkere modus", exact: true });
  const root = page.locator("html");
  await knop.click();
  await expect(root).toHaveAttribute("data-theme", "dark");
  await knop.click();
  await expect(root).toHaveAttribute("data-theme", "light");
  await expect(root).not.toHaveAttribute("data-overgang", "thema");
});
