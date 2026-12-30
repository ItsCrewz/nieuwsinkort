// Speelt dezelfde controlekaarten na in productiecode uit de git-blobs van drie versies.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { posix } from "node:path";
import { build } from "esbuild";

const commits = {
  voor: "a192907566a830ff9274e5aa1a191977c6a3d58a",
  na: "7aaf500f791dcd51a6e4f73d20167e5faf04dec5",
  main: "4488ad7afee7daec9153f3278e34a78c199e9189",
};
const bestand = "tests/fixtures/1620/historische-uitkomsten.json";
const json = (pad) => JSON.parse(readFileSync(pad, "utf8"));
const nu = Date.parse("2026-12-29T11:00:00Z");
const uitgesloten = "uitgesloten";
const behouden = "behouden";
const klopt = (verwacht, uitkomst) => verwacht === behouden ? uitkomst !== uitgesloten : verwacht === uitkomst;

export function controlegevallen() {
  const review = json("tests/fixtures/1599-review-rubrieken.json");
  const invoer = [];
  const maak = (id, kop, verwacht, cat, opties = {}) => {
    const { href = "https://www.nu.nl/algemeen/123/nieuws.html", site = "NU.nl", ...tekst } = opties;
    const kaart = {
      id: "review-1599", kop, cat, t: nu - 60e3, tijd: "11:59", geverifieerd: true, punten: [],
      ai: "De betrokkenen gaven een toelichting op het besluit.",
      samenvatting: "Volgens de eerste berichten wordt later deze week meer informatie verwacht.",
      bronnen: [{ site, href, ft: kop }], ...tekst,
    };
    invoer.push({ id, geval: JSON.stringify([kop, verwacht]), kaart, verwacht, herkomst: "tests/fixtures/1599-review-rubrieken.json" });
  };
  for (const [groep, verwacht, begincats] of [
    ["auto", "auto", ["auto", "nl"]], ["incidenten", "nl", ["auto", "nl"]],
    ["nieuws", behouden, ["nl"]], ["promotie", uitgesloten, ["nl"]],
  ]) {
    review[groep].forEach((kop, n) => {
      for (const cat of begincats) maak(`${groep[0]}${n + 1}-${cat}`, kop, verwacht, cat);
    });
  }
  review.regio.forEach(({ kop, samenvatting, cat }, n) => {
    const href = "https://www.nu.nl/binnenland/123/nieuws.html";
    maak(`r${n + 1}-sam`, kop, cat, "nl", { href, samenvatting });
    maak(`r${n + 1}-ai`, kop, cat, "nl", { href, ai: samenvatting });
    // Deze varianten hebben een verschillende route voor opgeslagen kaarttekst.
  });
  const opname = json("tests/fixtures/1616/respons-2912-1745.json");
  for (const id of ["89dgmw7q", "2p5x7mrd"]) {
    const i = opname.items.find((i) => i.id === id);
    if (!i) throw new Error(`Opname #1599 mist ${id}`);
    maak(id, i.kop, "buitenland", "nl", { ai: i.ai, samenvatting: i.samenvatting, bronnen: i.bronnen });
    invoer.at(-1).herkomst = "tests/regressie/1599-achtergrond-oproepen-politie.test.ts (echte kaarten, opname 29 december)";
  }
  for (const [pad, id] of [
    ["tests/fixtures/1469-meting/data.json", "29h8whij"],
    ["tests/fixtures/1616/respons-2912-1130.json", "0mnom7f4"],
  ]) {
    const i = json(pad).items.find((i) => i.id === id);
    if (!i) throw new Error(`Promotiekaart ontbreekt: ${id}`);
    maak(id, i.kop, uitgesloten, "nl", { ai: i.ai, samenvatting: i.samenvatting, bronnen: i.bronnen });
    invoer.at(-1).herkomst = `${pad} (gepubliceerde puzzelpagina van de uitgever)`;
  }
  return invoer;
}

const sha = (invoer) => createHash("sha256").update(JSON.stringify(invoer)).digest("hex");

async function speel(invoer, commit) {
  const cache = new Map();
  const lees = (pad) => {
    if (!cache.has(pad)) {
      let inhoud;
      try {
        inhoud = commit ? execFileSync("git", ["show", `${commit}:${pad}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) : readFileSync(pad, "utf8");
      } catch (e) {
        if (commit && e.status !== 128) throw e;
        if (!commit && !["ENOENT", "EISDIR"].includes(e.code)) throw e;
      }
      cache.set(pad, inhoud);
    }
    return cache.get(pad);
  };
  const nodig = (pad) => {
    const inhoud = lees(pad);
    if (inhoud === undefined) throw new Error(`Bronbestand ontbreekt: ${commit ?? "werkboom"}:${pad}`);
    return inhoud;
  };
  const ophalen = nodig("worker/src/ophalen.ts");
  const promotie = ophalen.includes("isPromotie(e.t, e.l, e.s)") ? "isPromotie(kop, href, beschrijving)" :
    ophalen.includes("isPuzzelLink(e.l)") ? "isPuzzelLink(href)" : null;
  if (!promotie) throw new Error("Onbekende promotie-aanroep in Worker");
  const media = nodig("worker/src/run-media.ts");
  const regels = media.slice(media.indexOf("// Na de AI-stap"), media.indexOf("// Sport kan pas hier samenkomen")).split("\n");
  const sport = regels.filter((r) => r.trim().startsWith("for (const i of items)"));
  if (sport.length < 2) throw new Error("Onbekende rubriekaanroepen in Worker");
  const regio = media.split("\n").find((r) => r.trim().startsWith("const buitenland = k.cat"));
  if (!regio) throw new Error("Onbekende buitenlandcontrole in Worker");
  const browser = nodig("src/app-data.ts").split("\n").find((r) => r.trim().startsWith("d.items = d.items.map(herindeel)")) ?? "";
  const toegang = `
    import * as puzzel from "./worker/src/puzzel";
    import { herindeelSport, sportCatItem } from "./worker/src/sportcat";
    import { herindeelShow } from "./worker/src/showcat";
    import { herindeel, isBuitenland, opgeslagenNederlandsOnderwerp } from "./src/regio";
    import { magPubliceren } from "./src/publicatie";
    import { berekenBody } from "./src/dagdata";
    import { valideer } from "./src/valideer";
    import { schoon } from "./src/schoon";
    import { normLink } from "./worker/src/cluster";
    export async function speel(i, nu, uitgesloten) {
      const feed = i.bronnen[0];
      const kop = feed.ft || i.kop, href = feed.href, beschrijving = feed.fd || "";
      const k = { cat: i.cat, c: [{ t: kop, href, s: beschrijving, cat: i.cat }] };
      const s = i, buitenL = new Set();
      let worker = uitgesloten;
      if (!puzzel.${promotie}) {
        herindeelSport(k);
        herindeelShow(k);
        ${regio}
        if (buitenland) k.cat = "buitenland";
        const item = { ...i, cat: k.cat };
        if (magPubliceren(item)) {
          const items = [item];
          ${sport.join("\n")}
          worker = item.cat;
        }
      }
      const data = { gegenereerd: new Date(nu).toISOString(), datum: "2026-12-29", filmpjes: [], items: [i] };
      const respons = JSON.parse(await berekenBody(data, null, null, nu));
      const d = schoon(valideer({ ...respons, filmpjes: respons.filmpjes ?? [] }).data);
      ${browser}
      return { worker, api: respons.items[0]?.cat ?? uitgesloten, frontend: d.items[0]?.cat ?? uitgesloten };
    }
  `;
  const bundel = await build({
    stdin: { contents: toegang, resolveDir: process.cwd(), sourcefile: "rubriek-replay.ts", loader: "ts" },
    bundle: true, platform: "node", format: "esm", write: false, logLevel: "silent",
    plugins: [{
      name: "git-code",
      setup(b) {
        b.onResolve({ filter: /^\./ }, (a) => {
          const pad = posix.join(a.namespace === "git" ? posix.dirname(a.importer) : "", a.path);
          const gevonden = [pad, `${pad}.ts`, `${pad}.tsx`, `${pad}/index.ts`].find((f) => lees(f) !== undefined);
          if (!gevonden) throw new Error(`Import ontbreekt: ${pad}`);
          return { path: gevonden, namespace: "git" };
        });
        b.onLoad({ filter: /.*/, namespace: "git" }, (a) => ({
          contents: nodig(a.path), loader: a.path.endsWith(".json") ? "json" : a.path.endsWith(".tsx") ? "tsx" : "ts",
          resolveDir: process.cwd(),
        }));
      },
    }],
  });
  const mod = await import("data:text/javascript;base64," + Buffer.from(bundel.outputFiles[0].text).toString("base64"));
  const resultaten = [];
  const klok = Date.now;
  const echteFetch = globalThis.fetch;
  Date.now = () => nu;
  globalThis.fetch = () => { throw new Error("Netwerkverzoek tijdens historische meting"); };
  try {
    for (const { kaart } of invoer) resultaten.push(await mod.speel(kaart, nu, uitgesloten));
  } finally {
    Date.now = klok;
    globalThis.fetch = echteFetch;
  }
  return resultaten;
}

export async function vergelijkHistorie(groepeerWissels, herbouw = false) {
  const invoer = controlegevallen();
  const invoerSha256 = sha(invoer);
  let basis;
  if (herbouw) {
    const versies = {};
    for (const [naam, commit] of Object.entries(commits)) versies[naam] = { commit, resultaten: await speel(invoer, commit) };
    basis = { invoerSha256, ids: invoer.map((r) => r.id), versies };
    writeFileSync(bestand, JSON.stringify(basis, null, 2) + "\n");
  } else {
    basis = json(bestand);
    if (basis.invoerSha256 !== invoerSha256 || basis.ids.length !== invoer.length || basis.ids.some((id, n) => id !== invoer[n].id)) {
      throw new Error("Historische fixture hoort bij andere controlekaarten");
    }
    for (const [naam, commit] of Object.entries(commits)) {
      if (basis.versies[naam]?.commit !== commit || basis.versies[naam].resultaten.length !== invoer.length) {
        throw new Error(`Historische fixture is onvolledig voor ${naam}`);
      }
    }
  }
  const versies = { ...basis.versies, werkboom: { commit: null, resultaten: await speel(invoer, null) } };
  const lagen = ["worker", "api", "frontend"];
  const bronVan = (r) => r.kaart.bronnen.map((b) => b.site);
  const perGeval = new Map();
  for (const [n, r] of invoer.entries()) {
    if (!perGeval.has(r.geval)) perGeval.set(r.geval, []);
    perGeval.get(r.geval).push({ ...r, n });
  }
  const groepen = [...perGeval.values()];
  const rubrieken = groepen.filter(([r]) => r.verwacht !== uitgesloten && r.verwacht !== behouden);
  const promotie = groepen.filter(([r]) => r.verwacht === uitgesloten);
  const behoud = groepen.filter(([r]) => r.verwacht === behouden);
  const metingen = Object.fromEntries(Object.entries(versies).map(([naam, { commit, resultaten }]) => [naam, {
    commit,
    lagen: Object.fromEntries(lagen.map((laag) => {
      const mis = (uitslagen, r) => !klopt(r.verwacht, uitslagen[r.n][laag]);
      const fouten = groepen.flatMap((g) => {
        const r = g.find((r) => mis(resultaten, r));
        return r ? [{ id: r.id, van: resultaten[r.n][laag], naar: r.verwacht, bronnen: bronVan(r) }] : [];
      });
      const goed = (gevallen) => gevallen.filter((g) => !g.some((r) => mis(resultaten, r))).length;
      const vergelijk = (basisnaam) => {
        const eerder = versies[basisnaam].resultaten;
        const eerderJuist = groepen.filter((g) => g.some((r) => !mis(eerder, r)));
        const ids = eerderJuist.flatMap((g) => {
          const r = g.find((r) => !mis(eerder, r) && mis(resultaten, r));
          return r ? [r.id] : [];
        });
        return { aantal: ids.length, eerderJuist: eerderJuist.length, ids };
      };
      const rubriekJuist = goed(rubrieken);
      return [laag, {
        juist: groepen.length - fouten.length, totaal: groepen.length, onbekend: 0,
        rubriekJuist, rubriekTotaal: rubrieken.length, doelRubriek98: rubriekJuist / rubrieken.length >= 0.98,
        promotieUitgesloten: goed(promotie), promotieTotaal: promotie.length,
        nieuwsBehouden: goed(behoud), nieuwsTotaal: behoud.length,
        regressiesSindsVoor: vergelijk("voor"), regressiesSindsNa: vergelijk("na"),
        verwisselingen: groepeerWissels(fouten), foutIds: fouten.map((f) => f.id),
      }];
    })),
    workerFrontend: (() => {
      const verschillen = groepen.flatMap((g) => {
        const r = g.find(({ n }) => resultaten[n].worker !== resultaten[n].frontend);
        return r ? [{ id: r.id, van: resultaten[r.n].worker, naar: resultaten[r.n].frontend, bronnen: bronVan(r) }] : [];
      });
      return { verschillend: verschillen.length, vergeleken: groepen.length, wissels: groepeerWissels(verschillen) };
    })(),
  }]));
  const controles = invoer.map(({ id, verwacht, herkomst }, n) => ({
    id, verwacht, herkomst, uitkomsten: Object.fromEntries(Object.entries(versies).map(([naam, v]) => [naam, v.resultaten[n]])),
  }));
  return { referentie: "bestaande regressieverwachtingen en NRC-padcontrole (één referentie per geval)", invoerSha256, metingen, controles };
}
