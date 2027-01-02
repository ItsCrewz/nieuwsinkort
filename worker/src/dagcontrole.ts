// Bewaarde kaarten (#1653) staan niet meer in de feed: kijk bij de bron zelf of het artikel is gewijzigd of verwijderd.
// Per run een klein rondje (nooit gecontroleerde eerst, daarna de oudste), stand in DO-opslag; geen KV-writes en geen AI.
// Berichten die nog in de feed staan krijgen een uitgangspunt en worden met de resterende ruimte opnieuw bekeken.
import { normLink } from "./cluster";
import { decode } from "./parse";
import type { Res } from "./ophalen";
import type { RunCtx } from "./run-ctx";
import { hash } from "./state";

export const CONTROLE_MAX = 12;
export const CONTROLE_MS = 60 * 60e3;
/** Plaatsen per run die voor berichten in de feed overblijven, ook als er veel daarbuiten staan. */
const CONTROLE_FEED = 3;
export const VERWIJDERD = "artikel verwijderd bij de bron";
/** `ft`/`fd`: feedtitel en -beschrijving waarop de samenvatting is gemaakt. */
export type Controle = { href: string; ft?: string; fd?: string };
/** `v` = die feedtekst, `h` = kop en beschrijving, `b` = artikeltekst bij de laatste controle (korte hashes). */
type Stand = { dag: string; links: Record<string, { at: number; v: string; h?: string; b?: string; weg?: string }> };

const vlak = (s: string) => decode(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const HERZIEN = /^(?:rectificatie|correctie|ingetrokken)\b/;
const TOCH_NIET = /\btoch (?:geen|niet)\b/;
const CORRECTIE = /^(?:rectificatie|correctie)\s*[:.–-]|\bin een eerdere versie van dit (?:artikel|bericht)\b/i;
/** Zonder uitgangspunt is een andere kop of beschrijving dan in de feed gewoon: alleen een uitdrukkelijke herziening telt. */
function meldtHerziening([titel, uitleg, , ...alineas]: string[], b: Controle) {
  const feed = vlak(`${b.ft || ""} ${b.fd || ""}`);
  return [titel, uitleg].some((s) => HERZIEN.test(vlak(s || "")) || TOCH_NIET.test(vlak(s || "")) && !TOCH_NIET.test(feed)) || alineas.some((p) => CORRECTIE.test(p));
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
      // Andere feedtekst = opnieuw samengevat: het oude uitgangspunt en oordeel gelden niet meer (verwijderd wel).
      if (links[l] && links[l].v !== v && links[l].weg !== VERWIJDERD) delete links[l];
      uniek.set(l, { ...b, v, buiten });
    }
    // Gewijzigd maar nog in de feed blijft in beeld: het artikel kan alsnog verdwijnen.
    const open = [...uniek].filter(([l, b]) => links[l]?.weg !== VERWIJDERD && !(b.buiten && links[l]?.weg) && !(c.now - (links[l]?.at ?? 0) < CONTROLE_MS))
      .sort(([a], [b]) => (links[a]?.at ?? 0) - (links[b]?.at ?? 0));
    const binnen = open.filter(([, b]) => !b.buiten);
    const beurt = [...open.filter(([, b]) => b.buiten).slice(0, CONTROLE_MAX - Math.min(binnen.length, CONTROLE_FEED)), ...binnen].slice(0, CONTROLE_MAX);
    if (beurt.length) {
      const antwoord = await c.env.FETCHER.get(c.env.FETCHER.idFromName("dagcheck"))
        .fetch("https://do/f", { method: "POST", body: JSON.stringify({ jobs: beurt.map(([, b]) => ({ url: b.href, kind: "dagcheck" })), since: c.since }) });
      if (!antwoord.ok) throw new Error("HTTP-fout");
      for (const r of (await antwoord.json()) as Res[]) {
        const l = normLink(r.url), b = uniek.get(l);
        if (!b) continue;
        const oud = links[l], nieuw: Stand["links"][string] = { ...oud, at: c.now, v: b.v };
        if (r.status === 404 || r.status === 410) nieuw.weg = VERWIJDERD;
        else if (r.status === 200 && r.text) {
          const pagina = JSON.parse(r.text) as string[], alineas = pagina.slice(3);
          const h = await hash(JSON.stringify(pagina.slice(0, 3))), tekst = alineas.length ? await hash(alineas.join("\n")) : undefined;
          // Geen leesbare artikeltekst (muur, script) zegt niets over een wijziging.
          const anders = oud?.h ? oud.h !== h || !!(oud.b && tekst && oud.b !== tekst) : b.buiten && meldtHerziening(pagina, b);
          if (anders || HERZIEN.test(vlak(pagina[0] || ""))) nieuw.weg = "artikel gewijzigd bij de bron";
          nieuw.h = h;
          if (tekst) nieuw.b = tekst;
        }
        links[l] = nieuw;
      }
      await c.opslag.put("dagcheck", { dag: c.A.iso, links });
    }
    for (const l of uniek.keys()) if (links[l]?.weg) weg.set(l, links[l].weg!);
  } catch { console.error("dagkaarten: broncontrole mislukt"); }
  return weg;
}
