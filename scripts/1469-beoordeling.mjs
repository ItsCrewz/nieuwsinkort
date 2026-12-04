import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const lees = (pad) => JSON.parse(readFileSync(pad, "utf8"));
const schrijf = (pad, data) => writeFileSync(pad, `${JSON.stringify(data, null, 2)}\n`);
const [actie, ...args] = process.argv.slice(2);
try {
  if (actie === "export" && args.length === 2) {
    const data = lees(args[0]);
    if (!Array.isArray(data.items) || !data.items.length || typeof data.gegenereerd !== "string") throw Error();
    const voor = lees("data/1469/ai-voorlopig.json");
    if (voor.status !== "VOORLOPIG - niet definitief") throw Error();
    const ids = new Set();
    const items = data.items.map((item) => {
      if (typeof item.id !== "string" || !item.id.trim() || ids.has(item.id) || typeof item.cat !== "string" || !item.cat.trim() || !Array.isArray(item.bronnen) || !item.bronnen.length || item.bronnen.some((b) => typeof b.site !== "string" || !b.site.trim() || typeof b.href !== "string" || !b.href.trim())) throw Error();
      ids.add(item.id);
      const rubriek = voor.rubrieken[item.id];
      return { aiVoorbeoordelingVOORLOPIG: { status: voor.status, oordeel: rubriek?.oordeel ?? null, reden: rubriek?.reden ?? "Onvoldoende beoordeeld; menselijke beoordeling nodig." }, id: item.id, kop: item.kop, ai: item.ai, samenvatting: item.samenvatting, rubriek: item.cat, tijd: item.t, bronnen: item.bronnen };
    });
    const clusters = items.filter((item) => new Set(item.bronnen.map((b) => b.site.trim().toLowerCase())).size >= 2).map((item) => ({ ...item, aiClusterVoorbeoordelingVOORLOPIG: { status: voor.status, onterecht: voor.clusters[item.id]?.onterecht ?? null, reden: voor.clusters[item.id]?.reden ?? "Oorspronkelijke bronkoppen ontbreken; onvoldoende informatie voor een oordeel." } }));
    mkdirSync(args[1], { recursive: true });
    schrijf(join(args[1], "goudset.json"), { statusAiVoorbeoordeling: voor.status, gegenereerd: data.gegenereerd, items });
    schrijf(join(args[1], "clusterlijst.json"), { statusAiVoorbeoordeling: voor.status, gegenereerd: data.gegenereerd, items: clusters });
    for (const naam of ["beoordelaar1", "beoordelaar2"]) {
      schrijf(join(args[1], `${naam}.json`), { soort: "mens", beoordelaar: "", rubrieken: items.map(({ id }) => ({ id, oordeel: null })), clusters: clusters.map(({ id }) => ({ id, onterecht: null })) });
    }
  } else if (actie === "meet" && args.length === 3) {
    const set = lees(args[0]);
    const beoordelingen = args.slice(1).map(lees);
    if (set.statusAiVoorbeoordeling !== "VOORLOPIG - niet definitief" || !Array.isArray(set.items) || set.items.some((i) => i.aiVoorbeoordelingVOORLOPIG?.status !== "VOORLOPIG - niet definitief") || beoordelingen.some((b) => b.soort !== "mens" || typeof b.beoordelaar !== "string" || !b.beoordelaar.trim()) || beoordelingen[0].beoordelaar.trim().toLowerCase() === beoordelingen[1].beoordelaar.trim().toLowerCase()) throw Error();
    const items = set.items;
    const clusters = items.filter((item) => new Set(item.bronnen.map((b) => b.site.trim().toLowerCase())).size >= 2);
    const valideer = (lijst, verwacht, veld, geldig) => {
      if (!Array.isArray(lijst) || lijst.length !== verwacht.length) throw Error();
      const map = new Map();
      for (const rij of lijst) {
        if (!rij || typeof rij.id !== "string" || map.has(rij.id) || !geldig(rij[veld])) throw Error();
        map.set(rij.id, rij[veld]);
      }
      if (verwacht.some(({ id }) => !map.has(id))) throw Error();
      return map;
    };
    const rubrieken = beoordelingen.map((b) => valideer(b.rubrieken, items, "oordeel", (v) => v === null || (typeof v === "string" && !!v.trim() && v === v.trim())));
    const clusterOordelen = beoordelingen.map((b) => valideer(b.clusters, clusters, "onterecht", (v) => v === null || typeof v === "boolean"));
    const bundel = await build({ entryPoints: ["src/rubriekmeting.ts", "src/samenvoegmeting.ts"], bundle: true, write: false, format: "esm", platform: "node", outdir: "out", logLevel: "silent" });
    const modules = await Promise.all(bundel.outputFiles.map((f) => import(`data:text/javascript;base64,${Buffer.from(f.text).toString("base64")}`)));
    const rubriekModule = modules.find((m) => m.meetRubrieken);
    const clusterModule = modules.find((m) => m.meetSamenvoegingen);
    const rijen = items.map(({ id, rubriek }) => ({ id, rubriek, beoordelaar1: rubrieken[0].get(id), beoordelaar2: rubrieken[1].get(id) }));
    let clusterVerschil = 0, clusterOnvolledig = 0, clusterOvereenstemming = 0;
    const clusterRijen = clusters.map(({ id, bronnen }) => {
      const a = clusterOordelen[0].get(id), b = clusterOordelen[1].get(id);
      if (a === null || b === null) clusterOnvolledig++; else if (a !== b) clusterVerschil++; else clusterOvereenstemming++;
      return { id, bronnen: new Set(bronnen.map((bron) => bron.site.trim().toLowerCase())).size, onterecht: a !== null && a === b ? a : null };
    });
    console.log(JSON.stringify({ rubrieken: rubriekModule.meetRubrieken(rijen), clusterOvereenstemming, clusterVerschil, clusterOnvolledig, aandeelClusterOvereenstemming: clusterOvereenstemming + clusterVerschil ? clusterOvereenstemming / (clusterOvereenstemming + clusterVerschil) : null, samenvoegingen: clusterModule.meetSamenvoegingen(clusterRijen) }, null, 2));
  } else throw Error();
} catch {
  console.error("Ongeldige opdracht of invoer; zie docs/1469-beoordeling.md.");
  process.exitCode = 1;
}
