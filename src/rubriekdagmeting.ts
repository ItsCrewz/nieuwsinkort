import { normLink } from "./linknorm";
import { officieleBronnen, rubriekBron, rubriekUitBronnen, rubriekUitKop, type RubriekBron } from "./rubriekreferentie";
import { meetRubrieken } from "./rubriekmeting";

export type RubriekKaart = { id: string; cat?: string; kop?: string; bronnen?: RubriekBron[] };
const lagen = ["worker", "api", "frontend"] as const;
type Laag = typeof lagen[number];
type Laagwaarden = Record<Laag, string | null>;

const tekst = (v: unknown) => typeof v === "string" && v.trim() && v === v.trim() ? v : null;
const links = (i: RubriekKaart) => (Array.isArray(i.bronnen) ? i.bronnen : [])
  .flatMap((b) => typeof b?.href === "string" && /^https?:\/\//i.test(b.href) ? [normLink(b.href)] : []);

export function groepeerWissels(rijen: { van: string; naar: string; bronnen: string[] }[]) {
  const groepen = new Map<string, { van: string; naar: string; aantal: number; perBron: Record<string, number> }>();
  for (const { van, naar, bronnen } of rijen) {
    const sleutel = JSON.stringify([van, naar]);
    const groep = groepen.get(sleutel) ?? { van, naar, aantal: 0, perBron: Object.create(null) };
    groep.aantal++;
    for (const bron of new Set(bronnen)) groep.perBron[bron] = (groep.perBron[bron] ?? 0) + 1;
    groepen.set(sleutel, groep);
  }
  return [...groepen.values()];
}

/** Meet de volledige publieke respons met per kaart hooguit één waarneming per laag. */
export function meetRubriekDag(kaarten: RubriekKaart[], frontend: ReadonlyMap<string, string | null>, uur: RubriekKaart[] | null) {
  const uniek = new Map<string, RubriekKaart>();
  for (const i of kaarten) {
    const eerste = uniek.get(i.id);
    if (!eerste) uniek.set(i.id, i);
    else if (eerste.cat !== i.cat) uniek.set(i.id, { ...eerste, cat: undefined });
  }
  const worker = new Map<string, RubriekKaart | null>();
  for (const i of uur ?? []) worker.set(i.id, worker.has(i.id) ? null : i);
  const rijen = [...uniek.values()].map((i) => {
    const bronnen = (Array.isArray(i.bronnen) ? i.bronnen : []).filter((b) => b && typeof b === "object").map((b) => ({
      href: typeof b.href === "string" ? b.href : undefined, site: typeof b.site === "string" ? b.site : undefined,
    }));
    const bronInvoer = bronnen.map(rubriekBron);
    const namen = [...new Set(bronInvoer.map(({ bron }, n) => bron?.naam || bronnen[n].site || "onbekende bron"))];
    const w = worker.get(i.id);
    const workerLinks = new Set(w ? links(w) : []);
    const zelfdeBron = w && links({ ...i, bronnen }).some((l) => workerLinks.has(l));
    const uitkomst: Laagwaarden = { worker: zelfdeBron ? tekst(w.cat) : null, api: tekst(i.cat), frontend: tekst(frontend.get(i.id)) };
    return {
      id: i.id, kopLabel: rubriekUitKop(typeof i.kop === "string" ? i.kop : ""), bronLabel: rubriekUitBronnen(bronnen), uitkomst,
      bronnen: namen.length ? namen : ["onbekende bron"],
      officieel: [...new Set(bronInvoer.map(({ host }) => host))],
      bronnenBuitenLijst: [...new Set(bronInvoer.flatMap(({ bron }, n) => bron ? [] : [bronnen[n].site || "onbekende bron"]))],
    };
  });

  const referenties = meetRubrieken(rijen.map((r) => ({ id: r.id, rubriek: r.uitkomst.api ?? "onbekend", beoordelaar1: r.kopLabel, beoordelaar2: r.bronLabel })));
  const vergelijkLaag = (laag: Laag) => {
    const scores = meetRubrieken(rijen.flatMap((r) => r.uitkomst[laag] === null ? [] : [
      { id: r.id, rubriek: r.uitkomst[laag], beoordelaar1: r.kopLabel, beoordelaar2: r.bronLabel },
    ]));
    const totaal = rijen.length;
    const ondergrens = totaal && scores.totaal ? scores.juist / totaal : null;
    const perBron = new Map<string, { kaarten: number; beoordeeld: number; juist: number }>();
    for (const r of rijen) {
      const label = r.uitkomst[laag];
      const beoordeeld = label !== null && r.kopLabel !== null && r.kopLabel === r.bronLabel;
      for (const bron of r.bronnen) {
      const telling = perBron.get(bron) ?? { kaarten: 0, beoordeeld: 0, juist: 0 };
        telling.kaarten++;
        if (beoordeeld) telling.beoordeeld++;
        if (beoordeeld && label === r.kopLabel) telling.juist++;
        perBron.set(bron, telling);
      }
    }
    return {
      juist: scores.juist, onjuist: scores.onjuist, beoordeeld: scores.overeenstemming,
      onbekend: totaal - scores.overeenstemming, zonderLaag: totaal - scores.totaal, totaal,
      aandeelJuist: scores.aandeelJuist, ondergrens,
      doel98: ondergrens === null || !scores.overeenstemming ? "onbekend" : ondergrens >= 0.98 ? "gehaald" : "niet gehaald",
      verwisselingen: groepeerWissels(rijen.flatMap((r) => {
        const label = r.uitkomst[laag];
        return label && r.kopLabel && r.kopLabel === r.bronLabel && label !== r.kopLabel
          ? [{ van: label, naar: r.kopLabel, bronnen: r.bronnen }] : [];
      })),
      perBron: Object.fromEntries(perBron),
    };
  };
  const tussen = (van: Laag, naar: Laag) => {
    const paren = rijen.flatMap((r) => {
      const a = r.uitkomst[van], b = r.uitkomst[naar];
      return a && b ? [{ van: a, naar: b, bronnen: r.bronnen, id: r.id }] : [];
    });
    const anders = paren.filter((p) => p.van !== p.naar);
    return { vergeleken: paren.length, onbekend: rijen.length - paren.length, verschillend: anders.length, ids: anders.map((p) => p.id), wissels: groepeerWissels(anders) };
  };
  return {
    referenties: {
      soort: "automatisch (kop en bronmetadata)", totaal: rijen.length, overeenstemming: referenties.overeenstemming,
      dubbelBeoordeeld: referenties.overeenstemming + referenties.verschil, verschil: referenties.verschil,
      onvolledig: referenties.onvolledig, aandeelOvereenstemming: referenties.aandeelOvereenstemming,
      verschillen: groepeerWissels(rijen.flatMap((r) => r.kopLabel && r.bronLabel && r.kopLabel !== r.bronLabel
        ? [{ van: r.kopLabel, naar: r.bronLabel, bronnen: r.bronnen }] : [])),
    },
    dubbeleInvoerIds: kaarten.length - rijen.length,
    workerOpname: uur === null ? "geen passende uur-export" : "passende uur-export",
    lagen: { worker: vergelijkLaag("worker"), api: vergelijkLaag("api"), frontend: vergelijkLaag("frontend") },
    laagverschillen: { workerFrontend: tussen("worker", "frontend"), workerApi: tussen("worker", "api"), apiFrontend: tussen("api", "frontend") },
    officieel: officieleBronnen.map(({ host, naam, groep }) => ({ naam, groep, kaarten: rijen.filter((r) => r.officieel.includes(host)).length })),
    rijen: rijen.map(({ officieel: _officieel, ...r }) => r),
  };
}

export function rubriekRegels(r: ReturnType<typeof meetRubriekDag>): string[] {
  const a = r.referenties;
  const deel = (n: number, d: number) => d ? `${n}/${d} (${(100 * n / d).toFixed(1).replace(".", ",")}%)` : "onbekend (0/0)";
  const regels = [
    `Rubriekmeting (#1620, ${a.soort}): ${a.totaal} unieke responskaarten; ${r.dubbeleInvoerIds} dubbele invoer-ID's`,
    `  Overeenstemming ${deel(a.overeenstemming, a.dubbelBeoordeeld)} dubbel beoordeeld; ${a.verschil} tegenstrijdig, ${a.onvolledig} onvolledig`,
    `  Worker: ${r.workerOpname}`,
  ];
  const wissels = (w: ReturnType<typeof groepeerWissels>) => w.map(({ van, naar, aantal, perBron }) =>
    `    ${van} → ${naar}: ${aantal} (${Object.entries(perBron).map(([naam, n]) => `${naam} ${n}`).join(", ")})`);
  if (a.verschillen.length) regels.push("  Referentieverschillen (kop → bronmetadata):", ...wissels(a.verschillen));
  for (const laag of lagen) {
    const m = r.lagen[laag];
    regels.push(`  ${laag}: juist ${deel(m.juist, m.beoordeeld)}; ondergrens ${m.ondergrens === null ? "onbekend" : deel(m.juist, m.totaal)}; ${m.onbekend} onbekend (${m.zonderLaag} zonder laag); 98%: ${m.doel98}`);
    regels.push(...wissels(m.verwisselingen));
  }
  for (const [paar, m] of Object.entries(r.laagverschillen)) {
    regels.push(`  Laagverschil ${paar}: ${m.verschillend}/${m.vergeleken} vergeleken; ${m.onbekend} onbekend`, ...wissels(m.wissels));
  }
  regels.push(`  Officiële bronnen (kaarten per bron): ${r.officieel.map((b) => `${b.naam} ${b.kaarten}`).join(", ")}`);
  return regels;
}
