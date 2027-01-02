import { test, expect } from "@playwright/test";
import { build } from "esbuild";

async function bundel(bestand) {
  const wasmStub = {
    name: "wasm-stub",
    setup(builder) {
      builder.onResolve({ filter: /\.wasm$/ }, ({ path }) => ({ path, namespace: "wasm-stub" }));
      builder.onLoad({ filter: /.*/, namespace: "wasm-stub" }, () => ({ contents: "export default {};" }));
    },
  };
  const { outputFiles } = await build({ entryPoints: [bestand], bundle: true, platform: "browser", format: "esm", write: false, plugins: [wasmStub] });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);
}

const BASIS = "http://127.0.0.1:" + (process.env.PW_PORT || "4173");
const SITE = "https://nieuwsinkort.nl";
const HOME = "Nieuws in Kort - Het nieuws van vandaag samengevat";
const TITEL = "Actuele kop 0";
const BRON = "https://bron.example/0";

let home, bericht, artikel;
test.beforeAll(async () => {
  [home, bericht, artikel] = await Promise.all([
    bundel("functions/index.ts"), bundel("functions/bericht/[[pad]].ts"), bundel("src/artikelid.ts"),
  ]);
});

async function serveer(page) {
  const nu = new Date(), dag = nu.toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
  const statisch = await (await fetch(`${BASIS}/data.json`)).json();
  const data = {
    ...statisch,
    gegenereerd: nu.toISOString(),
    items: [
      { id: "00000000", kop: TITEL, cat: "nl", geverifieerd: true, t: nu.getTime(),
        ai: "De verbinding is in beide richtingen hersteld.", samenvatting: "De extra controles zijn afgerond.",
        punten: [], tijd: "10:00", bronnen: [{ site: "Testbron", href: BRON }] },
      { id: "00000001", kop: "Kamer stemt over huurregels", cat: "politiek", geverifieerd: true, t: nu.getTime(),
        ai: "Het voorstel krijgt voorlopig geen meerderheid.", samenvatting: "De fracties voeren volgende week opnieuw overleg.",
        punten: [], tijd: "10:00", bronnen: [{ site: "Testbron", href: "https://bron.example/1" }] },
    ],
  };
  const env = {
    ASSETS: { fetch: (req) => fetch(typeof req === "string" ? req : req.url) },
    NIEUWS: { get: async () => `${dag}\ntag\n${JSON.stringify(data)}` },
  };
  await page.context().route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort());
  await page.route("**/data.json", (route) => route.fulfill({ json: data }));
  const antwoord = (functie) => async (route) => {
    const r = await functie.onRequestGet({ request: new Request(route.request().url()), env, waitUntil() {} });
    await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
  };
  await page.route((url) => url.origin === BASIS && url.pathname === "/", antwoord(home));
  await page.route("**/bericht/**", antwoord(bericht));
  return {
    pad: artikel.artikelPad(data.items[0], dag),
    politiek: artikel.artikelPad(data.items[1], dag),
    oudId: artikel.oudeLinkId(BRON),
  };
}

async function metadata(page, pad, title, robots) {
  await expect(page).toHaveURL(BASIS + pad);
  await expect(page).toHaveTitle(title);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", SITE + pad.split("?")[0]);
  const tag = page.locator('meta[name="robots"]');
  if (robots) await expect(tag).toHaveAttribute("content", robots);
  else await expect(tag).toHaveCount(0);
}

test.describe("zonder JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("interne koppen op de voorpagina, uitgeverslinks op het artikel", async ({ page }) => {
    const { pad, politiek } = await serveer(page);
    expect((await page.goto("/")).status()).toBe(200);
    await metadata(page, "/", HOME);
    const kop = page.locator(`noscript a[href="${pad}"]`);
    await expect(kop).toHaveText(TITEL);
    await expect(page.locator('noscript a[href^="/bericht/"]')).toHaveCount(2);
    await expect(page.locator(`noscript a[href="${BRON}"]`)).toHaveCount(0);
    await expect(page.locator('noscript a[href="/vandaag"]')).toBeVisible();
    await expect(page.locator('noscript a[href="/over"]')).toBeVisible();
    const [respons] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === pad),
      kop.click(),
    ]);
    expect(respons.status()).toBe(200);
    await metadata(page, pad, `${TITEL} – Nieuws in Kort`, "max-image-preview:large");
    await expect(page.getByRole("link", { name: "Testbron" })).toHaveAttribute("href", BRON);
    expect((await page.goto(politiek)).status()).toBe(200);
    await metadata(page, politiek, "Kamer stemt over huurregels – Nieuws in Kort", "noindex");
  });
});

for (const [breedte, thema] of [[390, "light"], [390, "dark"], [1440, "light"], [1440, "dark"]]) {
  test(`vaste artikelroute met JavaScript op ${breedte}px (${thema})`, async ({ page }) => {
    await page.setViewportSize({ width: breedte, height: 900 });
    await page.addInitScript((kleur) => localStorage.setItem("nieuwsinkort-thema", kleur), thema);
    const { pad, politiek, oudId } = await serveer(page);
    expect((await page.goto("/")).status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("data-theme", thema);
    const kop = page.locator(`#root a[href="${pad}"]`).first();
    await expect(kop).toBeVisible();
    await metadata(page, "/", HOME);
    await kop.click();
    await expect(page.locator("article.detail")).toBeVisible();
    await metadata(page, pad, `${TITEL} – Nieuws in Kort`, "max-image-preview:large");
    await page.goBack();
    await expect(page.locator("article.detail")).toHaveCount(0);
    await metadata(page, "/", HOME);
    expect((await page.goto(`/?a=1#/bericht/${oudId}`)).status()).toBe(200);
    await expect(page.locator("article.detail")).toBeVisible();
    await metadata(page, `${pad}?a=1`, `${TITEL} – Nieuws in Kort`, "max-image-preview:large");
    expect((await page.reload()).status()).toBe(200);
    await expect(page.locator("article.detail")).toBeVisible();
    await metadata(page, `${pad}?a=1`, `${TITEL} – Nieuws in Kort`, "max-image-preview:large");
    expect((await page.goto(politiek)).status()).toBe(200);
    await expect(page.locator("article.detail")).toBeVisible();
    await metadata(page, politiek, "Kamer stemt over huurregels – Nieuws in Kort", "noindex");
  });
}
