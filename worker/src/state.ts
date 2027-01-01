import { type Diep, type Sum } from "./ai";
import { type LlmState } from "./llm";
import { type YtCache } from "./videos";

// ---------------------------------------------------------------- clusteren
// ---------------------------------------------------------------- runner-DO
export const NIET_ALS_NIEUWS = new Set(["burgernet", "gemeenteraadhaarlem"]);

export const BEKENDMAKING_HINTS = /raadsbesluit|collegebesluit|verordening|verkeersbesluit|omgevingsplan|bestemmingsplan|apv|referendum|parkeer|evenement|sluiting|aanwijzing|exploitatie/i;

export const NEWS_CATS = ["nl", "tech", "haarlem", "showbizz", "politiek", "voetbal", "f1", "auto"];

export type State ={ officieleNeuronen?: number; /** dagmaximum primaire bronnen: bron-id → genormaliseerde links van vandaag */ primairDag?: Record<string, string[]>; primairPoging?: Record<string, { at: number; n: number; auteursrecht?: true }>; openDag?: Record<string, string[]>; openPoging?: Record<string, { at: number; n: number; wachtTot?: number }>; openProRail?: Record<string, { titel: string; datum: string; lastmod: number | null }>; llm?: LlmState; okAt?: Record<string, string>; kortAt?: number; /** eerst gezien (ms) per cluster zonder samenvatting, voor het bundelen van AI (#453) */ aiGezien?: Record<string, number>; /** clusters waarvan de AI-som na de herpoging nog afgekeurd werd (#476): sleutel → tijdstip (ms); die gaan extractief en kosten geen AI meer, tot ze na 24 uur vervallen */ somAfgekeurd?: Record<string, number>; datum: string; /** UTC-dag van de neuronenteller (Cloudflare reset 00:00 UTC) */ neuronDag?: string; /** tijdstip (ms) van deze state; KV-kopie met nieuwer stAt wint van DO-opslag */ stAt?: number; neurons: number; calls: number; inTok?: number; outTok?: number; geschat?: number; foutN?: number; sums: Record<string, Sum & { at: number }>; links: Record<string, string>; hashes?: Record<string, string>; kortHash?: string; kort?: string; weerHash?: string; weerTxt?: string; runs: number;
  /** Semantische dagparen: DO-state met bestaande KV-hartslag, geen losse writes. */
  dagOordelen?: import("./dagverificatie").DagCache;
  samenvatWachtrij?: Record<string, import("./samenvat-wachtrij").WachtrijBericht>;
  ytEmbed?: YtCache;
  /** artikeltekst per link (normLink); [] = niets bruikbaars/geweigerd */ art?: Record<string, string[]>;
  /** al via r.jina.ai geprobeerd */ artJ?: Record<string, 1>;
  /** laatste keer dat een artikeltekst is opgehaald (ms) */ artAt?: Record<string, number>;
  tabAfgekeurd?: Record<string, { inhoud: string; at: number }>;
  kortGeverifieerd?: string;
  kortBasis?: string[];
  /** bronversie per geverifieerd routineartikel; na een wijziging neemt de Worker het artikel over */
  routineBron?: Record<string, { dag: string; bronVersie: import("./verificatie").BronVersie; gewijzigd?: boolean; cluster?: string }>;
  /** Een vervroegde herkansing is al gebruikt voor deze afkeuringsperiode. */
  somHerkansd?: Record<string, true>;
  /** bronversie van afgekeurde samenvattingen; bij bronwijziging opnieuw proberen */ somAfgekeurdBron?: Record<string, import("./verificatie").BronVersie>;
  /** lopende herzieningen, ook als de oude samenvatting is verwijderd */ herzien?: Record<string, { sinds: number; bronVersie: import("./verificatie").BronVersie }>;
  /** uitgebreide uitleg per bericht (sleutel = normLink van de eerste bron) */ diep?: Record<string, Diep & { at: number }> };

export async function hash(s: string) {
  const b = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 16);
}
