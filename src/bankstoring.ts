import { aparteKaart } from "./aparte-kaart";
import { dagFeitenBotsen, voegDagSamen, type DagKaart } from "./dagontdubbel";
import { openKaart } from "./open-kaart";
import { isBuitenland } from "./regio";
import { ams } from "./tijd";

type Kaart = DagKaart & { alleenLink?: boolean; aanvulling?: string[] };

// Gesloten kopvormen: onbekende namen, meerdere banken en andere diensten vallen erbuiten.
const bank = "(abn amro|ayvens(?: bank)?|bng(?: bank)?|ing|nibc|rabobank|sns|triodos|asn bank)";
const oorzaak = "(verlopen certificaat|kapotte router|softwarefout|mislukte update|netwerkstoring|telecomstoring|stroomstoring|ddos-aanval|ransomware)";
const koppen = [
  new RegExp(`^${bank}(?:[- ](?:bank)?app)? (?:is |ligt )?(?:offline|plat|onbereikbaar)(?: door (?:een |het |de )?${oorzaak})?$`, "i"),
  new RegExp(`^(?:grote )?storing bij ${bank}(?: treft klanten| legt (?:de )?(?:bank)?app plat)?(?: door (?:een |het |de )?${oorzaak})?$`, "i"),
  new RegExp(`^${oorzaak} legt ${bank}[- ](?:bank)?app plat$`, "i"),
];
const bevestiging = new RegExp(`^(?:de oorzaak (?:van de storing )?is |de (?:app|bankapp) is (?:offline|onbereikbaar) door |de storing (?:komt|ontstaat) door )(?:een |het |de )?${oorzaak}\\.?$`, "i");
const blokkade = /\b(?:geen (?:sprake van |storing|uitval)|niet door|niet (?:de|als) oorzaak|niet (?:de schuld van|te wijten aan|het gevolg van)|geen oorzaak|ontken\w*|uitgesloten|onbekend|onduidelijk|vermoed\w*|mogelijk|waarschijnlijk|hersteld|verholpen|opgelost|voorbij|weer|opnieuw|onderzoek\w*|vergoed\w*|compens\w*|waarschuw\w*|rechtszaak|oproep|gister\w*|eergister\w*|terugblik|reconstructie|vorig\w* (?:jaar|week|maand)|afgelopen (?:jaar|week|maand)|tweede|andere storing|nieuwe storing)\b/i;
const datumOfTijd = /\b(?:\d{1,2} (?:januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december)|\d{4}-\d\d-\d\d|\d{1,2}[:.]\d{2}|\d{1,2} uur)\b/;
const banknaam = new RegExp(`\\b${bank}\\b`, "gi");
const zelfdeBank = (naam: string) => naam.toLowerCase().replace(/^(ayvens|bng) bank$/, "$1");
const nogEenOorzaak = new RegExp(`\\b${oorzaak}\\b`, "gi");
const locatie = /\b(?:in|te|uit)\s+(?:(?:Den|De) )?\p{Lu}[\p{L}-]+\b|\b(?:Duits\w*|Belg\w*|Frans\w*|Spaans\w*|vestiging\w*|dochterbank\w*)\b/u;
const uniek = <T>(waarden: T[]) => [...new Set(waarden)];

function kenmerk(i: Kaart): string {
  if (typeof i.t !== "number" || i.t <= 0 || !Number.isFinite(new Date(i.t).getTime()) || i.alleenLink || openKaart(i) || aparteKaart(i)) return "";
  const kop = i.kop?.trim() || "";
  const [direct, storing, door] = koppen.map((vorm) => kop.match(vorm));
  const genoemd = direct?.[1] || storing?.[1] || door?.[2];
  if (!genoemd) return "";
  const naam = zelfdeBank(genoemd);
  const uitleg = [i.ai || "", i.samenvatting || "", ...(i.punten || []), ...(i.aanvulling || [])];
  const tekst = `${kop} ${uitleg.join(" ")}`;
  if ((tekst.match(banknaam) || []).some((b) => zelfdeBank(b) !== naam) || /\b(?:beide banken|meerdere banken|verschillende banken)\b/i.test(tekst)) return "";
  if (!/\b(?:bank)?app\b/i.test(tekst) || /\b(?:hypotheekportaal|geldautomaat|geldautomaten|betaalterminal\w*)\b/i.test(tekst)) return "";
  if (blokkade.test(tekst) || datumOfTijd.test(tekst) || locatie.test(tekst) || /\b(?:werkt|werken) (?:inmiddels|normaal)|\b(?:kunnen|kan) (?:inmiddels|opnieuw)\b/i.test(tekst)) return "";
  const bewijs = [direct?.[2], storing?.[2], door?.[1],
    ...uitleg.flatMap((deel) => deel.trim().split(/(?<=[.!?])\s+/)).map((zin) => zin.match(bevestiging)?.[1])];
  const oorzaken = uniek((tekst.match(nogEenOorzaak) || []).map((s) => s.toLowerCase()));
  if (oorzaken.length !== 1 || !bewijs.some((s) => s?.toLowerCase() === oorzaken[0])) return "";
  return `${ams(i.t).iso}/${naam}/${oorzaken[0]}`;
}

/** Tweede pass over hele kaarten. Ook elk oorspronkelijk lid moet het bewijs dragen. */
export function bundelBankstoringen<T extends Kaart>(items: T[], overslaan: (i: T) => boolean = () => false): T[] {
  const groepen = new Map<string, T[]>();
  const leden = (i: Kaart) => i.dagDelen?.length ? [i, ...i.dagDelen] : [i];
  for (const i of items) {
    const bewijs = kenmerk(i);
    if (!bewijs || overslaan(i) || leden(i).slice(1).some((d) => kenmerk(d) !== bewijs)) continue;
    const sleutel = `${i.cat}/${bewijs}`;
    const groep = groepen.get(sleutel);
    if (groep) groep.push(i); else groepen.set(sleutel, [i]);
  }
  const vervang = new Map<T, T | null>();
  for (const groep of groepen.values()) {
    if (groep.length < 2) continue;
    // Bij twee botsende leden blijft ook een derde, neutrale kaart los.
    const origineel = groep.flatMap(leden);
    if (origineel.some((a, n) => origineel.slice(n + 1).some((b) => dagFeitenBotsen(a, b)))) continue;
    const uit = voegDagSamen(groep);
    // De detailweergave toont alle alinea’s, punten en bronlinks.
    uit.samenvatting = uniek(groep.flatMap((i) => [i.ai, i.samenvatting]).filter((s): s is string => !!s)).join("\n\n");
    uit.punten = uniek(groep.flatMap((i) => i.punten || []));
    uit.bronnen = [...new Map(groep.flatMap((i) => i.bronnen || []).map((b) => [b.href, b])).values()];
    if (uit.cat === "nl" && isBuitenland(uit)) continue;
    if (groep.some((i) => i.aanvulling?.length)) uit.aanvulling = uniek(groep.flatMap((i) => i.aanvulling || []));
    vervang.set(groep[0], uit);
    for (const i of groep.slice(1)) vervang.set(i, null);
  }
  return vervang.size ? items.flatMap((i) => vervang.has(i) ? vervang.get(i) || [] : i) : items;
}
