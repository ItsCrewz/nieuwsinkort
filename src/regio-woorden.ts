// Gedeelde woordherkenning voor de serverindeling en het regiofilter in de frontend.
const BUITEN_ONGEVOELIG =/\b(Ierland|Iers\w*|Estland|Ests\w*|Ljubljana|Bangladesh|Bengaals\w*|Amerika(?!weg)\w*|Trump|Biden|China|Chin(?:ees|ese|ezen)|Rusland|Russ(?:isch\p{L}*|en|ia\p{L}*|e)|Poetin|Oekraïn\w*|Zelensky|Israël\w*|Gaza|Iran\w*|Spanje|Spaans\w*|Brazili\w+|Bolsonaro|Lula|Duitsland|Duits\w*|Frankrijk|Engeland|Brit(?:s|se|ten|ish|ain)|Brittannië|Londen|Italië|Itali\w+|Meloni|België|Belgisch\w*|Japan\w*|India(?!an)\w*|Canad\w+|Mexico|Turk(?!oois)\w+|Syri\w+|Libanon|Alaska|Cuba|Venezuela|Soedan|Finland|Zweden|Zweeds\w*|Bahama's|Washington|New York|Verenigde Staten|Florida|Californi(?:ë|e)|Texas|Louisiana|Alabama|Arizona|Nevada|Ohio|Oklahoma|Minnesota|Michigan|Tennessee|Hawaii|Los Angeles|Miami|Moskou|Kiev|Kyiv|Peking|Tokio|Teheran|Jeruzalem|Beiroet|Bagdad|Kaboel|Netanyahu|Likoed|Australi\w+|Noord-Korea|Kim Jong-un|Servi(?:ë|sch\w*|ër\w*)|Egypt\w*|Pakista\w+|Azi(?:ë|atisch\w*)|Kremlin|Hamas|Hezbollah|Houthi\w*)(?![\p{L}\d])/iu;
const BUITEN_GEVOELIG =/\b(VS|V\.S\.|Polen|Poolse?n?|Frans\w*|Congres|Senaat|Republikein\w*|Democraten)(?![\p{L}\d])/u;
// Een lidwoord duidt bij kleine letters op de aardpolen of inwoners, niet op het land.
const POLEN_LAND = /(?<!\bde\s)(?<!\bbeide\s)(?<!\btwee\s)\bpolen(?![\p{L}\d])/iu;
// "Frans" is ook een Nederlandse voornaam (Frans Bauer, Frans Duijts).
const FRANS_NAAM = /\bFrans(?=\s+(?:van|de|der|den|ten|ter|\p{Lu}))/gu;
export const BUITEN_WOORD = { test: (t: string) => BUITEN_ONGEVOELIG.test(t) || BUITEN_GEVOELIG.test(t.replace(FRANS_NAAM, "")) || POLEN_LAND.test(t) };
// Alleen sterke plaatsaanduidingen, voor de feedomschrijving (#476): daar is een landnaam vaak terloops ("exporteert naar Duitsland"),
// een Amerikaanse staat of de Verenigde Staten niet. Alleen VS, geen andere landen, wereldsteden of bijvoeglijke naamwoorden ("Amerikaanse investeerder").
export const BUITEN_LOCATIE =/\b(Verenigde Staten|Amerikaanse staat|Florida|Californi(?:ë|e)|Texas|Louisiana|Alabama|Arizona|Nevada|Ohio|Oklahoma|Minnesota|Michigan|Tennessee|Hawaii|Los Angeles|Chicago|Miami|Las Vegas|New York)(?![\p{L}\d])/iu;
// Hoofdletterongevoelig (#1330): een feed die "nederland" schrijft telt gelijk. Echte woordgrenzen (ook voor ë/é), zodat een deel van een langer woord geen anker is.
export const NL_ANKER = /(?<![\p{L}\d])(AEX|Nederland\p{L}*|Nederlander\p{L}*|Nederlandse?|kabinet|Tweede Kamer|Eerste Kamer|Den Haag|Haagse|Amsterdam\p{L}*|Rotterdam\p{L}*|Utrecht\p{L}*|Eindhoven|Groningen|Haarlem|Jetten|KNMI|ProRail|Rijkswaterstaat|Wekdienst|Schiphol|NS)(?![\p{L}\d])/iu;
export const nlAnker = (tekst: string) => NL_ANKER.test(tekst);
// Ook gebruikt door het regiofilter (filters.tsx), zodat filter en indeling dezelfde afweging maken.
export const heeftNlAnker = nlAnker;
