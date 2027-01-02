export type Cat = "nl" | "buitenland" | "tech" | "haarlem" | "showbizz" | "politiek" | "voetbal" | "f1" | "auto" | "sport";
export type Bron = { ft?: string; site: string; href: string; alleenLink?: boolean; licentie?: string; licentieUrl?: string; vermelding?: string };
export type Item = {
  nachtPromotie?: true; // Alleen in opgeslagen uurdata.
  id?: string;
  cat: Cat;
  kop: string;
  ai: string;
  samenvatting: string;
  punten: string[];
  /** Verplichte letterlijke details: veiligheidswaarschuwingen (NVWA/IGJ) en geneesmiddelwaarschuwingen (CBG). */
  aanvulling?: string[];
  tijd: string;
  /** De samenvatting heeft de verplichte AI-feitencontrole doorstaan. */
  geverifieerd?: boolean;
  officieel?: true;
  /** Nederlandse tijd (HH:MM) waarop de samenvatting na bronwijziging is bijgewerkt. */
  bijgewerkt?: string;
  slug?: string; // Vaste slug vanaf de eerste publicatie.
  gepubliceerd?: number; // Oorspronkelijke publicatietijd voor artikelmetadata.
  gewijzigd?: number; // Laatste inhoudelijke wijziging van de gepubliceerde tekst.
  /** Absolute publicatietijd in milliseconden sinds de Unix-epoch. */
  t?: number;
  bronnen: Bron[];
  beeld?: string; // oud veld: één afbeelding
  /** Foto's uit alle bronnen van dit bericht (ontdubbeld, eerste = beste). */
  beelden?: string[];
  /** Sleutel voor /meer?k=… : er staat extra tekst klaar achter "Lees verder" (uur-Worker). */
  meer?: string;
  /** Opgeslagen veto-context van een samengevoegd dagfeit (bijv. straat); nooit matchbewijs. */
  feitContext?: string[];
  /** Nog niet door AI samengevat: extractieve tekst uit de feed (uur-Worker). */
  ruw?: boolean;
  /** Bewust ingetrokken bericht. */
  ingetrokken?: boolean;
  /** Alleen in lokale opslag: oud id zonder teruggevonden inhoud. */
  oudBewaardId?: string;
  /** Geen toegestane bron: alleen een neutrale kop en links naar de uitgevers. */
  alleenLink?: boolean;
};
/** Extra tekst achter "Lees verder" (/meer). */
export type Meer = {
  uitleg?: string[];
  perBron?: { site: string; href: string; punten: string[] }[];
};
export type WeerDag = { dag: string; min: number; max: number; omschrijving?: string };
export type Weer = {
  plaats: string;
  bijgewerkt: string;
  nu?: { temp?: number; gevoel?: number; omschrijving?: string; van?: number; tot?: number };
  vandaag?: { min?: number; max?: number; neerslagkans?: number; wind?: string };
  verwachting: string;
  waarschuwing: string;
  dagen: WeerDag[];
  bronnen: Bron[];
};
export type Video = {
  t?: number;
  gisteren?: boolean;
  titel: string;
  ai: string;
  bron: string;
  href: string;
  embed?: string;
  thumb: string;
  populariteit: string;
  tijd: string;
  /** "short" = kort clipje (YouTube Shorts, Reels, X); "journaal" = uitzending/reportage. */
  soort?: Soort;
  /** Onderwerpgroep (#459): Nieuws, Politiek, Showbizz, Opvallend of Sport; ontbreekt in oude data (dan Nieuws). */
  groep?: "Nieuws" | "Politiek" | "Showbizz" | "Opvallend" | "Sport";
  /** Zelfde filmpje bij andere bronnen (na ontdubbelen). */
  ook?: Bron2[];
};
type Bron2 = { bron: string; href: string };
export type Soort = "short" | "journaal";
export type Data = {
  datum: string;
  dag_samenvatting?: string;
  weer: Weer;
  filmpjes: Video[];
  artikelVideos?: import("./youtube-api").ArtikelYoutube[];
  samenvattingen?: Record<string, { punten: string[]; bron: "ondertiteling" | "spraak"; sec?: number }>;
  items: Item[];
  gegenereerd?: string;
  /** Expliciet ingetrokken berichten; gewone dagelijkse afwezigheid is geen intrekking. */
  ingetrokken?: (string | { id: string; dag?: string })[];
  /** Artikel- en bron-id’s van kaarten die wachten op een gecontroleerde samenvatting. */
  hercontrole?: string[];
  /** Correcties voor eerder bewaarde berichten, ook van vorige dagen. */
  bewaardeCorrecties?: { id: string; dag?: string; item: Partial<Item> }[];
  /** Per bron ("<groep>|<bron-id>" uit bronnen.json): door de pipeline zelf geteld uit de feeds. */
  bronstats?: Record<string, BronStat>;
  /** uur-update: ai = "normaal" | "zuinig" | "krap" | "op" */
  uur?: { gegenereerd?: string; nieuw?: number; model?: string; ai?: string };
};
/** vandaag = items gepubliceerd sinds 00:00 Europe/Amsterdam; null = feed niet bereikbaar/onleesbaar. */
export type BronStat = { vandaag: number | null; laatste?: string; fout?: string; /** storing zonder fouttekst */ storing?: boolean; /** laatste keer dat ophalen lukte */ ok?: string };
export type View = "alles" | Cat | "filmpjes";
