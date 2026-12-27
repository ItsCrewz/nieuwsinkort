import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import fixture from "../tests/regressie/fixtures/fotocarrousel-721.json" with { type: "json" };
import { openKaartFeed } from "./hulp.mjs";

test.use({ launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });

const bundel = await build({ entryPoints: ["e2e/fixtures/beelden-639.tsx"], bundle: true, format: "iife", write: false });

async function open(page, multi) {
  await page.goto("about:blank");
  await page.setContent('<style>.bl-track { display: flex; overflow: auto; width: 300px; } .bl-slide { flex: 0 0 300px; }</style><div id="root"></div>');
  await page.evaluate((m) => { window.__meerBeelden = m; }, multi);
  await page.addScriptTag({ content: bundel.outputFiles[0].text });
  await expect(page.locator(".bl img").first()).toBeVisible();
}

test("één decoratief beeld heeft geen bediening of tabstop", async ({ page }) => {
  await open(page, false);
  await expect(page.getByRole("group", { name: "Foto's" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /foto/i })).toHaveCount(0);
  await expect(page.getByRole("img")).toHaveCount(0);
  await page.getByRole("button", { name: "Voor" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Na" })).toBeFocused();
});

// Eén variant (focus op de knop bij de laadfout); de trackvariant verschilt alleen in één focus()-aanroep en is dubbel.
for (const focus of ["knop"]) test(`meerdere beelden en laadfout met focus op ${focus}`, async ({ page }) => {
  await open(page, true);
  const track = page.getByRole("group", { name: "Foto's" });
  await expect(track).toHaveAccessibleDescription("Gebruik de pijltjestoetsen links en rechts om van foto te wisselen.");
  await expect(page.getByText("Foto 1 van 2", { exact: true })).toHaveAttribute("aria-live", "polite");
  await page.getByRole("button", { name: "Voor" }).focus();
  await page.keyboard.press("Tab");
  await expect(track).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Foto 2 van 2", { exact: true })).toBeAttached();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("Foto 1 van 2", { exact: true })).toBeAttached();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Vorige foto" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Volgende foto" })).toBeFocused();
  if (focus === "track") await track.focus();
  await page.locator(".bl img").last().evaluate((img) => img.dispatchEvent(new Event("error")));
  await expect(page.locator(".bl-track")).toBeFocused();
  await expect(page.getByRole("group", { name: "Foto's" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /foto/i })).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Na" })).toBeFocused();
});

// ---- Overgenomen uit fotocarrousel.spec.mjs ----
// #721 hield de actieve foto vast bij nieuwe berichtdata; #1097 (af23ccef) heeft dat bewust vervangen: een gewijzigde fotolijst zet
// scrollpositie, zichtbare foto, stip en schermlezermelding terug naar de eerste foto (unit: tests/regressie/1097-carrousel-reset.test.ts).
test("fotocarrousel gaat bij een gewijzigde fotolijst terug naar de eerste foto", async ({ page }) => {
  await page.route("**/foto-*.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>' }));
  await page.goto("/");
  await page.evaluate(async (urls) => {
    const React = await import("/node_modules/.vite/deps/react.js");
    const ReactDOM = await import("/node_modules/.vite/deps/react-dom_client.js");
    const createRoot = ReactDOM.createRoot || ReactDOM.default.createRoot;
    const { Beelden } = await import("/src/beelden.tsx");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;z-index:9999;background:white";
    document.body.append(host);
    const root = createRoot(host);
    window.toonFotos = (urls) => root.render((React.createElement || React.default.createElement)(Beelden, { urls }));
    window.toonFotos(urls);
  }, fixture.oorspronkelijk);
  const track = page.locator(".bl-track").last();
  const controleer = async (index, aantal) => {
    await expect.poll(() => track.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(index);
    await expect(track.locator(".bl-slide:not([aria-hidden])")).toHaveCount(1);
    await expect(track.locator(".bl-slide").nth(index)).not.toHaveAttribute("aria-hidden", "true");
    if (aantal > 1) await expect(page.locator(".bl .sr-only").last()).toHaveText(`Foto ${index + 1} van ${aantal}`);
  };
  await track.focus();
  await page.keyboard.press("ArrowRight");
  await controleer(1, 3);
  await page.evaluate((urls) => window.toonFotos(urls), fixture.gewijzigd);
  await controleer(0, 3);
  await page.keyboard.press("ArrowRight");
  await controleer(1, 3);
  await page.evaluate((urls) => window.toonFotos(urls), fixture.verwijderd);
  await controleer(0, 2);
  await track.evaluate((el) => { el.scrollLeft = el.clientWidth; });
  await controleer(1, 2);
  await page.evaluate((urls) => window.toonFotos(urls), fixture.een);
  await controleer(0, 1);
});

test("fotocarrousel geeft instructie en positie bij toetsenbordbediening", async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:4173)/, (route) => route.abort());
  // Verschillende inhoud per foto, anders telt de beeld-ontdubbeling ze als dezelfde foto.
  await page.route("**/media/beeld/**", (route) => { const k = route.request().url().length % 2 ? "#f00" : "#00f"; return route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="${k}"/><circle cx="${k === "#f00" ? 100 : 300}" cy="150" r="80" fill="#fff"/></svg>` }); });
  await page.route("**/data.json*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.gegenereerd = new Date().toISOString();
    // Even items krijgen twee foto's, oneven één; unieke bestandsnamen, anders ontdubbelt de app ze als dezelfde foto.
    data.items = data.items.map((item, n) => ({ ...item, t: Date.now() - n * 1000, beeld: undefined, beelden: Array.from({ length: n % 2 === 0 ? 2 : 1 }, (_, k) => `https://images.nu.nl/foto${n}x${k}${"abcdefghij"[(n + k) % 10]}.jpg`) }));
    await route.fulfill({ response, json: data });
  });
  await openKaartFeed(page); // fotocarrousels in kaarten horen bij de optionele kaartfeed
  const kaarten = page.locator(".nc-in");
  // De app bepaalt de volgorde van de kaarten; zoek de kaart met twee foto's en een kaart met één foto.
  const meerdere = kaarten.filter({ has: page.locator(".bl.multi") }).first();
  const enkel = kaarten.filter({ has: page.locator(".bl-track") }).filter({ hasNot: page.locator(".bl.multi") }).first();
  const groep = meerdere.getByRole("group", { name: "Foto's" });
  const eenFoto = enkel.locator(".bl-track");
  await expect(enkel.getByRole("group", { name: "Foto's" })).toHaveCount(0);
  await expect(groep).toHaveAccessibleDescription("Gebruik de pijltjestoetsen links en rechts om van foto te wisselen.");
  await expect(eenFoto).not.toHaveAttribute("aria-describedby");
  await expect(enkel.getByText(/Gebruik de pijltjestoetsen/)).toHaveCount(0);
  const positie = meerdere.locator('[aria-live="polite"]');
  await expect(positie).toHaveText("Foto 1 van 2");
  await groep.focus();
  await page.keyboard.press("ArrowRight");
  await expect(positie).toHaveText("Foto 2 van 2");
  await expect(groep).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(positie).toHaveText("Foto 1 van 2");
  // De pijlknoppen zijn alleen zichtbaar bij hover (index.css: display:none anders); met de muis boven de kaart staat Vorige foto direct na de groep.
  await meerdere.locator(".bl.multi").hover();
  await expect(meerdere.locator(".bl-nav.prev")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(meerdere.getByRole("button", { name: "Vorige foto" })).toBeFocused();
});
