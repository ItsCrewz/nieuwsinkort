// Vul alleen de uploadmap aan, nadat de nieuwe build is gecontroleerd.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const LIVE = "https://nieuwsinkort.nl";
const INCIDENT = "https://f9192831.nieuwsinkort.pages.dev";
const OVERGANG = [
  "https://64f9de05.nieuwsinkort.pages.dev",
  INCIDENT,
  LIVE,
];
const MANIFEST = "asset-manifest.json";
const WEEK = 7 * 24 * 60 * 60 * 1000;
const MAX_BESTANDEN = 512;
const MAX_BESTAND = 4 * 1024 * 1024;
const MAX_TOTAAL = 32 * 1024 * 1024;
const TYPEN = {
  js: ["text/javascript", "application/javascript"],
  css: ["text/css"],
  svg: ["image/svg+xml"],
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  webp: ["image/webp"],
  avif: ["image/avif"],
  woff2: ["font/woff2"],
};
const NAAM = `[A-Za-z0-9][A-Za-z0-9_.-]{0,100}-[A-Za-z0-9_-]{8}(?:-s419)?\\.(?:${Object.keys(TYPEN).join("|")})`;
const bestandspatroon = new RegExp(`^${NAAM}$`);
// Vite gebruikt absolute en relatieve paden, en kale namen in de preloadtabel.
const verwijzingen = new RegExp(`["'(\\x60](?:/assets/|\\./|assets/)?(${NAAM})(?=["')\\x60])`, "g");
const htmlAssets = new RegExp(`<(?:script|link)\\b[^>]*?\\s(?:src|href)=["']/assets/(${NAAM})["']`, "gi");

function extensie(naam) {
  return naam.split(".").at(-1);
}

async function publiek(haal, oorsprong, pad, typen, limiet, signaal, magOntbreken = false) {
  const url = `${oorsprong}/${pad}`;
  const r = await haal(url, {
    redirect: "error", cache: "no-store",
    signal: AbortSignal.any([signaal, AbortSignal.timeout(8000)]),
  });
  const type = r.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (r.status === 404 && magOntbreken) {
    await r.body?.cancel();
    return null;
  }
  if (r.status !== 200 || !typen.includes(type) || !r.body || Number(r.headers.get("content-length")) > limiet) {
    await r.body?.cancel();
    throw new Error(`Ongeldig antwoord voor ${url} (HTTP ${r.status}, ${type ?? "geen contenttype"})`);
  }
  const lezer = r.body.getReader(), delen = [];
  let lengte = 0;
  try {
    for (;;) {
      const { done, value } = await lezer.read();
      if (done) break;
      lengte += value.byteLength;
      if (lengte > limiet) throw new Error(`Bestandslimiet overschreden voor ${url}`);
      delen.push(value);
    }
  } catch (fout) {
    await lezer.cancel().catch(() => {});
    throw fout;
  }
  const inhoud = Buffer.concat(delen, lengte);
  if (!lengte || (pad.startsWith("assets/") && /^(js|css)$/.test(extensie(pad))
    && /^\s*<(?:!|[a-z])/i.test(inhoud.toString("utf8")))) {
    throw new Error(`Geen geldige asset voor ${url}`);
  }
  return inhoud;
}

function leesManifest(inhoud, nu) {
  const { versie, assets } = JSON.parse(inhoud.toString("utf8"));
  if (versie !== 1 || !assets || typeof assets !== "object" || Array.isArray(assets)) {
    throw new Error("Ongeldig productie-assetmanifest");
  }
  const regels = Object.entries(assets);
  if (!regels.length) throw new Error("Ongeldig aantal assets in productiemanifest");
  for (const [naam, vervalt] of regels) {
    if (!bestandspatroon.test(naam) || (vervalt !== null
      && (!Number.isSafeInteger(vervalt) || vervalt > nu + WEEK))) {
      throw new Error("Ongeldige assetregel in productiemanifest");
    }
  }
  return regels;
}

export async function behoudAssets(map, haal = fetch, nu = Date.now()) {
  const assetmap = join(map, "assets");
  const nieuw = (await readdir(assetmap, { withFileTypes: true }))
    .filter((bestand) => bestand.isFile() && bestandspatroon.test(bestand.name))
    .map((bestand) => bestand.name);
  if (!nieuw.length || nieuw.length > MAX_BESTANDEN) throw new Error("Ongeldig aantal assets in de nieuwe build");
  const assets = new Map(nieuw.map((naam) => [naam, null]));
  const signaal = AbortSignal.timeout(90000);
  const manifest = await publiek(haal, LIVE, MANIFEST, ["application/json"], 128 * 1024, signaal, true);
  let totaal = 0;
  async function bewaar(naam, oorsprong, vervalt) {
    const doel = join(assetmap, naam);
    if (assets.has(naam)) return readFile(doel);
    if (assets.size >= MAX_BESTANDEN) throw new Error("Limiet voor het aantal assets overschreden");
    const inhoud = await publiek(haal, oorsprong, `assets/${naam}`, TYPEN[extensie(naam)], Math.min(MAX_BESTAND, MAX_TOTAAL - totaal), signaal);
    await writeFile(doel, inhoud, { flag: "wx" });
    totaal += inhoud.length;
    assets.set(naam, vervalt);
    return inhoud;
  }

  if (manifest) {
    const regels = leesManifest(manifest, nu).filter(([naam]) => !assets.has(naam));
    const huidig = regels.filter(([, vervalt]) => vervalt === null);
    const ruimte = MAX_BESTANDEN - assets.size - huidig.length;
    if (ruimte < 0) throw new Error("Limiet voor het aantal assets overschreden");

    // Reserveer eerst plaats voor open tabbladen van de huidige productie.
    const historisch = regels
      .filter(([, vervalt]) => vervalt !== null && vervalt > nu)
      .sort((a, b) => b[1] - a[1])
      .slice(0, ruimte);
    for (const [naam] of huidig) await bewaar(naam, LIVE, nu + WEEK);
    for (const [naam, vervalt] of historisch) await bewaar(naam, LIVE, vervalt);
  } else {
    for (const oorsprong of OVERGANG) {
      const html = await publiek(haal, oorsprong, "", ["text/html"], MAX_BESTAND, signaal);
      const tags = html.toString("utf8").matchAll(htmlAssets);
      const namen = new Set(Array.from(tags, (treffer) => treffer[1]));
      if (!namen.size) throw new Error(`Geen assets gevonden op ${oorsprong}`);
      // Deze twee chunks gaven op productie een 404 bij openstaande tabbladen.
      if (oorsprong === INCIDENT) {
        namen.add("sheet-CsncDpkl.js");
        namen.add("filters-blad-CfLyAULE.js");
      }
      for (const naam of namen) {
        const inhoud = await bewaar(naam, oorsprong, nu + WEEK);
        if (!/^(js|css)$/.test(extensie(naam))) continue;
        for (const treffer of inhoud.toString("utf8").matchAll(verwijzingen)) namen.add(treffer[1]);
      }
    }
  }
  await writeFile(join(map, MANIFEST), JSON.stringify({ versie: 1, assets: Object.fromEntries(assets) }) + "\n");
  console.log(`Oude assets behouden: ${assets.size - nieuw.length} (${totaal} bytes)`);
}

if (process.argv[1] && basename(process.argv[1]) === "behoud-assets.mjs") {
  await behoudAssets(process.argv[2]);
}
