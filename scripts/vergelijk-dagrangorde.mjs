// Offline vergelijking van tijdvolgorde, hoofdselectie, Home en vaste dagrangorde (#1624).
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { laadDagrapport } from "./dagrapport-bundel.mjs";

class Invoerfout extends Error {}

function leesArgumenten() {
  const gebruik = "Gebruik: node scripts/vergelijk-dagrangorde.mjs <respons.json> [--tijd=<ISO-meettijd>] [--groepen=<dedup1608.json> [--opname=<naam>]] [--beoordeling=<beoordeling.json>]";
  try {
    const { values, positionals, tokens } = parseArgs({
      options: { tijd: { type: "string" }, groepen: { type: "string" }, opname: { type: "string" }, beoordeling: { type: "string" } },
      allowPositionals: true, tokens: true,
    });
    if (positionals.length !== 1 || Object.values(values).some((waarde) => !waarde)
      || (values.opname !== undefined && !values.groepen)
      || tokens.filter((token) => token.kind === "option").length !== Object.keys(values).length) throw new Invoerfout(gebruik);
    return { pad: positionals[0], ...values };
  } catch {
    throw new Invoerfout(gebruik);
  }
}

function leesBeoordeling(pad, nu) {
  const beoordeling = JSON.parse(readFileSync(pad, "utf8"));
  if (!["rustig", "druk"].includes(beoordeling?.dagtype)
    || typeof beoordeling.beoordelaar !== "string" || !beoordeling.beoordelaar.trim()
    || !Array.isArray(beoordeling.essentieel)
    || beoordeling.essentieel.some((id) => typeof id !== "string" || !id.trim() || id.trim() !== id)) {
    throw new Invoerfout("Beoordeling vereist dagtype rustig of druk, een beoordelaar en een lijst met essentiële kaart-ID’s.");
  }
  if (typeof beoordeling.meettijdstip !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/u.test(beoordeling.meettijdstip)
    || Date.parse(beoordeling.meettijdstip) !== nu) {
    throw new Invoerfout("Het meettijdstip in de beoordeling moet overeenkomen met het meettijdstip van de opname.");
  }
  return beoordeling;
}

function kiesOpname(dedup, naam, nu) {
  const opnamen = dedup?.opnamen ?? {};
  const dag = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam" }).format(nu);
  const passend = Object.keys(opnamen).filter((sleutel) => naam === undefined ? sleutel.startsWith(dag) : sleutel === naam);
  if (!passend.length) throw new Invoerfout(naam === undefined
    ? `Geen #1608-opname voor ${dag}. Geef de exacte naam op met --opname=<naam>.`
    : "De opgegeven #1608-opname staat niet in het groepenbestand.");
  if (passend.length > 1) throw new Invoerfout(`Meerdere #1608-opnamen voor ${dag}. Kies er één met --opname=<naam>.`);
  const gekozen = passend[0];
  const groepen = opnamen[gekozen]?.groepen;
  if (!Array.isArray(groepen) || groepen.some((groep) => !Array.isArray(groep) || groep.some((id) => typeof id !== "string"))) {
    throw new Invoerfout("De gekozen #1608-opname heeft geen geldige groepenlijst.");
  }
  return { naam: gekozen, groepen };
}

try {
  const args = leesArgumenten();
  const data = JSON.parse(readFileSync(args.pad, "utf8"));
  if (!Array.isArray(data?.items)) throw new Invoerfout("Geen kaarten in het responsbestand.");
  const nu = Date.parse(args.tijd ?? data.gegenereerd);
  if (!Number.isFinite(nu)) throw new Invoerfout("Geen geldig meettijdstip.");
  const opname = args.groepen ? kiesOpname(JSON.parse(readFileSync(args.groepen, "utf8")), args.opname, nu) : null;
  const beoordeling = args.beoordeling ? leesBeoordeling(args.beoordeling, nu) : undefined;
  const { vergelijkDagrangordeOpname } = await laadDagrapport();
  console.log(JSON.stringify({
    meettijdstip: new Date(nu).toISOString(),
    opname1608: opname?.naam ?? null,
    ...vergelijkDagrangordeOpname(data, nu, opname?.groepen ?? [], beoordeling),
  }, null, 2));
} catch (fout) {
  console.error(fout instanceof Invoerfout ? fout.message : "Vergelijking mislukt: controleer responsbestand, meettijd, groepenbestand en beoordeling.");
  process.exitCode = 1;
}
