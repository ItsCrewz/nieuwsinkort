// Meet-only (#1618): speelt vastgelegde regressiesets na met de huidige dagpass van de site (`ontdubbelDag`). Niet door de site geïmporteerd.
import { bewaarId } from "./bewaard";
import { ontdubbelDag, type DagKaart } from "./dagontdubbel";
import { feitGroepen } from "./feitdubbelmeting";
import { clusterRegels, controleerBehoud, controleerKaarten, doelFout, doelOverbodig } from "./samenvoegcontrole";
import { meetSamenvoegingen } from "./samenvoegmeting";
import { bronSleutel } from "./uitgever";

type Kaart = DagKaart & { id: string; kop: string };
export type Replay = { items: Kaart[]; groepen: { naam: string; ids: string[] }[] };
export type Tabel = { samen: { naam: string; kaarten: Kaart[] }[]; apart: { naam: string; kaarten: Kaart[] }[] };

const id = (i: DagKaart) => (i as Kaart).id ?? bewaarId(i as never);

/** Voegt samen en koppelt elke uitvoerkaart via haar bronlinks aan de invoerkaarten. */
function samenvoegen(items: Kaart[]) {
  const uit = ontdubbelDag(items);
  const paren = uit.map((na) => {
    const links = new Set((na.bronnen ?? []).map((b) => b.href));
    return { na, voor: items.filter((v) => v === na || (v.bronnen ?? []).some((b) => links.has(b.href))) };
  });
  const gezien = new Set(paren.flatMap((p) => p.voor));
  return { uit, paren, kwijt: items.filter((i) => !gezien.has(i)).map(id) };
}

/** Een set met beoordeelde groepen: kaarten buiten de groepen zijn elk een eigen feit. */
export function naspelen(set: Replay) {
  const label = new Map(set.groepen.flatMap((g) => g.ids.map((i) => [i, g.naam] as const)));
  const vanLabel = (k: Kaart) => label.get(k.id) ?? k.id;
  const { uit, paren, kwijt } = samenvoegen(set.items);
  const samengevoegd = paren.filter((p) => p.voor.length > 1);
  const fout = samengevoegd.filter((p) => new Set(p.voor.map(vanLabel)).size > 1).map((p) => ({ id: id(p.na), ids: p.voor.map((k) => k.id) }));
  const uitgevers = (k: Kaart) => new Set((k.bronnen ?? []).map((b) => bronSleutel(b.site))).size;
  const meting = meetSamenvoegingen(samengevoegd.filter((p) => uitgevers(p.na) > 1)
    .map((p) => ({ id: id(p.na), bronnen: uitgevers(p.na), onterecht: fout.some((f) => f.id === id(p.na)) })));
  // Gemist: hetzelfde beoordeelde feit staat nog op meer dan één uitvoerkaart.
  const gemist = set.groepen.map((g) => ({ naam: g.naam, ids: paren.filter((p) => p.voor.some((k) => g.ids.includes(k.id))).map((p) => id(p.na)) })).filter((g) => g.ids.length > 1);
  return {
    invoer: set.items.length, uitvoer: uit.length, kwijt, samengevoegd: samengevoegd.length, meting, fout, gemist,
    foutDoel: doelFout(meting),
    overbodig: doelOverbodig(gemist.map((g) => g.ids), uit.length, !kwijt.length),
    behoud: controleerBehoud(paren),
    automatisch: controleerKaarten(uit),
  };
}

/** De bankregressie: "samen" moet één kaart worden, "apart" mag niet minder kaarten worden. */
export function bankTabel(tabel: Tabel) {
  const namen = (rijen: Tabel["samen"], fout: (uit: number, n: number) => boolean) => rijen.filter((r) => fout(ontdubbelDag(r.kaarten).length, r.kaarten.length)).map((r) => ({ naam: r.naam, ids: r.kaarten.map((k) => k.id) }));
  return {
    samen: tabel.samen.length, apart: tabel.apart.length,
    gemist: namen(tabel.samen, (uit) => uit > 1),
    fout: namen(tabel.apart, (uit, n) => uit < n),
  };
}

/** Opgeslagen bankkaarten: automatische controle van de kaarten, plus wat de huidige dagpass en de feitmeter ervan maken. */
export function bankKaarten(items: Kaart[]) {
  const { uit, paren, kwijt } = samenvoegen(items);
  return {
    kaarten: items.length, uitvoer: uit.length, kwijt, behoud: controleerBehoud(paren), automatisch: controleerKaarten(items),
    bekendDubbel: feitGroepen(items.map((i) => ({ ...i, id: id(i) }))).map((g) => g.ids),
  };
}

export function regressieTekst(r: { replay: Record<string, ReturnType<typeof naspelen>>; tabel: ReturnType<typeof bankTabel>; kaarten: Record<string, ReturnType<typeof bankKaarten>> }) {
  const lijst = (x: string[]) => x.join(", ") || "-";
  const behoud = (x: ReturnType<typeof controleerBehoud>) => (["links", "beelden"] as const).map((n) => `${n} ${x[n].totaal ? `${x[n].totaal - x[n].verdwenen.length}/${x[n].totaal}` : "onbekend"}`).join(", ");
  const uit = ["Samenvoegcontrole op regressiesets (#1618, automatisch en offline)"];
  for (const [naam, x] of Object.entries(r.replay)) {
    uit.push("", `== Replay ${naam}: ${x.invoer} -> ${x.uitvoer} kaarten, ${x.samengevoegd} samengevoegd, niet teruggevonden: ${lijst(x.kwijt)}`,
      `Tegen de vastgelegde groepen: meerbronclusters ${x.meting.totaal}, fout ${x.meting.onterecht} (doel <1%: ${x.foutDoel}); overbodig ${x.overbodig.overbodig}/${x.overbodig.noemer} (doel <2%: ${x.overbodig.doel})`,
      `Fout: ${lijst(x.fout.map((f) => f.ids.join("+")))}; gemist: ${lijst(x.gemist.map((g) => `${g.naam} ${g.ids.join("+")}`))}`,
      `Behoud bij samenvoegen: ${behoud(x.behoud)}`, "Automatische regels op de uitvoer:", ...clusterRegels(x.automatisch));
  }
  uit.push("", `== Bankregressie: ${r.tabel.samen} samen-gevallen, gemist ${r.tabel.gemist.length}; ${r.tabel.apart} apart-gevallen, fout samengevoegd ${r.tabel.fout.length}`,
    ...r.tabel.gemist.map((g) => `  gemist: ${g.naam}`), ...r.tabel.fout.map((g) => `  fout: ${g.naam}`));
  for (const [naam, x] of Object.entries(r.kaarten)) {
    uit.push("", `== Bankkaarten ${naam}: ${x.kaarten} -> ${x.uitvoer} kaarten; bekend dubbel: ${lijst(x.bekendDubbel.map((g) => g.join("+")))}; behoud: ${behoud(x.behoud)}`, ...clusterRegels(x.automatisch));
  }
  return uit.join("\n") + "\n";
}
