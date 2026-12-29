import { incidentBuitenland } from "../../src/regio";
// Deel algemeen nieuws conservatief in op basis van bronpad en titel.
type Cat = "f1" | "voetbal" | "auto" | "sport" | "tech" | "nl" | "buitenland";
// Thuisbatterij-/stroomberichten van een autobron (Electrek) zonder enig autowoord zijn geen autonieuws (#1469); met Tesla/EV/auto blijft het Auto.
const ENERGIE_WOORD = /\b(?:thuisbatterij\w*|home batter(?:y|ies)|stroomrekening|bill credits|zonnepanelen|solar panels?)\b/i;
const AUTO_SIGNAAL = /\b(?:auto|auto's|autos|ev|evs|elektrische auto\w*|tesla|cybertruck|powerwall|laadpaal|laadpalen|charger|chargers|charging|car|cars|vehicle|truck|rivian|lucid|byd)\b/i;
// Feedbeschrijving: alleen sterke, eenduidige voetbalsignalen (geen clubnamen, Oranje of losse woorden; "oud-voetballer" niet).
const VOETBAL_BESCHRIJVING = /(?<!oud-)\b(?!oud-)(?:[a-z]+-?)?voetbal(?:l?ers?|sters?|clubs?|bond|trainers?|podcasts?)(?![a-z])|\b(?:eredivisie|champions league|europa league|knvb)\b/i;
// Overige sport (#435): eenduidige sportwoorden en sportnamen. "Schaatsen" is alleen sport zonder weer-/natuurijscontext (Thialf en wedstrijdwoorden wegen zwaarder); kale "dart" (NASA) telt niet.
const SPORT_WOORD = /\b(?:darts\w*|darters?|dartsters?|wielrenn(?:ers?|sters?|en)|wielerploeg|wielrennen|tour de france|giro d'italia|vuelta|parijs-roubaix|ronde van (?:vlaanderen|frankrijk|italië|spanje)|tennis(?:sers?|sters?|toernooi)?|wimbledon|roland garros|australian open|hockey(?:ers?|sters?)?|basketbal(?:ler|ster)?|volleybal(?:ler|ster)?|handbal(?:ler|ster)?|atletiek|judoka'?s?|roeiers?|rugby|nba|nfl|olympische (?:winter)?spelen|paralympische spelen|thialf|pdc|world matchplay)\b/i;
const SCHAATS_WOORD = /\b(?:schaatsen|schaatsers?|schaatsster|schaatsploeg|schaatstoernooi|wereldbeker schaatsen|thialf)\b/i;
const SPORT_NAAM = /\b(?:pogačar|pogacar|vingegaard|evenepoel|van der poel|van aert|kjeld nuis|jutta leerdam|femke kok|fallon sherrock|luke littler|michael van gerwen|gian van veen)\b/i;
const WEER_ZONDER_SPORT = /\b(?:natuurijs|ijsdikte|dooi|vorst|ijsvrij|ijsmeester|weerbericht|weersverwachting|weeronline|weerplaza|knmi|wak|ijsclub|elfstedentocht|code (?:geel|oranje|rood))\b/i;
const SPORT_WEDSTRIJD = /\b(?:thialf|wk|ek|nk|wereldbeker|kampioenschap|medaille)\b/i;
// Dubbelzinnige woorden (zwemmers gered, Tina Turner) tellen alleen met wedstrijdcontext; afstanden alleen met een uitslagwoord.
const SPORT_VAGE = /\b(?:zwemm(?:ers?|sters?)|turn(?:er|ster)s?)\b/i;
const SPORT_CONTEXT = /\b(?:wint|wk|ek|nk|olympisch\w*|medaille|record|finale|toernooi)\b/i;
const SPORT_AFSTAND = /\b(?:500|1\.?000|1\.?500|3\.?000|5\.?000|10\.?000)\s?(?:meter|m)\b/i;
const SPORT_UITSLAG = /\b(?:wint|winst|zege|rit|race|brons|zilver|goud|record|wereldrecord)\b/i;
// Buitenlandse voetbalclubs/competities (#435): sterke namen altijd; losse (Chelsea, Inter) alleen met sportpad of uitslag. Steden (Barcelona, Madrid) blijven geen voetbal.
const CLUB_STERK = /\b(?:real madrid|atl[ée]tico madrid|manchester (?:united|city)|premier league|la liga|bundesliga|serie a|stamford bridge|bayern m[üu]nchen|borussia dortmund|paris saint-germain|fc barcelona)\b/i;
const CLUB_LOS = /\b(?:chelsea|inter|liverpool|arsenal|tottenham|juventus|psg|levante|barcelona|ac milan|dortmund|bayern|atl[ée]tico)\b/i;
function sportWoord(tekst: string): boolean {
  if (SPORT_WOORD.test(tekst) || SPORT_NAAM.test(tekst)) return true;
  if (SPORT_VAGE.test(tekst) && SPORT_CONTEXT.test(tekst)) return true;
  if (SPORT_AFSTAND.test(tekst) && SPORT_UITSLAG.test(tekst)) return true;
  return SCHAATS_WOORD.test(tekst) && (!WEER_ZONDER_SPORT.test(tekst) || SPORT_WEDSTRIJD.test(tekst));
}
const AUTOMERK = "tesla|volkswagen|bmw|toyota|kia|hyundai|renault|peugeot|volvo|byd";
const AUTOWOORD = new RegExp(String.raw`\b(?:automerk|autofabrikant|crashtest\w*|elektrische|auto(?:['’]s|s)?|ev|rijtest|${AUTOMERK}|laadpaal|apk)\b`, "gi");
const SHOWROOMNIEUWS = new RegExp(String.raw`\b(?:${AUTOMERK})\b[^.!?,;:]{0,60}\bshowrooms?\b`, "i");

// Een instantie of beroep is op zichzelf geen bewijs van politieoptreden.
const POLITIE = /\b(?:politie|agenten)\b/i;
const POLITIE_VOERTUIG = new RegExp(String.raw`\b(?:(?:(?:dienst|politie)-?)?(?:auto(?:['’]s|s)?|wagens?|voertuig(?:en)?)|bussen?|motoren?|evs?|${AUTOMERK})\b`, "i");
// Misdrijf of politiezaak: met politie in dezelfde titel is het geen autonieuws; getuigenoproepen ook zonder.
const POLITIEZAAK = /(?<![\p{L}])(?:getuigen|\p{L}*diefstal\p{L}*|dief|dieven|gestolen|inbraak|inbrekers?|overval\p{L}*|verdachten?|aanhouding\p{L}*|zoekt|zoeken|onderzoekt|onderzoeken|beschoten|schietpartij|mishandel\p{L}*|vernield|vernieling\p{L}*|drugs|fraude)(?![\p{L}])/iu;
const GETUIGENOPROEP = /\bgetuigen\s+(?:gezocht|gevraagd)\b|\bzoekt\s+getuigen\b/i;
const VOERTUIGNIEUWS =/\b(?:test(?:en|te|ten|s)?|proef(?:rit\w*)?|koopt|kopen|aankoopt|aankopen|kocht(?:en)?|aangeschaft|aanschaf\w*|krijgt|krijgen|kreeg|kregen|bestel\w*|leas\w*|geleverd|gebruik(?:t|en|te|ten)?|rijdt|rijden|reed|reden)\b/i;

const WEGGEBRUIKER = String.raw`(?:fietser\w*|wielrenner\w*|voetganger\w*|wandelaar\w*|bromfietser\w*|scooterrijder\w*|motorrijder\w*|passanten?|kind(?:eren)?|man|vrouw|jongen|meisje|(?:politie)?agent(?:en)?)`;
const BOTSINGSDOEL = String.raw`(?:${WEGGEBRUIKER}|auto(?:['’]s|s)?|vrachtwagen|tram|trein|boom|lantaarnpaal|etalage|gevel|woning|huis|schuur|afrastering)`;
const LIDWOORD = String.raw`(?:(?:een|de|het|twee|drie|meerdere|enkele|\d+)\s+)?`;
const RIJDEN = String.raw`(?:rijdt|rijd|reed|rijden|reden)`;

// Bij 'rijdt ... aan' en 'rijdt tegen' bepaalt het geraakte doel of het over een botsing gaat.
const EXTRA_INCIDENT = [
  String.raw`\b${RIJDEN}\s+${LIDWOORD}(?:(?:\d+-jarige|jonge|oudere)\s+)?${BOTSINGSDOEL}\s+aan\b(?!\s+boord\b)`,
  String.raw`\b${RIJDEN}\b[^.!?,;:\n]{0,60}\b(?:in op|tegen)\s+${LIDWOORD}${BOTSINGSDOEL}\b`,
  String.raw`\b${BOTSINGSDOEL}\s+(?:(?:is|zijn|werd|werden|wordt|worden)\s+)?(?:aangereden|geraakt|geschept)\b`,
  String.raw`\b(?:overrijdt|overrijden|overreed|overreden|verongeluk\w*|ramt|ramde|geramd)\b`,
  String.raw`\b(?:raakt|raken|raakte|raakten|geraakt|schept|schepte|schepten)\s+${LIDWOORD}(?:(?:\d+-jarige|jonge|oudere)\s+)?${BOTSINGSDOEL}\b`,
  String.raw`\b(?:belandt|belanden|belandde|belandden|beland|${RIJDEN})\b[^.!?,;:\n]{0,30}\b(?:in\s+${LIDWOORD}(?:sloot|gracht|kanaal|water|vijver)|over de kop)\b`,
  String.raw`\b(?:vliegt|vloog|vliegen|vlogen|gevlogen)\s+in\s+(?:brand|de\s+brand)\b`,
  String.raw`\b(?:doodgereden|doodrij(?:dt|den|d)|doodreed|doodreden|omvergereden|omverrij(?:dt|den|d)|omverreed|omverreden)\b`,
  String.raw`\b${RIJDEN}\b[^.!?,;:]{0,60}\b(?:dood|omver)\b`,
  String.raw`\b(?:raakt|raken|raakte|raakten|schiet|schieten|schoot|schoten|vliegt|vliegen|vloog|vlogen|glijdt|glijden|gleed|gleden|slipt|slippen|slipte|slipten)\b[^.!?,;:]{0,40}\bvan\s+de\s+weg\b`,
  String.raw`\bvan\s+de\s+weg\s+(?:geraakt|raken|raakt|raakte|raakten|geschoten|gevlogen|gegleden|geslipt)\b`,
  String.raw`\b(?:verliest|verliezen|verloor|verloren)\s+(?:de\s+)?macht\s+over\s+(?:het\s+)?stuur\b`,
  String.raw`\bmacht\s+over\s+(?:het\s+)?stuur\s+(?:verliest|verliezen|verloor|verloren)\b`,
].join("|");
const POLITIEOPTREDEN = String.raw`\b(?:aangehouden|arresteer\w*|gearresteerd|achtervolg\w*|vluchtauto|in beslag genomen|verkeerscontrole\w*|alcoholcontrole\w*|blaastest\w*|rijverbod\w*)\b|\b(?:politie|agenten)\b[^.!?,;:\n]{0,60}\b(?:controleer\w*\s+(?:de\s+)?(?:bestuurders?|automobilist(?:en)?)|test\w*\s+(?:de\s+)?(?:bestuurders?|automobilist(?:en)?)|houd(?:t|en)\s+${LIDWOORD}(?:bestuurders?|automobilist(?:en)?|verdachten?|man|vrouw)(?:\s+van\s+[^.!?,;:\n]{1,35})?\s+aan|op (?:alcohol|drugs)|in beslag)\b`;
const INCIDENT_WERKWOORD = new RegExp(String.raw`\b(?:botst|botste|gebotst|crasht|crashte|gecrasht|overleden|omgekomen|neergestoken|doorgereden)\b|\bin brand\b|\b(?:raakte|raakten)\s+gewond\b|\bgewond(?:en)?\s+bij\s+(?:een\s+)?(?:aanrijding|ongeval|ongeluk|botsing|crash|brand)\b|${POLITIEOPTREDEN}|${EXTRA_INCIDENT}`, "i");
const INCIDENT = new RegExp(String.raw`\b(?:ongeluk\w*|ongeval\w*|verkeersongeval\w*|crash\w*|botsing\w*|botst\w*|kop-staart\w*|aanrijding\w*|gewond\w*|brand|steekwonden|spookrijd\w*)\b|${INCIDENT_WERKWOORD.source}`, "i");
const ALGEMEEN_VERKEERSNIEUWS = /\b(?:kop|a2|snelweg|brandstofprijzen?)\b/i;
// Productveiligheid, terugroepacties en techniek die botsingen voorkomt blijven Auto.
const PRODUCTVEILIG = /\b(?:terugroep\w*|teruggeroepen|recall\w*|bescherm\w*|veiligheidssyste(?:em|men)|voorkom(?:t|en|ing)|vermindert|verminderen|airbags?|remsyste(?:em|men)|kans op)\b|\broept\b[^.!?]{0,80}\bterug\b|\brisico op\b/i;
const ECHT_GEBEURD = new RegExp(String.raw`\b(?:ongeluk|ongeval|aanrijding|crash)\b|\bna\s+(?:een\s+)?(?:botsing|brand)\b|${INCIDENT_WERKWOORD.source}`, "i");
const TERUGROEP = /\b(?:terugroep\w*|teruggeroepen|recall\w*)\b|\broept\b[^.!?]{0,80}\bterug\b/i;
const VOORKOMEN = /\b(?:voorkom(?:t|en|ing)?|voorkwam(?:en)?)\b/i;
const BESCHERMING = /\b(?:verminder(?:t|en|de|den)?|bescherm\w*)\b/i;
const ONGEVAL_GENOEMD = new RegExp(String.raw`\b(?:ongeluk\w*|ongeval\w*|aanrijding\w*|botsing\w*|crash\w*|brand|botst\w*|gebotst|gewond\w*)\b|${EXTRA_INCIDENT}`, "i");
const ONGEVAL_NAAM = /\b(?:ongeluk|ongeval|aanrijding|botsing|crash|brand)\b/gi;

// Een genoemd ongeval op een concrete plaats, of een ongeval waarna iets gebeurde, is echt gebeurd.
function concreetOngeval(deel: string): boolean {
  for (const m of deel.matchAll(ONGEVAL_NAAM)) {
    const begin = m.index || 0;
    const voor = deel.slice(0, begin);
    const na = deel.slice(begin + m[0].length);
    if (/\bna\s+(?:(?:een|het|de)\s+)?(?:(?:zwaar|ernstig|dodelijk)\s+)?(?:(?:auto|verkeers)-)?$/i.test(voor)) return true;
    if (/^(?:\s+\S+){0,4}?\s+(?:in|bij|op|nabij|te)\s+(?:(?:de|het)\s+)?\p{Lu}/u.test(na)) return true;
  }
  return false;
}

// "Airbag voorkomt letsel bij ongeluk in Doetinchem": het letsel bleef uit, het ongeluk gebeurde wel.
function echteOmstandigheid(bereik: string): string {
  const m = /\b(?:bij|na|tijdens)\s+(?:(?:een|het|de)\s+)?(?:(?:zwaar|ernstig|dodelijk)\s+)?(?:(?:auto|verkeers)-?)?(?:ongeluk|ongeval|aanrijding|botsing|crash|brand)\b/i.exec(bereik);
  if (!m) return "";
  const rest = bereik.slice(m.index);
  return concreetOngeval(rest) ? rest : "";
}

// Haal alleen het voorkomen incident weg; de plaats van een voorkomen aanrijding maakt die niet echt.
function zonderVoorkomen(deel: string): string {
  const m = VOORKOMEN.exec(deel);
  if (!m) return deel;
  const voor = deel.slice(0, m.index);
  const na = deel.slice(m.index + m[0].length);
  if (/^\s*niet\b/i.test(na) || /\bniet\s+(?:(?:te|kunnen|kan)\s+)*$/i.test(voor)) return voor + " " + na;

  const verbindingen = [...voor.matchAll(/\b(?:dat|die|waarmee|waardoor|zodat|om|welke)\b/gi)];
  const verbinding = verbindingen.find((v) => ONGEVAL_GENOEMD.test(voor.slice((v.index || 0) + v[0].length)));
  const naZonderHulpwerkwoord = na.replace(/\b(?:kan|kunnen|kon|konden|moet|moeten|zal|zullen|zou|zouden|helpt|helpen|te)\b/gi, "").trim();
  const hulpwerkwoord = /\b(?:kan|kunnen|kon|konden|moet|moeten|zal|zullen|zou|zouden|wil|willen|helpt|helpen)\b/i.test(voor);
  const achterwaarts = !!verbinding || ((!naZonderHulpwerkwoord || (hulpwerkwoord && /^voorkomen$/i.test(m[0]))) && ONGEVAL_GENOEMD.test(voor));

  if (achterwaarts) {
    let begin = verbinding?.index;
    if (begin === undefined) {
      // Hoofdzin met hulpwerkwoord: "Volvo kan aanrijdingen in Doetinchem voorkomen".
      const eerste = ONGEVAL_GENOEMD.exec(voor);
      begin = eerste?.index ?? voor.length;
      if (INCIDENT_WERKWOORD.test(voor) && !/\b(?:kan|kunnen|moet|moeten|zal|zullen|zou|zouden|wil|willen)\b/i.test(voor)) return voor;
    }
    const bereik = voor.slice(begin);
    const rest = na.replace(/^\s+(?:in|bij|op|nabij)\s+\p{Lu}[\p{L}'’-]*/u, " ");
    return [voor.slice(0, begin), echteOmstandigheid(bereik), zonderVoorkomen(rest)].join(" ");
  }
  return [voor, echteOmstandigheid(na)].join(" ");
}

function productveiligheidZonderIncident(kop: string, koppen: string[] = [kop]): boolean {
  // Een terugroepactie blijft Auto, ook als de aanleiding een eerdere brand of storing was.
  if (TERUGROEP.test(kop)) return true;
  if (!PRODUCTVEILIG.test(kop)) return false;
  const delen = [...new Set(koppen)].flatMap((titel) => titel.split(/[,;:.!?\n|]+|\s+[–—-]\s+|\b(?:nadat|toen|waarbij|maar|terwijl|hoewel)\b/i));
  return !delen.some((oorspronkelijk) => {
    // Voorwaarden en risico's beschrijven geen gebeurd incident.
    const mogelijk = oorspronkelijk.replace(/\b(?:als|indien|wanneer|mocht|mochten|ingeval|in\s+geval\s+van|(?:kans|risico|gevaar)\s+(?:op|dat))\b.*/i, " ");
    const deel = zonderVoorkomen(mogelijk);
    if (BESCHERMING.test(oorspronkelijk) || VOORKOMEN.test(oorspronkelijk)) {
      return INCIDENT_WERKWOORD.test(deel) || concreetOngeval(deel);
    }
    return ECHT_GEBEURD.test(deel);
  });
}
function geldigeBron(href: string): boolean {
  try { new URL(href); return true; } catch { return false; }
}
const CRASHTEST = /\bcrash[- ]?tests?\w*\b/i;
const TITELDELEN = /([,;!?]|\.(?=\s|$)|\s+(?:maar|terwijl|waarna)\s+)/i;

function isPolitieAutoproduct(titel: string): boolean {
  return titel.split(TITELDELEN).some((deel) => POLITIE.test(deel) && POLITIE_VOERTUIG.test(deel) && VOERTUIGNIEUWS.test(deel));
}

function zonderCrashtest(titel: string): string {
  if (!CRASHTEST.test(titel)) return titel;
  return titel.split(TITELDELEN).map((deel) => {
    if (!CRASHTEST.test(deel)) return deel;
    return deel.replace(/\bcrash[- ]?tests?\w*\b/gi, " ")
      .replace(/\b(?:botsing\w*|botst\w*|gebotst|crasht?|crashte|crashes)\b/gi, " ")
      .replace(/\b(?:rijdt|reed|rijden|rijd)\b[^.!?]{0,60}\btegen\b/gi, " ");
  }).join("");
}

export function sportCat({ cat, kop, hrefs, besch = "", regioContext, koppen }: { cat: string; kop: string; hrefs: string[]; besch?: string; regioContext?: { ai?: string; samenvatting?: string }; koppen?: string[] }): Cat | null {
  // Autobronnen publiceren ook F1/voetbal: die cat mag omhoog (F1 > voetbal > auto).
  if (!["nl", "buitenland", "tech", "auto", "sport"].includes(cat)) return null;
  const paden = hrefs.map((href) => { try { return new URL(href).pathname.toLowerCase(); } catch { return ""; /* geen geldige URL: geen pad */ } });
  const pad = (re: RegExp) => paden.some((p) => re.test(p));
  const f1 = /\b(?:formule\s*1|f1|grand prix|gp|verstappen|lando norris|oscar piastri|charles leclerc|lewis hamilton|george russell|fernando alonso|carlos sainz|kimi antonelli|isack hadjar|red bull racing|pole position|poleposition|pitstop)\b/i.test(kop);
  const club = /\b(?:ajax|psv|feyenoord|az|fc twente)\b/i.test(kop);
  // Samenstellingen (amateurvoetballer, voetbalclub) tellen; "oud-voetballer" niet, want die komt ook in showbizz voor. Losse woorden als club, wedstrijd, race of finale zijn geen signaal.
  const sportpad = pad(/\/(?:nieuws\/)?sport(?:\/|$)/);
  const voetbalWoord = /(?<!oud-)\b(?!oud-)(?:[a-z]+-?)?voetbal(?:l?ers?|sters?|clubs?|bond|stadion|wedstrijd|fans?|supporters?|trainer|competitie|seizoen|podcasts?)?(?![a-z])/i.test(kop);
  const voetbal = club || VOETBAL_BESCHRIJVING.test(besch) || voetbalWoord || (sportpad && /\b(?:spits|doelman|aanvaller|middenvelder|scheidsrechter|bondscoach)\b/i.test(kop)) || CLUB_STERK.test(kop) || (CLUB_LOS.test(kop) && (sportpad || /\b\d{1,2}-\d{1,2}\b/.test(kop))) || /\b(?:eredivisie|champions league|europa league|knvb|doelpunt)\b/i.test(kop) || (/\boranje\b/i.test(kop) && /\b(?:voetbal|bondscoach|koeman|wk|ek)\b/i.test(kop));
  if (pad(/(?:\/formule-?1(?:\/|$)|\/formula1(?:\/|$)|\/f1(?:\/|$)|nossportformule1)/) || f1) return "f1";
  if (pad(/\/(?:voetbal|eredivisie|champions-league|football|soccer)(?:\/|$)/) || voetbal) return "voetbal";
  // Energie-regel komt ná de voorrang van F1 en voetbal: die onderwerpen blijven Sport, ook met energiewoorden.
  if (cat === "auto" && ENERGIE_WOORD.test(`${kop} ${besch}`) && !AUTO_SIGNAAL.test(`${kop} ${besch}`) && !pad(/\/(?:auto|autos|autovisie|autosport|motogp|formule-?1|f1)(?:\/|$)/)) return "tech";
  // Motorsport zonder F1 (MotoGP, motorcoureurs) hoort bij Auto. Een motorsportpad telt niet als een andere bron onder /sport-overig/ ook een titel met een ander sportwoord heeft: dan is het verkeerd gerubriceerd, bv. een overleden turner (#1469). Een algemene sport-overig-bron alleen is geen bewijs tegen MotoGP/autosport.
  const overigSport = pad(/\/sport-overig(?:\/|$)/);
  const andereSport = overigSport && (SPORT_VAGE.test(kop) || sportWoord(kop) || sportWoord(besch));
  if ((!andereSport && pad(/\/sport\/(?:motogp|autosport)(?:[\/-]|$)/)) || /\b(?:motogp|motorcoureurs?|superbike)\b/i.test(kop) || (sportpad && /\b(?:coureurs?)\b/i.test(kop))) return "auto";
  // Overige sport: sportpad (/sport/, /darts/, /wielrennen/ ...) of eenduidig sportwoord in titel/beschrijving; voetbal, F1 en auto gingen al voor.
  if ((cat !== "auto" || overigSport) && (sportpad || overigSport || pad(/\/(?:darts|schaatsen|wielrennen|wielersport|tennis|hockey|basketbal|volleybal|handbal|zwemmen|atletiek|judo|rugby|olympische-spelen)(?:\/|$)/) || sportWoord(kop) || sportWoord(besch))) return "sport";
  const titels = koppen ?? [kop];
  const politiezaak = cat === "auto" && titels.some((titel) => GETUIGENOPROEP.test(titel) || (POLITIE.test(titel) && POLITIEZAAK.test(titel) && !isPolitieAutoproduct(titel)));
  if (politiezaak || titels.some((titel) => INCIDENT.test(zonderCrashtest(titel)))) {
    // De bronrubriek zegt weinig als in de kop een concrete gebeurtenis staat.
    if (cat === "auto" && hrefs.some(geldigeBron) && !productveiligheidZonderIncident(kop, koppen)) {
      return incidentBuitenland({ kop, ai: regioContext?.ai, omschrijving: besch, samenvatting: regioContext?.samenvatting, bronnen: hrefs.map((href) => ({ href })) }) ? "buitenland" : "nl";
    }
    return null;
  }
  if (ALGEMEEN_VERKEERSNIEUWS.test(kop)) return null;
  const politieVoertuignieuws = titels.some(isPolitieAutoproduct);
  if (!politieVoertuignieuws && POLITIE.test(kop)) return null;
  if (politieVoertuignieuws || pad(/\/(?:auto|autovisie)(?:\/|$)/) || titels.some((titel) => SHOWROOMNIEUWS.test(titel))) return "auto";
  return (kop.match(AUTOWOORD)?.length ?? 0) >= 2 ? "auto" : null;
}
export function herindeelSport(k: { cat: string; c: { cat?: string; t: string; href: string; s?: string }[] }): void {
  // Alle titels en bronpaden tellen mee, ook als de oudste bron een algemene feed is.
  k.cat = sportCat({ cat: k.cat, kop: k.c.map((c) => c.t).join(" "), koppen: k.c.map((c) => c.t), hrefs: k.c.map((c) => c.href), besch: k.c.map((c) => c.s || "").join(" ") }) || k.cat;
}
// Item uit een eerdere run of na de AI-stap: oorspronkelijke feedtitels (bronnen[].ft) en een ingekorte beschrijving (bronnen[].fd, alleen sterke voetbalsignalen) tellen mee naast de AI-kop, zodat herformulering de rubriek niet verandert.
export function sportCatItem(i: { cat: string; kop?: string; ai?: string; samenvatting?: string; bronnen?: { href?: string; ft?: string; fd?: string }[] }): Cat | null {
  const b = i.bronnen || [];
  const koppen = [...new Set([i.kop || "", ...b.map((x) => x.ft || "")])];
  return sportCat({ cat: i.cat, kop: koppen.join(" "), koppen, hrefs: b.map((x) => x.href || ""), besch: b.map((x) => x.fd || "").join(" "), regioContext: { ai: typeof i.ai === "string" ? i.ai : "", samenvatting: typeof i.samenvatting === "string" ? i.samenvatting : "" } });
}
