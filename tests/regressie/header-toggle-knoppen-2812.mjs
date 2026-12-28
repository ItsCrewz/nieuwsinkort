import assert from "node:assert/strict";

// Joey zag twee aaneengeplakte witte cirkels; toets de echte header in de browser.
export async function controleerKopknoppen(page) {
  const meting = await page.evaluate(() => {
    const wortel = getComputedStyle(document.documentElement);
    const rgb = (s) => s.match(/[\d.]+/g).map(Number);
    const helder = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
    const p = rgb(getComputedStyle(document.body).backgroundColor);
    const knoppen = [...document.querySelectorAll(".topbar .iconbtn,.topbar .leesinstellingen summary")].map((el) => {
      const s = getComputedStyle(el), r = el.getBoundingClientRect();
      const bg = rgb(s.backgroundColor), alpha = bg[3] ?? 1;
      const b = helder(bg.slice(0, 3).map((v, i) => v * alpha + p[i] * (1 - alpha))), f = helder(rgb(s.color));
      return { x: r.x, right: r.right, width: r.width, height: r.height, contrast: (Math.max(f, b) + .05) / (Math.min(f, b) + .05), font: s.fontFamily, actief: el.matches('[aria-pressed="true"],details[open] summary'), achtergrond: s.backgroundColor, tint: wortel.getPropertyValue("--r2").trim() };
    });
    const brand = document.querySelector(".topbar .brand").getBoundingClientRect();
    return { knoppen, brandRechts: brand.right, breedte: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth };
  });
  assert.equal(meting.overflow, false, "geen horizontale overflow");
  let rechts = meting.brandRechts;
  for (const k of meting.knoppen) {
    assert.ok(k.width >= 44 && k.height >= 44, "tikvlak minstens 44×44");
    assert.ok(k.x >= rechts + 4, "knoppen en logo raken elkaar niet");
    assert.ok(k.right <= meting.breedte, "knop binnen het scherm");
    assert.ok(k.contrast >= 4.5, `contrast ${k.contrast} minstens 4,5:1`);
    assert.match(k.font, /Inter/);
    if (k.actief) assert.notEqual(k.achtergrond, "rgb(248, 250, 252)", "geen felle witte actieve cirkel");
    rechts = k.right;
  }
  return meting;
}
