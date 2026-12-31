// Axe-controle (#584) op de server-gerenderde pagina's /vandaag en /bericht/… in licht en donker: 0 serious/critical.
// De echte Pages Functions (met esbuild gebundeld) leveren de HTML; externe verzoeken zijn geblokkeerd, geen AI.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { build } from "esbuild";

const BASIS = "http://127.0.0.1:4173";
const nu = new Date();
const dag = nu.toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
const item = { geverifieerd: true, kop: "Verdachten aangehouden voor mishandeling", ai: "Twee verdachten zijn aangehouden.", samenvatting: "De politie zocht al langer.", punten: ["Eerste punt over de zaak", "Tweede punt over de aanhouding"], cat: "nl", tijd: "10:00", t: nu.getTime(), bronnen: [{ site: "NOS", href: "https://nos.nl/artikel/1" }, { site: "NU.nl", href: "https://nu.nl/artikel/2" }] };
let bericht, vandaag, artikelid;
test.use({ launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ["--no-sandbox"] } });

test.beforeAll(async () => {
  const bundel = async (bestand) => {
    const { outputFiles } = await build({ entryPoints: [bestand], bundle: true, platform: "browser", format: "esm", write: false, plugins: [{ name: "wasm-stub", setup(b) { b.onResolve({ filter: /\.wasm$/ }, (a) => ({ path: a.path, namespace: "wasm-stub" })); b.onLoad({ filter: /.*/, namespace: "wasm-stub" }, () => ({ contents: "export default {};", loader: "js" })); } }], logLevel: "silent" });
    return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);
  };
  bericht = await bundel("functions/bericht/[[pad]].ts");
  vandaag = await bundel("functions/vandaag.ts");
  artikelid = await bundel("src/artikelid.ts");
});

async function serveer(page) {
  const statisch = await (await fetch(`${BASIS}/data.json`)).json();
  const data = { ...statisch, gegenereerd: nu.toISOString(), items: [item, ...statisch.items] };
  const env = { ASSETS: { fetch: (req) => fetch(typeof req === "string" ? req : req.url) }, NIEUWS: { get: async () => `${dag}\ntag\n${JSON.stringify(data)}` } };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, (route) => route.abort("blockedbyclient"));
  await page.route("**/data.json", (route) => route.fulfill({ json: data }));
  for (const [deel, functie] of [["/bericht/**", bericht], ["**/vandaag", vandaag]]) {
    await page.route(deel, async (route) => {
      const r = await functie.onRequestGet({ request: new Request(route.request().url()), env, waitUntil() {} });
      await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
    });
  }
  return artikelid.artikelPad(item, dag);
}

// Bekende app-bug (WCAG 2.5.3, label-content-name-mismatch): de merklink .brand heeft aria-label "Nieuws in het kort, naar de voorpagina",
// maar de zichtbare tekst is "Nieuws in Kort." (src/app-topbar.tsx). Alleen die ene overtreding op alleen dat element wordt hieronder
// uit de hoofdtest gefilterd en apart bewaakt met test.fail; alle andere serious/critical-overtredingen laten de test falen.
const BEKEND = (v, n) => v.id === "label-content-name-mismatch" && /\bclass="brand(?:\s|")/.test(n.html);
const analyseer = async (page) => {
  const resultaat = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return resultaat.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
};
const open = async (page, schema, naam) => {
  await page.emulateMedia({ colorScheme: schema });
  const pad = await serveer(page);
  await page.goto(naam === "vandaag" ? "/vandaag" : pad);
  await expect(page.locator(naam === "vandaag" ? "h1" : "article.detail .d-lead")).toBeVisible();
  // wacht tot entree-animaties klaar zijn: axe meet anders tussenkleuren (fade) als contrastfout
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {}))));
};

for (const schema of ["light", "dark"]) {
  for (const naam of ["vandaag", "bericht"]) {
    test(`${naam} (${schema}): 0 serious/critical (op de bekende .brand-overtreding na)`, async ({ page }) => {
      await open(page, schema, naam);
      const ernstig = (await analyseer(page)).map((v) => ({ ...v, nodes: v.nodes.filter((n) => !BEKEND(v, n)) })).filter((v) => v.nodes.length);
      expect(ernstig.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
  // Moet falen zolang de bug bestaat (test.fail); slaagt hij ooit, dan is de bug opgelost en moeten deze test en de BEKEND-uitzondering weg.
  test(`bericht (${schema}): merklink .brand heeft een toegankelijke naam die de zichtbare tekst bevat (bekende bug)`, async ({ page }) => {
    test.fail(true, "Bekende app-bug: aria-label van .brand bevat de zichtbare tekst 'Nieuws in Kort.' niet (WCAG 2.5.3)");
    await open(page, schema, "bericht");
    const ernstig = (await analyseer(page)).flatMap((v) => v.nodes.filter((n) => BEKEND(v, n)).map(() => v.id));
    expect(ernstig).toEqual([]);
  });
}
