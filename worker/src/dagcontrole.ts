// Bewaarde kaarten (#1653) staan niet meer in de feed: kijk bij de bron zelf of het artikel is gewijzigd of verwijderd.
// Per run een klein rondje (nooit gecontroleerde eerst, daarna de oudste), stand in DO-opslag; geen KV-writes en geen AI.
import { normLink } from "./cluster";
import type { Res } from "./ophalen";
import type { RunCtx } from "./run-ctx";

export const CONTROLE_MAX = 12;
export const CONTROLE_MS = 60 * 60e3;
type Stand = { dag: string; links: Record<string, { at: number; h?: string; weg?: string }> };

/** Geeft per genormaliseerde link de reden waarom de kaart niet terug mag. Niet te beoordelen (bijv. 403) = geen reden. */
export async function broncontrole(c: RunCtx, hrefs: string[]): Promise<Map<string, string>> {
  const weg = new Map<string, string>();
  if (!hrefs.length) return weg;
  try {
    const bewaard = (await c.opslag.get("dagcheck")) as Stand | undefined;
    const links: Stand["links"] = bewaard?.dag === c.A.iso ? bewaard.links : {};
    const uniek = new Map(hrefs.map((h) => [normLink(h), h]));
    const beurt = [...uniek].filter(([l]) => !links[l]?.weg && !(c.now - (links[l]?.at ?? 0) < CONTROLE_MS))
      .sort(([a], [b]) => (links[a]?.at ?? 0) - (links[b]?.at ?? 0)).slice(0, CONTROLE_MAX);
    if (beurt.length) {
      const antwoord = await c.env.FETCHER.get(c.env.FETCHER.idFromName("dagcheck"))
        .fetch("https://do/f", { method: "POST", body: JSON.stringify({ jobs: beurt.map(([, url]) => ({ url, kind: "dagcheck" })), since: c.since }) });
      if (!antwoord.ok) throw new Error("HTTP-fout");
      for (const r of (await antwoord.json()) as Res[]) {
        const l = normLink(r.url), oud = links[l], nieuw = { ...oud, at: c.now };
        if (r.status === 404 || r.status === 410) nieuw.weg = "artikel verwijderd bij de bron";
        else if (r.status === 200 && r.text) {
          if (/^\["(?:rectificatie|correctie|ingetrokken)\b/i.test(r.text) || (oud?.h && oud.h !== r.text.slice(0, 600))) nieuw.weg = "artikel gewijzigd bij de bron";
          nieuw.h = r.text.slice(0, 600);
        }
        links[l] = nieuw;
      }
      await c.opslag.put("dagcheck", { dag: c.A.iso, links });
    }
    for (const l of uniek.keys()) if (links[l]?.weg) weg.set(l, links[l].weg!);
  } catch { console.error("dagkaarten: broncontrole mislukt"); }
  return weg;
}
