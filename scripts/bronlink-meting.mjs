// Resultaten volgen de geldige HTTP(S)-bronlinks in berichtvolgorde.
export function meetBronlinks(items, resultaten) {
  if (!Array.isArray(items) || !Array.isArray(resultaten)) throw new Error("Ongeldige invoer");
  let index = 0, werkend = 0, nietWerkend = 0, onbekend = 0;
  for (const item of items) {
    const links = Array.isArray(item?.bronnen) ? item.bronnen : [];
    const uitslagen = [];
    for (const bron of links) {
      try {
        const url = new URL(bron?.href);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue;
      } catch { continue; }
      const uitslag = resultaten[index++];
      if (!["werkend", "niet-werkend", "onbekend"].includes(uitslag)) throw new Error("Ontbrekende of ongeldige uitslag");
      uitslagen.push(uitslag);
    }
    if (uitslagen.includes("werkend")) werkend++;
    else if (uitslagen.includes("onbekend")) onbekend++;
    else nietWerkend++;
  }
  if (index !== resultaten.length) throw new Error("Te veel uitslagen");
  return { totaal: items.length, werkend, nietWerkend, onbekend, percentageWerkend: items.length ? werkend / items.length * 100 : null, grenzen: items.length ? { onder: werkend / items.length * 100, boven: (werkend + onbekend) / items.length * 100 } : null };
}
