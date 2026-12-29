import assert from "node:assert/strict";

// Joey zag twee aaneengeplakte witte cirkels; toets de echte header in de browser.
export async function controleerKopknoppen(page) {
  await page.waitForFunction(() => [...document.querySelectorAll(".topbar .iconbtn,.topbar .leesinstellingen summary")].every((el) => {
    const bg = getComputedStyle(el).backgroundColor;
    const actief = el.matches('[aria-pressed="true"],details[open] summary');
    const transparant = bg === "transparent" || /,\s*0\)$/.test(bg);
    return actief ? !transparant : transparant;
  }), null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const animaties = [...document.querySelectorAll(".topbar *")].flatMap((el) => el.getAnimations());
    await Promise.all(animaties.filter((a) => a.effect && a.effect.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {})));
  });
  const meting = await page.evaluate(() => {
    const wortel = getComputedStyle(document.documentElement);
    const rgb = (s) => s.match(/[\d.]+/g).map(Number);
    const helder = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
    const p = rgb(getComputedStyle(document.body).backgroundColor);
    const knoppen = [...document.querySelectorAll(".topbar .wx-knop,.topbar .iconbtn,.topbar .leesinstellingen summary,.topbar .kop-bewaard")].map((el) => {
      const s = getComputedStyle(el), r = el.getBoundingClientRect();
      const bg = rgb(s.backgroundColor), alpha = bg[3] ?? 1;
      const b = helder(bg.slice(0, 3).map((v, i) => v * alpha + p[i] * (1 - alpha))), f = helder(rgb(s.color));
      return { naam: el.className.baseVal ?? el.className, y: r.y, center: r.y + r.height / 2, x: r.x, right: r.right, width: r.width, height: r.height, contrast: (Math.max(f, b) + .05) / (Math.min(f, b) + .05), font: s.fontFamily, actief: el.matches('[aria-pressed="true"],details[open] summary'), achtergrond: s.backgroundColor, tint: wortel.getPropertyValue("--r2").trim() };
    });
    const brand = document.querySelector(".topbar .brand").getBoundingClientRect();
    const header = document.querySelector(".topbar").getBoundingClientRect();
    return { knoppen, headerHoogte: header.height, brandCenter: brand.y + brand.height / 2, brandScroll: document.querySelector(".topbar .brand").scrollWidth, brandWidth: brand.width, brandRechts: brand.right, breedte: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth };
  });
  assert.equal(meting.overflow, false, "geen horizontale overflow");
  if (meting.breedte <= 480) assert.ok(meting.headerHoogte >= 50 && meting.headerHoogte <= 56, `mobiele header ongeveer 52px: ${meting.headerHoogte}`);
  let rechts = meting.brandRechts;
  assert.ok(meting.brandScroll <= meting.brandWidth + 1, "logo loopt niet buiten zijn vlak");
  for (const k of meting.knoppen) {
    const weer = k.naam.includes("wx-knop");
    const bewaard = k.naam.includes("kop-bewaard");
    const minBreedte = meting.breedte <= 480 ? 36 : 44;
    const minHoogte = weer ? 0 : meting.breedte <= 480 ? 40 : 44;
    assert.ok(Math.abs(k.center - meting.brandCenter) <= 2, "logo en knoppen op één rij");
    if (!weer) assert.ok(k.width >= minBreedte && k.height >= minHoogte, `${k.naam}: tikvlak ${k.width}×${k.height}, minstens ${minBreedte}×${minHoogte}`);
    if (!weer && !bewaard) {
      if (k.actief) assert.notEqual(k.achtergrond, "rgba(0, 0, 0, 0)", "actieve knop heeft een subtiele tint");
      else assert.ok(k.achtergrond === "transparent" || /,\s*0\)$/.test(k.achtergrond), `inactieve knop is transparant: ${k.achtergrond}`);
    }
    assert.ok(k.x >= rechts + 4, "knoppen en logo raken elkaar niet");
    assert.ok(k.right <= meting.breedte, "knop binnen het scherm");
    assert.ok(k.contrast >= 4.5, `contrast ${k.contrast} minstens 4,5:1`);
    assert.match(k.font, /Inter/);
    if (k.actief) assert.notEqual(k.achtergrond, "rgb(248, 250, 252)", "geen felle witte actieve cirkel");
    rechts = k.right;
  }
  return meting;
}
