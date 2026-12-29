// Dagpuzzels van NRC (/puzzels/…) staan in de feed maar zijn geen nieuws: ruis in de hoofdfeed (#1469).
export function isPuzzelLink(l: string): boolean {
  try {
    const u = new URL(l);
    const h = u.hostname.toLowerCase();
    return (h === "nrc.nl" || h.endsWith(".nrc.nl")) && /^\/puzzels(\/|$)/i.test(u.pathname);
  } catch { return false; } // geen geldige URL: geen puzzellink
}

const hostIs = (h: string, d: string) => h === d || h.endsWith("." + d);
const PROMO_SECTIES = new Set(["puzzels", "puzzel", "sudoku", "woordspel", "woordspellen", "kruiswoordpuzzel", "prijsvraag", "prijsvragen", "winactie", "winacties", "advertorial", "advertorials", "gesponsord", "sponsored", "sponsored-content", "branded-content", "partnercontent"]);
const ADVERTENTIE = new Set(["advertorial", "advertorials", "gesponsord", "sponsored", "sponsored-content", "branded-content", "partnercontent"]);
const ADVERTENTIELABEL = /^[\[(]?\s*(?:advertorial|advertentie|gesponsord|gesponsorde content|sponsored|sponsored content|partnercontent|partner content|branded content)\s*[\])]?\s*[:|–—-]/iu;

// Alleen vaste spel- en advertentiesecties van uitgevers; nieuws óver een spel staat onder een gewone nieuwssectie.
function isPromotieLink(l: unknown): boolean {
  if (typeof l !== "string") return false;
  if (isPuzzelLink(l)) return true;
  try {
    const u = new URL(l);
    const h = u.hostname.toLowerCase();
    const delen = u.pathname.toLowerCase().split("/").filter(Boolean);
    const eerste = delen[0] || "";
    if (hostIs(h, "nu.nl") && ["het-woord", "quiz"].includes(eerste)) return true;
    if (PROMO_SECTIES.has(eerste)) return true;
    return delen.length > 1 && ADVERTENTIE.has(delen[1]);
  } catch { return false; }
}

// Oproepen aan de lezer om mee te spelen, te winnen of klant te worden. Alleen aan het begin van de kop,
// zodat nieuws óver spellen, prijsvragen en uitgevers blijft staan.
const PROMO_KOP: RegExp[] = [
  // Alleen een directe uitnodiging; "Maak kennis met de man die de puzzel oploste" is nieuws.
  new RegExp(String.raw`^(?:speel|los|maak|doe|probeer)\s+(?:(?:de|het|een|onze|ons|je|jouw|uw|jullie|deze|dit|die|dat|eigen|nu|hier|vandaag|dagelijks|wekelijks|elke\s+dag|iedere\s+dag|elke\s+week|iedere\s+week|dit\s+weekend|gratis|online|direct|meteen|ook|eens|nog|weer|al|zelf|samen|mee|met|aan|vrienden|familie|nieuwe|nieuw|leukste|leuke|moeilijke|makkelijke|eenvoudige|laatste|eerste|volgende|dagelijkse|wekelijkse|grote|kleine|korte|speciale|exclusieve|hele|interactieve|leuke|leuk|leuke|grappige|spannende|korte|eenvoudig|moeilijk|extra|wekelijkse|maandelijkse|jaarlijkse|feestelijke|cryptische|originele|populaire|favoriete|beste|alle|twee|drie|vijf|tien|[0-9]+|vanavond|morgen|thuis|snel|gerust|jij|jezelf|kinderen|huisgenoten|boulevard|nrc|nos|ad|nu\.nl|rtl|telegraaf|volkskrant|computable)\s+){0,8}(?:[\p{L}\d-]*(?:woordspel|puzzel|quiz|sudoku|kruiswoordraadsel|woordzoeker|raadsel)\p{L}*|spel|spelletje|wordle|vorto)(?![\p{L}])`, "iu"),
  /^(?:speel|raad)\s+(?:(?:nu|hier|vandaag|elke\s+dag)\s+)?het\s+woord(?![\p{L}])/iu,
  /^maak\s+kennis\s+met\s+(?:onze|ons)\s+(?:nieuwe\s+)?(?:\p{L}*(?:woordspel|puzzel|quiz|sudoku)\p{L}*)(?![\p{L}])/iu,
  /^(?:speel|puzzel|raad)\s+(?:nu\s+|hier\s+)?mee\b/iu,
  /^(?:raad|weet)\s+(?:jij|u|je)\s+(?:het\s+)?(?:woord|antwoord)\b/iu,
  /^(?:test|toets)\s+(?:je|jouw|uw)\s+(?:kennis|nieuws|geheugen|iq|woordenschat)\b/iu,
  /^(?:de\s+)?(?:dagelijkse\s+)?(?:woordspel|puzzel|sudoku|kruiswoordpuzzel|cryptogram|quiz|woordzoeker)(?:\s+van\s+(?:de\s+dag|vandaag|deze\s+week))?\s*(?:[:|–—-]|\d|$)/iu,
  /^(?:het\s+woord|de\s+sudoku|de\s+puzzel|de\s+quiz)\s+van\s+(?:de\s+dag|vandaag)\b/iu,
  /^(?:[\p{L}.-]+\s+){0,2}(?:\p{L}*-)?(?:kerst|eindejaars|nieuwjaars|zomer|dagelijkse\s*)?(?:puzzel|quiz|sudoku|woordspel)\s+(?:20\d\d|\d{1,2}\s+\p{L}+)/iu,
  /^(?:[\p{L}\d]+\s+)?(?:quiz|puzzel|sudoku|woordspel|prijsvraag|winactie|giveaway)\s*[:|–—-]/iu,
  /^(?:win|winactie|prijsvraag|giveaway)\b(?![^.!?]{0,40}\brechtszaak\b).*?(?<![\p{L}])(?:een|twee|gratis|kaartjes|kaarten|tickets|prijs|prijzen|bon|cadeaubon|vakantie|reis|pakket|euro|set|abonnements?|abonnement|in onze|met onze|nu)(?![\p{L}])/iu,
  /^(?:doe|speel)\s+mee\b.*(?<![\p{L}])(?:prijsvraag|winactie|actie|quiz|puzzel|woordspel|giveaway|win)(?![\p{L}])/iu,
  /^(?:maak|grijp)\s+(?:nu\s+)?(?:kans|je kans|jouw kans)\b.*(?<![\p{L}])(?:win|winnen|prijs|prijzen|kaartjes|tickets|prijsvraag|winactie)(?![\p{L}])/iu,
  // Lidmaatschap en abonnementen wijzen op promotie als de oproep een lezersproduct aanbiedt.
  /^word\s+(?:(?:nu|vandaag)\s+)?(?:lid|abonnee|donateur|vriend)\s+van\s+(?:onze|ons|deze|dit)\s+(?:(?:nieuwe|digitale|onafhankelijke)\s+)?(?:lezersclub|lezersvereniging|krant|tijdschrift|nieuwssite|nieuwsplatform|journalistiek)\b/iu,
  /^word\s+(?:(?:nu|vandaag)\s+)?(?:lid|abonnee)\s+en\s+(?:(?:krijg|ontvang)\s+(?:direct\s+)?(?:onbeperkte?\s+)?toegang\s+tot\s+|lees\s+(?:direct\s+)?(?:onbeperkt\s+)?)(?:(?:al\s+)?onze\s+(?:artikelen|nieuwsverhalen|edities|journalistiek)|alle\s+(?:artikelen|nieuwsverhalen|edities))\b/iu,
  /^word\s+(?:(?:nu|vandaag)\s+)?abonnee\s+en\s+lees\s+(?:(?:een|\d+)\s+(?:week|weken|maand|maanden)\s+)?gratis\b/iu,
  /^(?:neem|sluit|kies|start|probeer|profiteer|bestel|geef|lees)\b[^.!?]{0,80}(?<![\p{L}])(?:proefabonnement|abonnementsactie|abonneekorting|leesactie|proefleesactie|ons abonnement|onze krant|onze app)(?![\p{L}])/iu,
  /^(?:abonneer|abonneert)\s+(?:je|u|jullie)\s+(?:(?:nu|hier|gratis|vandaag)\s+)*op\s+(?:onze|ons|deze|dit|de|het)\s+(?:(?:nieuwe|digitale|dagelijkse|wekelijkse)\s+){0,2}(?:nieuwsbrief|krant|tijdschrift|nieuwssite|nieuwsplatform|journalistiek|podcast)\b/iu,
  /^(?:meld|schrijf)\s+(?:je|u)\s+(?:nu\s+|hier\s+|gratis\s+)*aan\s+voor\s+(?:onze|de|een)\s+(?:\p{L}+\s+)?nieuwsbrief/iu,
  /^(?:download|installeer|ontdek|probeer)\s+(?:nu\s+|gratis\s+|hier\s+)*(?:onze|de nieuwe|de gratis)\s+(?:\p{L}+\s+)?(?:app|nieuwsbrief|podcast|website|dienst)\b/iu,
  /^(?:download|installeer)\s+(?:nu\s+)?(?:de\s+)?(?:nu\.nl|nos|ad|rtl|telegraaf|nrc|volkskrant)[- ]?app\b/iu,
  /^(?:play|take|try)\s+(?:our|today's|the daily|this|the)\b[^.!?]{0,60}\b(?:quiz|puzzle|wordle|crossword|sudoku|game)\b/iu,
];

// Beschrijvingen tellen alleen als de kop zelf een spel of actie aankondigt; nieuwsberichten kunnen onderaan een losse oproep bevatten.
const PROMO_BESCHRIJVING = /^(?:speel|raad|los|puzzel|doe mee|win|word abonnee|download onze|meld je aan voor onze)\b/iu;
const SPEL_OF_ACTIE = /(?<![\p{L}])(?:\p{L}*(?:woordspel|puzzel|quiz|sudoku)\p{L}*|prijsvraag|winactie|proefabonnement)(?![\p{L}])/iu;
const TOEGESCHREVEN_OPROEP = /(?:[,;:!?–—]|\s-)\s*[’'”"]?\s*(?:(?:zegt|zei|zeggen|aldus|adviseert|waarschuwt)\s+\p{L}|(?:roept|riep|roepen)\s+[^.!?;]{1,120}\bop\b)/iu;

const UITGEVER = /(?<![\p{L}])(?:nu\.nl|nos|ad|rtl|telegraaf|nrc|volkskrant)(?![\p{L}])/iu;

function normaal(t: unknown): string {
  if (typeof t !== "string") return "";
  return t.normalize("NFC").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim()
    .replace(/^(?:video|live|update)\s*[|:–—-]\s*/iu, "");
}

// "Promotie" en "commercial" zijn ook nieuwsonderwerpen (sportpromotie, proefschrift, reclamefilm).
const DUBBELZINNIG_LABEL = /^[\[(]?\s*(?:promotie|commercial)\s*[\])]?\s*[:|–—-]\s*(.*)$/iu;
const AANBIEDING = /^(?:(?:nu|hier)\s+)?(?:ontvang|ontdek|bestel|koop|profiteer|probeer|bespaar|claim|scoor|boek|download|geniet|gratis|korting)\b|^(?:(?:nu|alleen|exclusief|tot|vanaf)\s+)*(?:\d+\s*%\s*)?(?:korting|aanbieding)\b/iu;
const BETAALDE_OMSCHRIJVING = /^(?:dit\s+(?:is\s+)?(?:een\s+)?(?:gesponsord|betaald|commercieel)\s+(?:bericht|artikel|item)|(?:advertorial|gesponsorde content|sponsored content|partnercontent|branded content)(?![\p{L}]))/iu;

/** Promotie van een uitgever: dagelijkse spellen, prijsvragen, abonnementsacties en eigen producten. */
export function isPromotie(titel: unknown, link?: unknown, beschrijving?: unknown): boolean {
  if (isPromotieLink(link)) return true;
  const t = normaal(titel);
  if (!t) return false;
  // Een abonneelabel is op zichzelf geen promotie; beoordeel de kop erachter.
  const inhoud = t.replace(/^(?:exclusief|alleen)\s+voor\s+(?:onze\s+)?abonnees\s*[:|–—-]\s*/iu, "");
  if (ADVERTENTIELABEL.test(inhoud)) return true;
  if (TOEGESCHREVEN_OPROEP.test(inhoud)) return false;
  // Alleen oproepen voor openbare (nood)informatie zijn geen promotie van een uitgever.
  // Winacties, spellen en eigen producten van de uitgever blijven onder de gewone filterregels vallen.
  const informatieoproep = /^(?:(?:abonneer|abonneert)\s+(?:je|u|jullie)\s+(?:(?:nu|hier|gratis|vandaag)\s+)*op|(?:meld|schrijf)\s+(?:je|u)\s+(?:(?:nu|hier|gratis)\s+)*aan\s+voor|(?:download|installeer|ontdek|probeer)(?:\s+(?:nu|hier|gratis))*)\s+(\p{L}+)/iu.exec(inhoud);
  if (informatieoproep && !/^(?:onze|ons|deze|dit)$/iu.test(informatieoproep[1]) && !UITGEVER.test(inhoud)) {
    if (/\b(?:nood(?:updates?|meldingen|melding|informatie|berichten|bericht|waarschuwingen)|alarmering\w*|alarmmeldingen|waarschuwing\w*|nl-alert|112|evacuatie\w*|overstroming\w*|ramp\w*)\b/iu.test(inhoud)) return false;
    if (/\b(?:nieuwsbrief|app|kanaal|berichten|meldingen)\s+(?:van|via)\s+(?:(?:de|het|uw|je|jouw)\s+)?(?:gemeente|overheid|rijksoverheid|politie|brandweer|ambulance(?:dienst)?|hulpdiensten|burgemeester|wethouder|rijkswaterstaat|ggd|provincie|waterschap|veiligheidsregio|ministerie|knmi|rivm)\b/iu.test(inhoud)) return false;
  }
  if (PROMO_KOP.some((re) => re.test(inhoud))) return true;
  const label = inhoud.match(DUBBELZINNIG_LABEL);
  if (label) {
    const rest = label[1].trim();
    if (ADVERTENTIELABEL.test(rest) || PROMO_KOP.some((re) => re.test(rest)) || AANBIEDING.test(rest) || BETAALDE_OMSCHRIJVING.test(normaal(beschrijving))) return true;
  }
  // Bijv. "Het Woord: speel de puzzel van vandaag".
  const spel = inhoud.match(/^([^:|]{1,40})\s*[:|]\s*(.+)$/u);
  if (spel && /^(?:het woord|wordle|vorto|(?:de |onze )?(?:dagelijkse )?(?:woordspel|puzzel|sudoku|quiz|kruiswoordpuzzel|cryptogram|woordzoeker|prijsvraag|winactie|giveaway))$/iu.test(spel[1].trim())
      && (PROMO_KOP.some((re) => re.test(spel[2])) || /^(?:speel|raad|los|puzzel|doe mee|win|test)\b/iu.test(spel[2]))) return true;
  // Bijv. "Het Woord: speel de puzzel van vandaag" of een korte spelnaam met een uitnodiging in de omschrijving.
  const b = normaal(beschrijving);
  if (b && SPEL_OF_ACTIE.test(t) && PROMO_BESCHRIJVING.test(b) && t.split(" ").length <= 4) return true;
  return false;
}

/** Een gepubliceerde kaart is promotie als de eigen kop of alle bronnen promotie zijn. */
export function isPromotieItem(item: unknown): boolean {
  if (!item || typeof item !== "object") return false;
  const i = item as { kop?: unknown; ai?: unknown; samenvatting?: unknown; bronnen?: unknown };
  const bronnen = Array.isArray(i.bronnen) ? i.bronnen.filter((b) => b && typeof b === "object") as { href?: unknown; ft?: unknown; fd?: unknown }[] : [];
  if (isPromotie(i.kop, undefined, i.ai) || isPromotie(i.kop, undefined, i.samenvatting)) return true;
  if (bronnen.length > 0 && bronnen.every((b) => isPromotie(b.ft, b.href, b.fd))) return true;
  // Openbare, al opgeschoonde data heeft geen fd meer; de eigen korte spelkop kan nog met de bronbeschrijving worden herkend.
  return bronnen.length > 0 && bronnen.every((b) => isPromotie(i.kop, b.href, b.fd));
}
