import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error Het deployscript draait rechtstreeks in Node als JavaScript.
import { behoudAssets } from "../../scripts/behoud-assets.mjs";
import { onRequestGet } from "../../functions/index";

const live = "https://nieuwsinkort.nl";
const vorige = "https://f9192831.nieuwsinkort.pages.dev";
const huidige = "https://64f9de05.nieuwsinkort.pages.dev";
const manifest = "asset-manifest.json";
const week = 7 * 86400_000;
const nu = Date.now();
// Uit de foutmelding voor productiebuild 5c623ab5.
const bronnen = "sheet-CsncDpkl.js", filters = "filters-blad-CfLyAULE.js";
const index = "index-Ab123456.js", nieuwIndex = "index-Ac123456.js";
const css = "uitgesteld-AB123456-s419.css";
const html = (chunk: string) => `<!doctype html><script type="module" src="/assets/${chunk}"></script><noscript></noscript>`;

async function metBuild(hoofd: string, test: (map: string) => Promise<void>) {
  const map = await mkdtemp(join(tmpdir(), "nik-assets-"));
  try {
    await mkdir(join(map, "assets"));
    await writeFile(join(map, "assets", hoofd), "export const lokaal = true;");
    await test(map);
  } finally {
    await rm(map, { recursive: true, force: true });
  }
}

function netwerk(routes: Map<string, () => Response>, bezocht: string[] = []): typeof fetch {
  return async (url, opties) => {
    assert.equal(opties?.redirect, "error");
    bezocht.push(String(url));
    const antwoord = routes.get(String(url));
    assert.ok(antwoord, `Onverwacht netwerkverzoek: ${url}`);
    return antwoord();
  };
}

const pagina = (chunk: string) => () => new Response(html(chunk), { headers: { "content-type": "text/html" } });
const asset = (inhoud: string, type = "text/javascript") => () => new Response(inhoud, { headers: { "content-type": type } });
const lees = async (map: string) => JSON.parse(await readFile(join(map, manifest), "utf8"));

await metBuild(nieuwIndex, async (map) => {
  const oudIndex = "index-XY123456.js";
  const routes = new Map([
    [`${live}/${manifest}`, () => new Response(null, { status: 404 })],
    [`${live}/`, pagina(index)],
    [`${huidige}/`, pagina(index)],
    [`${vorige}/`, pagina(oudIndex)],
    [`${huidige}/assets/${index}`, asset(`import("./${nieuwIndex}");`)],
    [`${vorige}/assets/${oudIndex}`, asset(`const deps=["${css}"]; import("./${bronnen}");`)],
    [`${vorige}/assets/${bronnen}`, asset(`import("./${filters}");`)],
    [`${vorige}/assets/${filters}`, asset("export {};")],
    [`${vorige}/assets/${css}`, asset("body{}", "text/css")],
  ]);
  await behoudAssets(map, netwerk(routes), nu);
  const eerste = await lees(map);
  assert.deepEqual(eerste.assets, {
    [nieuwIndex]: null, [index]: nu + week, [oudIndex]: nu + week,
    [bronnen]: nu + week, [filters]: nu + week, [css]: nu + week,
  });
  assert.equal(await readFile(join(map, "assets", nieuwIndex), "utf8"), "export const lokaal = true;");

  const opvolger = "index-NB123456.js";
  const manifestRoute = `${live}/${manifest}`;
  const vanafLive = new Map<string, () => Response>([[manifestRoute, () => Response.json(eerste)]]);
  for (const naam of Object.keys(eerste.assets)) {
    vanafLive.set(`${live}/assets/${naam}`, naam === css ? asset("body{}", "text/css") : asset("export {};"));
  }
  await metBuild(opvolger, async (volgende) => {
    await behoudAssets(volgende, netwerk(vanafLive), nu + 86400_000);
    const tweede = await lees(volgende);
    assert.equal(tweede.assets[bronnen], nu + week);
    assert.equal(tweede.assets[filters], nu + week);
    assert.equal(tweede.assets[nieuwIndex], nu + week + 86400_000);
    assert.equal(tweede.assets[opvolger], null);

    await metBuild(opvolger, async (laatste) => {
      const gezien: string[] = [];
      vanafLive.set(manifestRoute, () => Response.json(tweede));
      await behoudAssets(laatste, netwerk(vanafLive, gezien), nu + week);
      assert.deepEqual(gezien, [manifestRoute, `${live}/assets/${nieuwIndex}`]);
      assert.deepEqual((await lees(laatste)).assets, { [opvolger]: null, [nieuwIndex]: nu + week + 86400_000 });
    });
  });
});

await metBuild(nieuwIndex, async (map) => {
  const route = `${live}/${manifest}`, download = `${live}/assets/${bronnen}`;
  const urls: string[] = [];
  const routes = new Map([[route, () => Response.json({ versie: 1, assets: { "../sheet-CsncDpkl.js": null } })]]);
  await assert.rejects(behoudAssets(map, netwerk(routes, urls), nu), /Ongeldige assetregel/);
  assert.deepEqual(urls, [route]);
  routes.set(route, () => Response.json({ versie: 1, assets: { [bronnen]: null } }));
  for (const antwoord of [
    asset("<html>404</html>", "text/html"),
    asset("<!doctype html>"),
    asset(" ".repeat(4 * 1024 * 1024 + 1)),
    () => Response.redirect("https://127.0.0.1/"),
  ]) {
    routes.set(download, antwoord);
    await assert.rejects(behoudAssets(map, netwerk(routes), nu), /Ongeldig antwoord|Geen geldige asset|Bestandslimiet/);
    await assert.rejects(readFile(join(map, "assets", bronnen)), { code: "ENOENT" });
  }
});

const opslag = new Map([
  [`${live}/?v=2812`, new Response(html(filters))],
  [`${live}/`, new Response(html(bronnen))],
]);
Object.defineProperty(globalThis, "caches", { configurable: true, value: { default: {
  match: async (r: Request) => opslag.get(r.url)?.clone(),
  put: async (r: Request, antwoord: Response) => { opslag.set(r.url, antwoord); },
} } });
let sjablonen = 0;
const bezoek = async (chunk: string, datum?: string) => {
  const antwoord = await onRequestGet({
    request: new Request(`${live}/?thema=donker`),
    env: { ASSETS: { fetch: async (r) => {
      switch (new URL(String(r instanceof Request ? r.url : r)).pathname) {
        case "/version.json": return datum ? Response.json({ commit: "a".repeat(40), datum }) : new Response(null, { status: 404 });
        case "/data.json": return Response.json({ items: [], filmpjes: [], gegenereerd: new Date(nu).toISOString() });
        case "/": sjablonen++; return new Response(html(chunk), { headers: { "Content-Type": "text/html" } });
        default: throw new Error("Onverwachte assetaanvraag");
      }
    } } },
    waitUntil: () => {},
  });
  assert.equal(antwoord.headers.get("Cache-Control"), "private, no-cache");
  return antwoord.text();
};
const eersteDatum = new Date(nu - 1000).toISOString(), tweedeDatum = new Date(nu).toISOString();
assert.ok((await bezoek(index, eersteDatum)).includes(index));
assert.ok((await bezoek(nieuwIndex, eersteDatum)).includes(index));
assert.ok((await bezoek(nieuwIndex, tweedeDatum)).includes(nieuwIndex));
assert.ok((await bezoek(bronnen)).includes(bronnen));
assert.equal(sjablonen, 3);
assert.equal(opslag.size, 4);
console.log("✓ #1606: overgang, begrensd assetbehoud en homepagecache per build");
