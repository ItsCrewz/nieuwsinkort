// Bewaarde kaarten (#1653) staan niet meer in de feed: kijk bij de bron zelf of het artikel is gewijzigd of verwijderd.
// Per run een klein rondje (nooit gecontroleerde eerst, daarna de oudste), stand in DO-opslag; geen KV-writes en geen AI.
// Berichten die nog in de feed staan krijgen met de resterende ruimte eenmalig een uitgangspunt.
import { normLink } from "./cluster";
import { decode } from "./parse";
import type { Res } from "./ophalen";
import type { RunCtx } from "./run-ctx";
import { hash } from "./state";

export const CONTROLE_MAX = 12;
export const CONTROLE_MS = 60 * 60e3;
/** `ft`/`fd`: feedtitel en -beschrijving waarop de samenvatting is gemaakt. */
export type Controle = { href: string; ft?: string; fd?: string };
/** `v` = die feedtekst, `h` = de pagina bij de eerste controle (beide als korte hash). */
type Stand = { dag: string; links: Record<string, { at: number; v: string; h?: string; weg?: string }> };

const vlak = (s: string) => decode(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Hoort deze pagina nog bij de feedtekst? Titels mogen een sitenaam of afkapping verschillen. */
function pastBijFeed(pagina: string, b: Controle) {
  if (!b.ft) return true; // niets om mee te vergelijken
  const [titel, uitleg] = (JSON.parse(pagina) as string[]).map((s) => vlak(s || "")), ft = vlak(b.ft), fd = vlak(b.fd || "");
  return titel.startsWith(ft) || ft.startsWith(titel) || fd.length >= 40 && uitleg.slice(0, 80) === fd.slice(0, 80);
}

/** Geeft per genormaliseerde link de reden waarom de kaart niet gepubliceerd mag worden. Niet te beoordelen (bijv. 403) = geen reden. */
export async function broncontrole(c: RunCtx, buitenFeed: Controle[], inFeed: Controle[] = []): Promise<Map<string, string>> {
  const weg = new Map<string, string>();
  if (!buitenFeed.length && !inFeed.length) return weg;
  try {
    const bewaard = (await c.opslag.get("dagcheck")) as Stand | undefined;
    const links: Stand["links"] = bewaard?.dag === c.A.iso ? bewaard.links : {};
    const versie = (b: Controle) => hash(`${b.ft || ""}\n${b.fd || ""}`);
    const uniek = new Map<string, Controle & { v: string; buiten: boolean }>();
    for (const [lijst, buiten] of [[inFeed, false], [buitenFeed, true]] as const) for (const b of lijst) {
      const l = normLink(b.href), v = await versie(b);
      // Andere feedtekst = opnieuw samengevat: het oude uitgangspunt en oordeel gelden niet meer.
      if (links[l] && links[l].v !== v) delete links[l];
      uniek.set(l, { ...b, v, buiten });
    }
    const beurt = [...uniek].filter(([l, b]) => !links[l]?.weg && (b.buiten ? !(c.now - (links[l]?.at ?? 0) < CONTROLE_MS) : !links[l]))
      .sort(([a, x], [b, y]) => Number(y.buiten) - Number(x.buiten) || (links[a]?.at ?? 0) - (links[b]?.at ?? 0)).slice(0, CONTROLE_MAX);
    if (beurt.length) {
      const antwoord = await c.env.FETCHER.get(c.env.FETCHER.idFromName("dagcheck"))
        .fetch("https://do/f", { method: "POST", body: JSON.stringify({ jobs: beurt.map(([, b]) => ({ url: b.href, kind: "dagcheck" })), since: c.since }) });
      if (!antwoord.ok) throw new Error("HTTP-fout");
      for (const r of (await antwoord.json()) as Res[]) {
        const l = normLink(r.url), b = uniek.get(l);
        if (!b) continue;
        const oud = links[l], nieuw: Stand["links"][string] = { ...oud, at: c.now, v: b.v };
        if (r.status === 404 || r.status === 410) nieuw.weg = "artikel verwijderd bij de bron";
        else if (r.status === 200 && r.text) {
          const h = await hash(r.text);
          // Zonder uitgangspunt en al uit de feed kan de uitgever het artikel intussen hebben aangepast: toets aan de feedtekst.
          const anders = oud?.h ? oud.h !== h : b.buiten && !pastBijFeed(r.text, b);
          if (anders || /^\["(?:rectificatie|correctie|ingetrokken)\b/i.test(r.text)) nieuw.weg = "artikel gewijzigd bij de bron";
          nieuw.h = h;
        }
        links[l] = nieuw;
      }
      await c.opslag.put("dagcheck", { dag: c.A.iso, links });
    }
    for (const [l, b] of uniek) if (b.buiten && links[l]?.weg) weg.set(l, links[l].weg!);
  } catch { console.error("dagkaarten: broncontrole mislukt"); }
  return weg;
}
