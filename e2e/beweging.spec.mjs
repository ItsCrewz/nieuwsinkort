import { test, expect } from "@playwright/test";
// Fase 4 (#2612): de themaknop staat in de leesinstellingen (brief §7); open het menu als het dicht is.
const instellingen = async (page) => { if (!(await page.locator(".leesinstellingen[open]").count())) await page.locator(".leesinstellingen summary").click(); };

// Beweging (#536): kaart-entree in de feed. De LCP-kaart (eerste kaart / briefing-kop) animeert nooit; reduced motion zet alles uit.
// Fixture-data, externe verzoeken geblokkeerd. Lokaal zonder Playwright-chromium: PW_CHROME=/usr/bin/google-chrome.
// eslint-disable-next-line no-empty-pattern
test.beforeEach(({}, info) => { test.skip(info.project.name !== "chromium", "alleen het chromium-project"); });
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });

const blokkeer = (page) => page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort("blockedbyclient"));
const kaartAnimaties = (page) => page.evaluate(() => document.getAnimations().filter((a) => a.animationName === "kaart-in").length);
const traag = (page) => page.evaluate(() => document.getAnimations().filter((a) => (a.effect?.getTiming().duration ?? 0) > 0.01 && a.playState === "running").map((a) => a.animationName || a.transitionProperty));

async function naarKaart(page, n) {
  await page.evaluate((k) => { const f = document.querySelector(".nf"); f.scrollTo({ top: f.querySelectorAll(".nc")[k].offsetTop, behavior: "instant" }); }, n);
}

test("home: briefing-kop (LCP) en eerste kaart krijgen nooit wacht/entree", async ({ page }) => {
  await blokkeer(page);
  await page.goto("#/");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  // elders in de kop (weerblok) mag de bestaande intro lopen; alleen de briefing-tekst zelf niet
  const kop = await page.evaluate(() => {
    const h = document.querySelector(".nc-head");
    const p = document.querySelector("p.brief-text");
    return { klasse: h.className, anim: h.getAnimations({ subtree: true }).filter((a) => !p || a.effect.target.contains(p)).length, op: p ? getComputedStyle(p).opacity : "1" };
  });
  expect(kop.klasse).not.toMatch(/wacht|\bin\b/);
  expect(kop.anim).toBe(0);
  expect(kop.op).toBe("1");
});

test("rubriek met kompakte kop: eerste kaart direct zichtbaar, zonder wacht", async ({ page }) => {
  await blokkeer(page);
  await page.goto("#/tech");
  await expect(page.locator(".nc-head.kompakt")).toBeVisible();
  const eerste = await page.evaluate(() => {
    const c = document.querySelector(".nc");
    const kids = [...c.querySelectorAll(".nc-body > *")];
    return { klasse: c.className, ops: kids.map((k) => getComputedStyle(k).opacity), anim: c.getAnimations({ subtree: true }).length };
  });
  expect(eerste.klasse).not.toMatch(/wacht|\bin\b/);
  expect(eerste.anim).toBe(0);
  expect(eerste.ops.length).toBeGreaterThan(0);
  expect(eerste.ops.every((o) => o === "1")).toBe(true);
});

test("kaart 3: entree speelt één keer af, niet opnieuw bij terugscrollen", async ({ page }) => {
  await blokkeer(page);
  await page.goto("#/tech");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  await expect(page.locator(".nc").nth(2)).toHaveClass(/wacht/);
  await naarKaart(page, 2);
  await expect(page.locator(".nc").nth(2)).toHaveClass(/\bin\b/);
  expect(await kaartAnimaties(page)).toBeGreaterThan(0);
  await expect.poll(() => kaartAnimaties(page), { timeout: 2000 }).toBe(0); // <= 330 ms plus marge
  const op = await page.evaluate(() => [...document.querySelectorAll(".nc")[2].querySelectorAll(".nc-body > *")].map((k) => getComputedStyle(k).opacity));
  expect(op.every((o) => o === "1")).toBe(true);
  await naarKaart(page, 0);
  await naarKaart(page, 2);
  await page.waitForTimeout(100);
  expect(await kaartAnimaties(page)).toBe(0);
});

test("licht en donker: entree werkt, kaart blijft zichtbaar", async ({ page }) => {
  await blokkeer(page);
  await page.goto("#/tech");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await naarKaart(page, 2);
  await expect(page.locator(".nc").nth(2)).toHaveClass(/\bin\b/);
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelectorAll(".nc .nc-title")[2]).opacity)).toBe("1");
});

test("reduced motion: geen wacht/in, geen lopende animaties, functie gelijk", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await blokkeer(page);
  await page.goto("#/tech");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  expect(await page.locator(".nc.wacht, .nc.in").count()).toBe(0);
  await naarKaart(page, 2);
  await page.waitForTimeout(150);
  expect(await page.locator(".nc.wacht, .nc.in").count()).toBe(0);
  expect(await traag(page)).toEqual([]);
  const titel = await page.evaluate(() => getComputedStyle(document.querySelectorAll(".nc .nc-title")[2]).opacity);
  expect(titel).toBe("1");
  // tokens en transities staan op (bijna) nul, ook buiten .app
  const dur = await page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue("--dur-3").trim(), getComputedStyle(document.body).transitionDuration]);
  expect(dur[0]).toBe(".01ms");
  expect(parseFloat(dur[1])).toBeLessThanOrEqual(0.00001);
  // toetsenbord blijft werken
  await page.keyboard.press("k");
});

test("terug uit een artikel: doelkaart speelt de entree niet opnieuw", async ({ page }) => {
  await blokkeer(page);
  await page.goto("#/tech");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  await naarKaart(page, 2);
  await expect(page.locator(".nc").nth(2)).toHaveClass(/\bin\b/);
  const id = await page.locator(".nc").nth(2).getAttribute("data-id");
  await page.locator(".nc").nth(2).locator(".nc-title a").click();
  await expect(page.locator("article.detail")).toBeVisible();
  // Ook zonder reduced motion mag herstel geen vloeiende scroll starten.
  await page.evaluate(() => {
    window.herstelScrolls = [];
    const scrollTo = Element.prototype.scrollTo;
    Element.prototype.scrollTo = function (...args) {
      if (this.classList.contains("nf")) window.herstelScrolls.push(args[0]);
      return scrollTo.apply(this, args);
    };
  });
  await page.goBack();
  const kaart = page.locator(`.nc[data-id="${id}"]`);
  await expect(kaart).toBeVisible();
  const herstel = await page.evaluate((kaartId) => {
    const feed = document.querySelector(".nf");
    const doel = [...feed.querySelectorAll(".nc")].find((c) => c.dataset.id === kaartId);
    return { afstand: Math.abs(feed.scrollTop - doel.offsetTop), scrolls: window.herstelScrolls };
  }, id);
  expect(herstel.afstand).toBeLessThanOrEqual(1);
  expect(herstel.scrolls.every((s) => typeof s !== "object" || s.behavior !== "smooth")).toBe(true);
  await expect(kaart).not.toHaveClass(/wacht|\bin\b/);
  expect(await kaartAnimaties(page)).toBe(0);
});

test("rubriekwissel: paneel animeert ≤ 240 ms, nooit gestapeld; briefing zonder animatie", async ({ page }) => {
  await blokkeer(page);
  await page.goto("#/");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  expect(await page.evaluate(() => document.querySelector("p.brief-text")?.getAnimations().length ?? 0)).toBe(0);
  const tabs = page.locator('[role="tab"]');
  for (const [tab, richting] of [[1, 1], [2, 1], [1, -1]]) {
    await tabs.nth(tab).click();
    // Route (hashchange) loopt async: pas meten als de tab echt actief is, anders lees je de vorige animatie.
    await expect(tabs.nth(tab)).toHaveAttribute("aria-selected", "true");
    const animaties = await page.evaluate(() => document.getElementById("rubriek-paneel").getAnimations()
      .filter((a) => a.playState === "running" || a.playState === "pending")
      .map((a) => ({ duur: a.effect.getTiming().duration, x: new DOMMatrix(a.effect.getKeyframes()[0].transform).m41 })));
    expect(animaties).toHaveLength(1);
    expect(animaties[0].duur).toBeGreaterThan(0);
    expect(animaties[0].duur).toBeLessThanOrEqual(240);
    expect(animaties[0].x * richting).toBeGreaterThan(0);
  }
});

test("reduced motion: geen lopende animaties bij rubriekwissel", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await blokkeer(page);
  await page.goto("#/");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  const tabs = page.locator('[role="tab"]');
  for (const tab of [1, 0]) {
    await tabs.nth(tab).click();
    expect(await page.evaluate(() => document.getElementById("rubriek-paneel").getAnimations().length)).toBe(0);
    expect(await traag(page)).toEqual([]);
  }
});

test("trekken ververst eenmaal en werkt met verminderde beweging", async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await blokkeer(page);
  let verzoeken = 0;
  page.on("request", (r) => { if (new URL(r.url()).pathname === "/data.json") verzoeken++; });
  await page.goto("#/tech");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; document.querySelector(".nf").scrollTop = 0; });
  const voor = verzoeken;
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const box = await page.locator(".nf").boundingBox();
  const x = box.x + box.width / 2, y = box.y + 40;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + 140 }] });
  await expect(page.locator(".ptr")).toContainText("Loslaten om te verversen");
  expect(await traag(page)).toEqual([]);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator(".ptr")).toContainText(/Je bent bij|Bijgewerkt om/);
  expect(verzoeken - voor).toBe(1);
  await expect(page.locator(".ptr")).not.toContainText(/Je bent bij|Bijgewerkt om/, { timeout: 3000 });
});

// #539: micro-interacties. Thema-knop, teller, badge en dots; licht/donker en met reduced motion.
for (const thema of ["light", "dark"]) {
  test(`dots zonder width-transitie en klopt in ${thema}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("nieuwsinkort-thema", t), thema);
    await blokkeer(page);
    await page.goto("#/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
    const dots = page.locator(".bl-dots").first();
    if (!(await dots.count())) test.skip(true, "geen fotocarrousel in de fixture");
    const r = await dots.evaluate((d) => [...d.children].map((s) => { const c = getComputedStyle(s); return { prop: c.transitionProperty, w: c.width, t: c.transform }; }));
    for (const x of r) { expect(x.prop).not.toContain("width"); expect(x.w).toBe("16px"); }
  });
}

test("reduced motion: thema wisselt direct, theme-color volgt, geen lopende animaties", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await blokkeer(page);
  await page.goto("#/");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  await instellingen(page);
  await page.getByRole("button", { name: "Schakel naar donkere modus" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.locator('meta[name="theme-color"]').first().getAttribute("content")).toBe("#0f0f0f");
  await instellingen(page);
  await expect(page.getByRole("button", { name: "Schakel naar lichte modus" })).toBeVisible();
  expect(await traag(page)).toEqual([]);
  await instellingen(page);
  await page.getByRole("button", { name: "Schakel naar lichte modus" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await page.locator('meta[name="theme-color"]').first().getAttribute("content")).toBe("#ffffff");
});

test("thema-knop: alleen het actieve icoon is zichtbaar, in licht en donker", async ({ page }) => {
  await blokkeer(page);
  await page.goto("#/");
  for (const [naam, zichtbaar] of [["Schakel naar donkere modus", ".tm-maan"], ["Schakel naar lichte modus", ".tm-zon"]]) {
    await instellingen(page);
    const knop = page.getByRole("button", { name: naam });
    await expect(knop).toBeVisible();
    await expect.poll(() => knop.locator(zichtbaar).evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    await knop.click();
  }
});

test("teller schuift mee met de scrollrichting; de aria-live-tekst blijft een gewone teller", async ({ page }) => {
  await blokkeer(page);
  await page.goto("#/");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  await page.waitForTimeout(400); // laat het herstel van de scrollpositie eerst afronden
  await naarKaart(page, 1);
  await expect(page.locator(".nf-pos .nf-n")).toHaveText(/^2\//);
  await naarKaart(page, 2);
  await expect(page.locator(".nf-pos .nf-n")).toHaveText(/^3\//);
  await expect(page.locator(".nf-pos .nf-n")).toHaveClass(/nf-op/);
  await expect(page.locator(".nf-pos [aria-live]")).toHaveText(/^\d+\/\d+$/);
  await naarKaart(page, 1);
  await expect(page.locator(".nf-pos .nf-n")).toHaveClass(/nf-neer/);
});

test("reduced motion: teller wisselt zonder lopende animatie", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await blokkeer(page);
  await page.goto("#/");
  await expect(page.locator(".nc-title a").first()).toBeVisible();
  await page.waitForTimeout(400);
  await naarKaart(page, 2);
  await expect(page.locator(".nf-pos .nf-n")).toHaveText(/^3\//);
  expect(await traag(page)).toEqual([]);
});

// #539 herwerk: dot-afstand (gap 5 px tot de actieve stip, 11 px tussen inactieve middelpunten) en micro-interacties met Focus lezen aan.
for (const thema of ["light", "dark"]) {
  test(`dots: afstand blijft gelijk aan het oude ontwerp in ${thema}`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("nieuwsinkort-thema", t), thema);
    await blokkeer(page);
    await page.goto("#/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
    const m = await page.evaluate(() => {
      const d = document.createElement("div");
      d.className = "bl-dots"; d.style.cssText = "position:fixed;left:0;right:0;top:100px;background:#444";
      d.innerHTML = "<span></span><span></span><span class=on></span><span></span><span></span>";
      document.body.append(d);
      // zichtbare rand van een stip = box ingekrompen door scaleX
      return [...d.children].map((s) => { const r = s.getBoundingClientRect(); return { l: r.left, r: r.right, c: (r.left + r.right) / 2, b: r.width }; });
    });
    expect(m[0].b).toBeCloseTo(6, 1); expect(m[2].b).toBeCloseTo(16, 1);
    expect(m[1].c - m[0].c).toBeCloseTo(11, 1); // tussen inactieve stippen
    expect(m[2].l - m[1].r).toBeCloseTo(5, 1); // inactief naar actief
    expect(m[3].l - m[2].r).toBeCloseTo(5, 1);
    await page.screenshot({ path: `test-results/dots-${thema}.png`, clip: { x: 120, y: 90, width: 150, height: 30 } });
  });
}

for (const thema of ["light", "dark"]) {
  test(`Focus lezen aan: thema-icoon, teller en deel-vinkje werken in ${thema}`, async ({ page }) => {
    await page.addInitScript(([t, k]) => {
      localStorage.setItem("nieuwsinkort-thema", t); localStorage.setItem(k, "aan");
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => {} } });
    }, [thema, "nieuwsinkort-focus-lezen-keuze"]);
    await blokkeer(page);
    await page.goto("#/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
    await expect(page.getByRole("switch", { name: "Focus-lezen" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator(".nc-title a").first()).toBeVisible();
    const volgende = thema === "light" ? ["Schakel naar donkere modus", ".tm-maan"] : ["Schakel naar lichte modus", ".tm-zon"];
    await instellingen(page);
    await expect.poll(() => page.getByRole("button", { name: volgende[0] }).locator(volgende[1]).evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    await page.waitForTimeout(400);
    await naarKaart(page, 2);
    await expect(page.locator(".nf-pos .nf-n")).toHaveText(/^3\//);
    await page.locator(".nc-title a").first().click();
    await page.getByRole("button", { name: "Deel dit bericht" }).click();
    await expect(page.locator(".deel-status")).toHaveText(/^Link gekopieerd\./);
    await expect.poll(() => page.locator(".deel-knop .ic-ok").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    await expect(page.locator(".deel-melding.toon")).toBeVisible();
  });
}
