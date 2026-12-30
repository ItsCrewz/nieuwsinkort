// Resultaten volgen de geldige HTTP(S)-bronlinks in berichtvolgorde.
export function meetBronlinks(items, resultaten) {
  if (!Array.isArray(items) || !Array.isArray(resultaten)) throw new Error("Ongeldige invoer");
  let index = 0;
  const kaarten = [];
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
    kaarten.push(bronlinkUitslag(uitslagen));
  }
  if (index !== resultaten.length) throw new Error("Te veel uitslagen");
  return telBronlinkUitslagen(kaarten);
}

export function bronlinkUitslag(uitslagen) {
  if (uitslagen.includes("werkend")) return "werkend";
  if (uitslagen.includes("onbekend")) return "onbekend";
  return "niet-werkend";
}

export function telBronlinkUitslagen(kaarten) {
  const totaal = kaarten.length;
  let werkend = 0, nietWerkend = 0, onbekend = 0;
  for (const uitslag of kaarten) {
    if (uitslag === "werkend") werkend++;
    else if (uitslag === "onbekend") onbekend++;
    else nietWerkend++;
  }
  return { totaal, werkend, nietWerkend, onbekend, percentageWerkend: totaal ? werkend / totaal * 100 : null, grenzen: totaal ? { onder: werkend / totaal * 100, boven: (werkend + onbekend) / totaal * 100 } : null };
}
