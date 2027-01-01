import { pasRegelsToe, promptRegels, regelVoor } from "./primair-regels";
import { isDagQuota, meetChat, meetFout, schatTokens, type Meting } from "../../src/budget";
import { openBron } from "../../src/open-bronnen";
import { openPrompt, pasOpenToe } from "./open-regels";
import { controleerSom, vageKop } from "./somcheck";
import { verifieerSommen } from "./verificatie";
import { stripBronvermelding } from "../../src/bronvermelding";
import { heleTekst, kapOpZin, puntKlaar } from "../../src/afkap";

import { llmTimeoutMs, metRetry } from "../../src/llm-aanroep";
import { RATES, MODELLEN_TERUGVAL, isKleinModel, isModelWeg } from "../../src/modellen";

import { llmCode, logLlmFout } from "./llmfout";
import { groq, zai, openrouter, mistral, keten, ruimteVoor, ruimteVoorHerpoging, type LlmState, type OpenRouterOpslag, type Verzoek, type Wacht } from "./llm";
// Workers AI: samenvattingen in eenvoudig Nederlands. Houdt neuronen bij (echte usage, anders geschat uit tokens); externe aanbieders tellen tokens, geen neuronen.
export { RATES };
// Laatste AI-fout van een run (#431): alleen een korte, opgeschoonde melding; nooit prompt, artikeltekst, sleutels of headers.
export type AiBron = "cloudflare" | "groq" | "zai" | "openrouter" | "mistral";
export type AiLaatsteFout = { soort: "aanroep" | "output"; bericht: string; tijd: string; bron?: AiBron };
// fails = fAanroep + fOutput (aiFouten in de run-meta); terugval = pogingen via de externe keten, terugvalGroq = daarvan geslaagd via Groq
export type Usage = Meting & { officieleRuimte?: () => number; laatsteModel?: string; kleinModel?: string; magKlein?: () => boolean; llmTimeoutMs?: number; magRetry?: () => boolean; fAanroep?: number; fOutput?: number; laatsteFout?: AiLaatsteFout; laatsteBron?: string; laatsteAfgekapt?: boolean; afgekapt?: number; terugval?: number; terugvalGroq?: number; somAfgekeurd?: number; somHerpoging?: number; somOpgegeven?: number; verifCalls?: number; verifAfgekeurd?: number; verifFouten?: number; verifMs?: number; aanbieders?: Record<string, { inTok: number; outTok: number }>; llm?: { sleutel?: string; openrouterSleutel?: string; zaiSleutel?: string; openrouterOpslag?: OpenRouterOpslag; mistralSleutel?: string; mistralMaandTokens?: string; mistralTussenpoos?: string; state: LlmState; groqEerst?: boolean; cloudflare?: boolean; cloudflareFout?: string; wacht?: Wacht } };

// Alleen een echte Cloudflare-dagquota-fout (zelfde regel als #79) telt als "Cloudflare op"; geen brede regex.
export const ketenQuota = (e: unknown) => e instanceof KetenFout && !!e.cloudflare && isDagQuota(e.cloudflare);
class KetenFout extends Error {
  constructor(public cloudflare?: string, public laatste?: { bron?: AiBron; bericht: string }) { super(`AI-keten uitgeput${cloudflare ? `; cloudflare: ${cloudflare}` : ""}`); }
}
const LEEG = "Leeg AI-antwoord";

/** Korte, veilige foutmelding: zonder URL's/querystrings, sleutels en lange tokens, op één regel, max 160 tekens. */
export function schoonBericht(m: unknown): string {
  const s = String(m instanceof Error ? m.message : m ?? "")
    .replace(/https?:\/\/\S*/gi, "").replace(/\bBearer\s+\S+/gi, "").replace(/[?&][\w%-]+=\S*/g, "")
    .replace(/\b(?:api[_-]?key|key|token|secret|authorization)\b\s*[:=]?\s*\S+/gi, "")
    .replace(/[A-Za-z0-9_\-.]{24,}/g, "…").replace(/\s+/g, " ").trim();
  return s.slice(0, 160) || "onbekende fout";
}
const zetFout = (u: Usage, soort: AiLaatsteFout["soort"], bericht: unknown, bron?: string) => {
  u.fails++;
  if (soort === "aanroep") u.fAanroep = (u.fAanroep || 0) + 1; else u.fOutput = (u.fOutput || 0) + 1;
  u.laatsteFout = { soort, bericht: schoonBericht(bericht), tijd: new Date().toISOString(), ...(bron === "cloudflare" || bron === "groq" || bron === "zai" || bron === "openrouter" || bron === "mistral" ? { bron } : {}) };
};
/** Aanroep of keten mislukt (exception, HTTP-fout, keten uitgeput). */
export const telAanroepFout = (u: Usage, e: unknown) => zetFout(u, "aanroep", e instanceof KetenFout && e.laatste ? e.laatste.bericht : e, e instanceof KetenFout ? e.laatste?.bron : undefined);
/** Antwoord ontvangen, maar leeg, geen geldige JSON of nul bruikbare items. */
export const telOutputFout = (u: Usage, bericht: string, bron?: string) => zetFout(u, "output", bericht, bron);

const STIJL =
  "Je schrijft voor de Nederlandse nieuwssite 'Nieuws in Kort'. Schrijf voor volwassenen in eenvoudig Nederlands (B1): korte zinnen (liefst hooguit 15 woorden, nooit meer dan 20), gewone woorden; leg jargon en moeilijke woorden kort uit. Schrijf afkortingen bij eerste gebruik voluit. " +
  "Gebruik ALLEEN feiten uit de aangeleverde tekst; verzin niets, geen eigen mening. Is de bron Engels, schrijf dan toch in het Nederlands. Namen en getallen precies overnemen.";

const externe = (u: Usage) => u.llm?.wacht?.verzoekenOver === 0 ? [] :
  [groq(u.llm?.sleutel), zai(u.llm?.zaiSleutel), openrouter(u.llm?.openrouterSleutel, u.llm?.openrouterOpslag), mistral(u.llm?.mistralSleutel, u.llm?.mistralMaandTokens, u.llm?.mistralTussenpoos)].filter((a): a is NonNullable<typeof a> => !!a);

export async function chat(ai: Ai, model: string, sys: string, user: string, maxTokens: number, u: Usage, json = false, alleenExtern = false): Promise<string> {
  const v = { sys, user, maxTokens, json };
  let laatsteExtern: { bron?: AiBron; bericht: string } | undefined;
  u.laatsteBron = undefined; u.laatsteModel = undefined; u.laatsteAfgekapt = false;
  const extern = async () => keten(externe(u), u.llm?.state || {}, v, (naam, _model, antwoord) => {
    u.laatsteBron = naam; u.laatsteAfgekapt = antwoord.afgekapt === true;
    u.calls++; u.inTok += antwoord.inTok; u.outTok += antwoord.outTok;
    const t = (u.aanbieders ||= {})[naam] ||= { inTok: 0, outTok: 0 }; t.inTok += antwoord.inTok; t.outTok += antwoord.outTok;
  }, u.llm ? (u.llm.wacht ||= { totaal: 0 }) : undefined, (naam, e) => { laatsteExtern = { bron: naam as AiBron, bericht: schoonBericht(e) }; });
  const cf = async (gekozenModel: string) => {
    const tarief = RATES[gekozenModel] || [10000, 30000];
    if (!ai || u.llm?.cloudflare === false) throw new Error("Cloudflare niet beschikbaar");
    if (u.officieleRuimte) {
      const kosten = ((schatTokens(sys + user) * 1.5 + 32) * tarief[0] + maxTokens * tarief[1]) / 1e6;
      if (kosten > u.officieleRuimte()) throw new Error("AI-budget voor volledige officiële bron uitgeput");
    }
    let r: any;
    const i0 = u.inTok, o0 = u.outTok, start = Date.now();
    const tokensCf = (i: number, o: number) => { const t = (u.aanbieders ||= {}).cloudflare ||= { inTok: 0, outTok: 0 }; t.inTok += u.inTok - i; t.outTok += u.outTok - o; };
    try {

      // timeout + hooguit één retry (#873); elke mislukte poging wordt apart gemeten, want een niet-afgebroken call kan toch neuronen kosten
      r = await metRetry(() => ai.run(gekozenModel as any, {
          messages: [{ role: "system", content: sys }, { role: "user", content: user }],
          max_tokens: maxTokens, max_completion_tokens: maxTokens, temperature: 0.3,
          chat_template_kwargs: { enable_thinking: false, thinking: false },
          ...(json ? { response_format: { type: "json_object" } } : {}),
        } as any), { model: gekozenModel, timeoutMs: llmTimeoutMs(u.llmTimeoutMs), onFout: (e) => meetFout(u, tarief, sys + user, maxTokens, e), magRetry: u.magRetry, geenRetry: !!u.officieleRuimte });
    } catch (e) { tokensCf(i0, o0); logLlmFout(llmCode(e), "cloudflare", gekozenModel, Date.now() - start); throw e; }
    u.calls++;
    meetChat(u, tarief, sys + user, String(r?.response ?? ""), r?.usage);
    tokensCf(i0, o0);
    const txt = typeof r?.response === "string" ? r.response : r?.response ? JSON.stringify(r.response) : r?.choices?.[0]?.message?.content || "";
    if (!txt) { logLlmFout("LLM_PARSE", "cloudflare", gekozenModel, Date.now() - start); throw new Error(LEEG); }
    u.laatsteBron = "cloudflare"; u.laatsteModel = gekozenModel;
    u.laatsteAfgekapt = r?.choices?.[0]?.finish_reason === "length" || r?.finish_reason === "length"; // uitvoer door max_tokens afgekapt (#2612)
    return String(txt);
  };
  let txt: string;
  let cloudflareFout = u.llm?.cloudflareFout;
  try {
    if (alleenExtern || u.llm?.groqEerst && u.llm.sleutel || u.llm?.cloudflare === false) txt = await extern();
    else {
      try { txt = await cf(model); } catch (e) {
        cloudflareFout = e instanceof Error ? e.message : String(e);
        if (u.llm && isDagQuota(cloudflareFout)) { u.llm.cloudflare = false; u.llm.cloudflareFout = cloudflareFout; }
        if (!isDagQuota(cloudflareFout) && isModelWeg(e)) {
          // Afgeschaft of onbekend model (#1642): duidelijk loggen en doorgaan met het volgende Workers AI-model.
          console.error(`llm: model afgeschaft of onbekend model=${model}; terugval naar volgend model`);
          for (const volgend of MODELLEN_TERUGVAL) {
            if (volgend === model) continue;
            if (u.magKlein && !u.magKlein()) continue; // budget op of tier zonder klein model: geen extra Workers AI-poging
            try { return await cf(volgend); } catch (volgendFout) {
              cloudflareFout = volgendFout instanceof Error ? volgendFout.message : String(volgendFout);
              if (isModelWeg(volgendFout)) console.error(`llm: model afgeschaft of onbekend model=${volgend}; terugval naar volgend model`);
              if (u.llm && isDagQuota(cloudflareFout)) { u.llm.cloudflare = false; u.llm.cloudflareFout = cloudflareFout; break; }
            }
          }
        } else if (!isDagQuota(cloudflareFout) && u.kleinModel && u.kleinModel !== model && u.magKlein?.()) {
          try { return await cf(u.kleinModel); } catch (kleinFout) {
            cloudflareFout = kleinFout instanceof Error ? kleinFout.message : String(kleinFout);
            if (u.llm && isDagQuota(cloudflareFout)) { u.llm.cloudflare = false; u.llm.cloudflareFout = cloudflareFout; }
          }
        }
        const leeg = cloudflareFout === LEEG;
        if (leeg) u.terugval = (u.terugval || 0) + 1; // leeg Cloudflare-antwoord: de externe keten is de terugval
        txt = await extern();
        if (leeg && u.laatsteBron === "groq") u.terugvalGroq = (u.terugvalGroq || 0) + 1;
      }
    }
  } catch { throw new KetenFout(cloudflareFout, laatsteExtern || (cloudflareFout ? { bron: "cloudflare", bericht: schoonBericht(cloudflareFout) } : undefined)); }
  return txt.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}
function jsonFrom(s: string): any {
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  const a2 = s.indexOf("["), b2 = s.lastIndexOf("]");
  const tryP = (x: string) => { try { return JSON.parse(x); } catch { return undefined; } }; // geen geldige JSON: volgende kandidaat (of ongeparsed model-antwoord)
  return (a >= 0 && b > a && tryP(s.slice(a, b + 1))) ?? (a2 >= 0 && b2 > a2 ? tryP(s.slice(a2, b2 + 1)) : undefined);
}

// Een door max_tokens afgekapt antwoord (finish_reason "length") is onbetrouwbaar: de laatste tekst kan midden in een zin eindigen. Niets daaruit gebruiken (#2612);
// de bestaande terugval (klein model / externe keten) en afkeur-route nemen het over, zonder extra aanroepen.
function afgekaptNul<T>(u: Usage, lees: (txt: string) => Map<number, T>, txt: string): Map<number, T> {
  if (!u.laatsteAfgekapt) return lees(txt);
  u.afgekapt = (u.afgekapt || 0) + 1;
  console.error("LLM-fout LLM_AFGEKAPT", u.laatsteBron || "onbekend", u.laatsteModel || "");
  return new Map();
}

// JSON-stap met één terugval (#431): geeft Cloudflare een leeg of onbruikbaar antwoord, dan precies één keer opnieuw via de externe keten
// (Groq eerst, binnen de bestaande limieten). Geen extra Cloudflare-aanroep en geen lus; blijft het leeg, dan telt dat als fout en gaat de run door.
async function jsonStap<T>(ai: Ai, model: string, sys: string, user: string, maxTokens: number, u: Usage, json: boolean, lees: (txt: string) => Map<number, T>): Promise<Map<number, T>> {
  const start = Date.now();
  const txt = await chat(ai, model, sys, user, maxTokens, u, json);
  const out = afgekaptNul(u, lees, txt);
  if (out.size) return out;
  const bron = u.laatsteBron;
  // Een leeg antwoord is al door chat()/cf() gelogd; hier alleen een niet-leeg antwoord met kapotte JSON of zonder items (geen dubbele regel).
  if (txt) logLlmFout("LLM_PARSE", bron || "onbekend", u.laatsteModel || model, Date.now() - start);
  const reden = !txt ? LEEG : !jsonFrom(txt) ? "Geen geldige JSON" : "Geen bruikbare items";
  const v: Verzoek = { sys, user, maxTokens, json };
  if (bron === "cloudflare" && u.kleinModel && u.kleinModel !== u.laatsteModel && u.magKlein?.()) {
    u.terugval = (u.terugval || 0) + 1;
    try {
      const kleinTxt = await chat(ai, u.kleinModel, sys, user, maxTokens, u, false);
      const kleinOut = afgekaptNul(u, lees, kleinTxt);
      if (kleinOut.size) return kleinOut;
      if (kleinTxt) logLlmFout("LLM_PARSE", u.laatsteBron || "onbekend", u.kleinModel, Date.now() - start);
      if (u.laatsteBron !== "cloudflare") { telOutputFout(u, reden, u.laatsteBron); return out; }
    } catch (e) { telAanroepFout(u, e); return out; }
  }
  if (bron !== "cloudflare" || !u.llm || !ruimteVoor(externe(u), u.llm.state, v)) { telOutputFout(u, reden, bron); return out; }
  u.terugval = (u.terugval || 0) + 1;
  try {
    const opnieuw = afgekaptNul(u, lees, await chat(ai, model, sys, user, maxTokens, u, json, true));
    if (opnieuw.size) { if (u.laatsteBron === "groq") u.terugvalGroq = (u.terugvalGroq || 0) + 1; return opnieuw; }
    telOutputFout(u, reden, u.laatsteBron);
  } catch (e) { telAanroepFout(u, e); }
  return out;
}

export type In = { /** interne invoer, gaat niet naar publieke data (#1604) */ extraInvoer?: string; id: number; cat: string; bronnen: string[]; titels: string[]; tekst: string; url?: string; artikel?: string[]; origineel?: string };
export type Sum = { /** interne brontekst voor hercontrole van nieuwe samenvattingen (#1604) */ extraInvoer?: string; kop: string; ai: string; samenvatting: string; punten: string[]; aanvulling?: string[]; feiten?: string[]; geenNieuws?: boolean; /** vingerafdruk van de brontekst voor her-samenvatten bij inhoudelijke wijziging */ bronKern?: string; /** tijdstip (ms) van her-samenvatten na inhoudelijke bronwijziging */ bijgewerkt?: number; /** alleen gezet na geslaagde AI-feitencontrole */ geverifieerd?: string; bronVersie?: import("./verificatie").BronVersie };

/** Antwoord van het model → sommen per id (nog niet gecontroleerd). */
function leesSommen(txt: string, items: In[]): Map<number, Sum> {
  const out = new Map<number, Sum>();
  const j = jsonFrom(txt);
  const arr = Array.isArray(j) ? j : j?.items;
  for (const x of Array.isArray(arr) ? arr : []) {
    const id = Number(x?.id);
    const bron = items.find((i) => i.id === id);
    if (!bron) continue;
    if (bron.url && (openBron(bron.url) || regelVoor(bron.url)) && x?.nieuwswaarde === false) {
      out.set(id, { kop: "", ai: "Geen nieuwswaarde.", samenvatting: "", punten: [], geenNieuws: true });
      continue;
    }
    // bron (nieuwssite) is nooit verkoper of kanaal (#488): "via iCulture" eruit, alleen bij een nieuwe som (geen extra AI, geen hash-churn)
    const zb = (t: string) => stripBronvermelding(t, bron.bronnen);
    const s: Sum = { kop: str(x.kop, 90), ai: zb(zin(x.ai, 240)), samenvatting: zb(zin(x.samenvatting, 900)), punten: (Array.isArray(x.punten) ? x.punten : []).map((p: any) => puntKlaar(zb(str(p, 10000)), 140)).filter(Boolean).slice(0, 2) };
    if (vageKop(s.kop)) {
      // Een feedtitel mag de kerncontrole niet laten afkeuren.
      for (const titel of bron.titels) {
        const schoon = str(titel, 10000);
        if (!/[\p{L}\p{N}]/u.test(schoon)) continue;
        const kandidaat = schoon.length > 90 ? schoon.slice(0, 90).replace(/\s+\S*$/, "") || schoon : schoon;
        const bronTekst = `${bron.titels.join(" ")} ${bron.tekst}`;
        const veilig = [schoon, kandidaat].every((kop) => {
          return controleerSom({ ...s, kop }, bronTekst).ok;
        });
        if (veilig) s.kop = kandidaat;
        break;
      }
    }
    if (s.kop && s.ai) out.set(id, s);
  }
  return out;
}

const bronRegels = (s: Sum, b: In, tekst: string) => pasRegelsToe(s, b.url!, b.origineel || tekst, b.artikel || [], b.titels[0] || "");

/** Controle (#476): goede sommen (met opgeschoonde punten) naar `goed`, de rest naar `slecht`.
 *  `items` optioneel: als opgegeven, wordt brontekst per item meegegeven aan controleerSom (#2512). */
function keurSommen(res: Map<number, Sum>, goed: Map<number, Sum>, slecht: Set<number>, items?: In[]) {
  for (const [id, s] of res) {
    const bron = items?.find((i) => i.id === id);
    const brontekst = bron ? `${bron.titels.join(" ")} ${bron.tekst}` : undefined;
    if (s.geenNieuws) { goed.set(id, s); continue; }
    const c = controleerSom(s, brontekst);
    if (!c.ok) { slecht.add(id); continue; }
    if (bron?.url && openBron(bron.url)) {
      const vast = pasOpenToe(c.som as Sum, bron.url, bron.artikel || [], bron.titels[0] || "");
      if (vast) goed.set(id, vast); else slecht.add(id);
    } else if (bron?.url && regelVoor(bron.url)) {
      const gecontroleerd = bronRegels(c.som as Sum, bron, brontekst || "");
      if (gecontroleerd) goed.set(id, gecontroleerd); else slecht.add(id);
    } else goed.set(id, c.som);
  }
}

/** Per bericht gecontroleerd (worker/src/somcheck.ts). Afgekeurde berichten krijgen precies één herpoging via de externe keten (zoals de jsonStap-terugval:
 *  binnen de limieten, geen extra Cloudflare-aanroep, geen lus). Wat dan nog afgekeurd is of ontbreekt, staat niet in het resultaat; `afgekeurd` krijgt die id's
 *  (alleen de echt afgekeurde, niet de door het model overgeslagen berichten), zodat de aanroeper er geen samenvatting voor bewaart. */
export async function summarize(ai: Ai, model: string, items: In[], u: Usage, afgekeurd?: Set<number>): Promise<Map<number, Sum>> {
  const sys = STIJL + " Antwoord alleen met geldige JSON, zonder uitleg of markdown.";
  const prompt = (lijst: In[]) =>
    `Vat elk bericht samen in nieuwsstijl. Geef per bericht:\n- "kop": nieuwskop, liefst 6 tot 10 woorden: wie of wat (waar) plus de kern of uitkomst, niet alleen wie praat. Staat er een citaat in de titel, dan mag de kern ervan in de kop (X noemt Y 'grote PR-machine'). Fout: "Discussie over voetballer X". Goed: "Trainer X: speler Y mag vertrekken", "Premier Z stapt op na verlies stemming" (alleen als het zo in de tekst staat). Schrijf concreet, zonder vaag oordeel. Geen vraag, uitroepteken of clickbait\n- "ai": 1 of 2 korte zinnen met de kern en de data, plaatsen, adressen en namen uit de tekst. Waarom het ertoe doet alleen als de bron dat zegt, anders een tweede concreet feit. Nooit "Dit is belangrijk" of "Dit gaat over". Herhaal de kop niet. Noem het belangrijkste getal in "ai" of "samenvatting"\n` +
    `- "samenvatting": 2 tot 3 korte zinnen met de belangrijkste feiten\n- "punten": hooguit 2 korte kernpunten (elk max 12 woorden), alleen feiten die nog niet in de samenvatting staan; anders een lege lijst\n` +
    `Alleen wat letterlijk in titel of tekst staat: geen interpretatie, gevolgen of oorzaken. De nieuwsbron is nooit verkoper, aanbieder of kanaal. Onduidelijke afkortingen (zoals GCC) neutraal overnemen, niet uitleggen. Liever tegenwoordige tijd en actieve vorm ("is", niet "wordt"). Te dunne tekst: schrijf kort wat er staat; gok niet.\n` +
    `VERBODEN: "staat beschreven op", "is te vinden op", "is te lezen op", "houdt een liveblog", "is live te volgen", "X punten en Y reacties", "het artikel staat", "het artikel beschrijft". Schrijf NOOIT over het artikel of de bron zelf. Schrijf GEEN overzichtssamenvatting van een top-10 of ranglijst alsof één item het nieuwsfeit is. Neem getallen en rangnummers exact over uit de tekst. Bij een ingekorte lijst alleen de zichtbare rangnummers noemen, nooit ontbrekende posities invullen.\n` +
    `TOESCHRIJVING EN NUMMERS: schrijf beweringen, waarschuwingen, schattingen en verdenkingen toe aan de bron of instantie ("volgens de politie", "meldt het KNMI", "volgens het OM"). OM: een verdachte is geen dader, noem geen namen van verdachten. Neem telefoonnummers en alarmnummers (zoals 0900-0904 vs 112), data en bedragen exact over en verwissel ze nooit. Geen ongesourced commentaar, opvulling of dubbele zinnen.\n` +
    `Antwoord als {"items":[{"id":1,"kop":"...","ai":"...","samenvatting":"...","punten":["..."]}]}\n\nBerichten:\n` +
    JSON.stringify(lijst.map((i) => {
      const p = openBron(i.url);
      const r = i.url ? regelVoor(i.url) : undefined;
      return { id: i.id, bron: i.bronnen.join(", "), titel: i.titels.join(" | "), tekst: i.tekst, ...(p ? { regels: openPrompt(p) } : r ? { regels: promptRegels(r) } : {}) };
    })) + (lijst.some((i) => openBron(i.url) || (i.url && regelVoor(i.url))) ? "\nVolg per bericht de extra regels in het veld regels; die gaan voor de algemene instructies. Geef bij een bericht zonder nieuwswaarde ook id en nieuwswaarde: false." : "");
  // kleine modellen: geen JSON-modus (niet overal ondersteund), wel JSON vragen en eruit vissen
  const small = isKleinModel(model);
  // Minder uitvoer per bericht, met vaste ruimte voor de JSON-structuur.
  const tokens = (n: number) => (small ? 150 : 180) * n + 80;
  const res = await jsonStap(ai, model, sys, prompt(items), tokens(items.length), u, !small, (txt) => leesSommen(txt, items));
  const goed = new Map<number, Sum>(), slecht = new Set<number>();
  keurSommen(res, goed, slecht, items);
  if (!slecht.size) return goed;
  u.somAfgekeurd = (u.somAfgekeurd || 0) + slecht.size;
  const opnieuw = items.filter((i) => slecht.has(i.id));
  const v: Verzoek = { sys, user: prompt(opnieuw), maxTokens: tokens(opnieuw.length), json: !small };
  if (u.llm && ruimteVoor(externe(u), u.llm.state, v)) {
    u.somHerpoging = (u.somHerpoging || 0) + opnieuw.length;
    try {
      const tweedeTxt = await chat(ai, model, sys, v.user, v.maxTokens, u, v.json, true);
      const tweede = afgekaptNul(u, (txt) => leesSommen(txt, opnieuw), tweedeTxt); // ook de herpoging: afgekapte uitvoer nooit accepteren (#2612)
      keurSommen(tweede, goed, new Set(), opnieuw);
    } catch (e) { telAanroepFout(u, e); }
  }
  for (const id of slecht) if (!goed.has(id)) { afgekeurd?.add(id); u.somOpgegeven = (u.somOpgegeven || 0) + 1; }
  return goed;
}

/** Verplichte samenvatting + tweelaags controle (somcheck + AI-feitencontrole). Maximaal 1 herpoging met strengere instructie; bij 2x afkeur -> afgekeurd, bij uitval van de controle zelf -> controleUitval (altijd fail-closed naar neutrale link). */
export async function summarizeMetVerificatie(
  ai: Ai,
  model: string,
  items: In[],
  u: Usage,
  opties?: { afgekeurd?: Set<number>; controleUitval?: Set<number>; bestaand?: Map<number, Sum>; zonderHerpoging?: Set<number> }
): Promise<Map<number, Sum>> {
  const afgekeurd = opties?.afgekeurd;
  const controleUitval = opties?.controleUitval;
  const sys = STIJL + " Antwoord alleen met geldige JSON, zonder uitleg of markdown.";
  const basisPrompt = (lijst: In[], redenen?: Map<number, string>) =>
    `Vat elk bericht samen in nieuwsstijl. Geef per bericht:\n- "kop": nieuwskop, liefst 6 tot 10 woorden: wie of wat (waar) plus de kern of uitkomst, niet alleen wie praat. Schrijf concreet, zonder vaag oordeel. Geen vraag, uitroepteken of clickbait\n- "ai": 1 of 2 korte zinnen met de kern en de data, plaatsen, adressen en namen uit de tekst. Nooit "Dit is belangrijk" of "Dit gaat over". Herhaal de kop niet. Noem het belangrijkste getal in "ai" of "samenvatting"\n` +
    `- "samenvatting": 2 tot 3 korte zinnen met de belangrijkste feiten\n- "punten": hooguit 2 korte kernpunten (elk max 12 woorden), alleen feiten die nog niet in de samenvatting staan; anders een lege lijst\n` +
    `Alleen wat letterlijk in titel of tekst staat: geen interpretatie, gevolgen of oorzaken. De nieuwsbron is nooit verkoper, aanbieder of kanaal. Onduidelijke afkortingen neutraal overnemen, niet uitleggen. Te dunne tekst: schrijf kort wat er staat; gok niet.\n` +
    `VERBODEN: "staat beschreven op", "is te vinden op", "is te lezen op", "houdt een liveblog", "is live te volgen", "X punten en Y reacties", "het artikel staat", "het artikel beschrijft". Schrijf NOOIT over het artikel of de bron zelf. Neem getallen en rangnummers exact over uit de tekst.\n` +
    `TOESCHRIJVING EN NUMMERS: schrijf beweringen, waarschuwingen, schattingen en verdenkingen toe aan de bron of instantie ("volgens de politie", "meldt het KNMI", "volgens het OM"). OM: een verdachte is geen dader, noem geen namen van verdachten. Neem telefoonnummers en alarmnummers (zoals 0900-0904 vs 112), data en bedragen exact over en verwissel ze nooit. Geen ongesourced commentaar, opvulling of dubbele zinnen.\n` +
    (redenen && redenen.size
      ? "STRENGE HERPOGING: de vorige samenvatting is afgekeurd. Herstel exact de genoemde fouten, blijf 100% bij de brontekst, neem elk nummer en telefoonnummer letterlijk over en schrijf elke bewering expliciet toe aan de bron.\n" +
        "Afkeuringsredenen per id: " + JSON.stringify(Object.fromEntries(redenen)) + "\n"
      : "") +
    `Antwoord als {"items":[{"id":1,"kop":"...","ai":"...","samenvatting":"...","punten":["..."]}]}\n\nBerichten:\n` +
    JSON.stringify(lijst.map((i) => { const r = i.url ? regelVoor(i.url) : undefined; return { id: i.id, bron: i.bronnen.join(", "), titel: i.titels.join(" | "), tekst: i.tekst, ...(openBron(i.url) ? { regels: openPrompt(openBron(i.url)!) } : r ? { regels: promptRegels(r) } : {}) }; })) +
    (lijst.some((i) => openBron(i.url) || (i.url && regelVoor(i.url))) ? "\nVolg per bericht de extra regels in het veld regels; geef bij een bericht zonder nieuwswaarde ook id en nieuwswaarde: false." : "");

  const small = isKleinModel(model);
  const tokens = (n: number) => (small ? 150 : 180) * n + 80;
  const goed = new Map<number, Sum>();
  const herpogingRedenen = new Map<number, string>();

  // Poging 1: bestaande, nog niet gecontroleerde caches eerst als zodanig controleren.
  const bestaand = opties?.bestaand;
  let res1: Map<number, Sum>;
  if (bestaand?.size) {
    res1 = new Map();
    for (const i of items) {
      const s = bestaand.get(i.id);
      if (s) res1.set(i.id, { kop: s.kop, ai: s.ai, samenvatting: s.samenvatting, punten: Array.isArray(s.punten) ? s.punten : [] });
    }
    const nieuw = items.filter((i) => !bestaand.has(i.id));
    if (nieuw.length) {
      const gegenereerd = await jsonStap(ai, model, sys, basisPrompt(nieuw), tokens(nieuw.length), u, !small, (txt) => leesSommen(txt, nieuw));
      for (const [id, s] of gegenereerd) res1.set(id, s);
    }
  } else res1 = await jsonStap(ai, model, sys, basisPrompt(items), tokens(items.length), u, !small, (txt) => leesSommen(txt, items));
  const kandidaten1: { id: number; bron: In; som: Sum }[] = [];
  for (const [id, s] of res1) {
    const bron = items.find((i) => i.id === id);
    if (!bron) continue;
    if (s.geenNieuws) { goed.set(id, s); continue; }
    const voorbereid = bron.url && openBron(bron.url) ? pasOpenToe(s, bron.url, bron.artikel || [], bron.titels[0] || "") : bron.url && regelVoor(bron.url) ? bronRegels(s, bron, bron.titels.join(" ") + " " + bron.tekst) : s;
    const c = voorbereid ? controleerSom(voorbereid, `${bron.titels.join(" ")} ${bron.tekst}`) : { ok: false as const, reden: "open bron niet publiceerbaar" };
    if (c.ok) kandidaten1.push({ id, bron, som: c.som });
    else herpogingRedenen.set(id, c.reden);
  }

  // Verplichte AI-verificatie op poging 1 (fail-closed bij uitval)
  if (kandidaten1.length) {
    const v1 = await verifieerSommen(ai, model, kandidaten1, u);
    if (v1.status === "fout") {
      for (const k of kandidaten1) controleUitval?.add(k.id);
      // Ook items die laag 1 al faalden kunnen zonder werkende verificatie niet veilig gepubliceerd worden.
      for (const id of herpogingRedenen.keys()) controleUitval?.add(id);
      return goed;
    }
    for (const k of kandidaten1) {
      const o = v1.oordelen.get(k.id);
      if (!o) controleUitval?.add(k.id);
      else if (o.ok) goed.set(k.id, k.som);
      else { u.verifAfgekeurd = (u.verifAfgekeurd || 0) + 1; herpogingRedenen.set(k.id, o.reden || "feitencontrole afgekeurd"); }
    }
  }

  if (!herpogingRedenen.size) return goed;
  u.somAfgekeurd = (u.somAfgekeurd || 0) + herpogingRedenen.size;
  const opnieuw = items.filter((i) => herpogingRedenen.has(i.id) && !opties?.zonderHerpoging?.has(i.id));
  const retryPrompt = basisPrompt(opnieuw, herpogingRedenen);
  const v: Verzoek = { sys, user: retryPrompt, maxTokens: tokens(opnieuw.length), json: !small };
  const magExtern = opnieuw.length > 0 && !u.officieleRuimte && !!u.llm && await ruimteVoorHerpoging(externe(u), u.llm.state, v, u.llm.wacht?.nu);
  const magCf = !!(ai && u.llm?.cloudflare !== false);
  // Alleen een beoordeelde herpoging is een afkeuring; technische uitval mag geen blokkade van 24 uur geven (#1683).
  const beoordeeld = new Set<number>();
  if (opnieuw.length && !u.officieleRuimte && (magExtern || magCf)) {
    u.somHerpoging = (u.somHerpoging || 0) + opnieuw.length;
    try {
      const tweedeTxt = await chat(ai, model, sys, v.user, v.maxTokens, u, v.json, magExtern);
      const tweede = afgekaptNul(u, (txt) => leesSommen(txt, opnieuw), tweedeTxt);
      const kandidaten2: { id: number; bron: In; som: Sum }[] = [];
      for (const [id, s] of tweede) {
        const bron = opnieuw.find((i) => i.id === id);
        if (!bron) continue;
        if (s.geenNieuws) { goed.set(id, s); continue; }
        const voorbereid = bron.url && openBron(bron.url) ? pasOpenToe(s, bron.url, bron.artikel || [], bron.titels[0] || "") : bron.url && regelVoor(bron.url) ? bronRegels(s, bron, bron.titels.join(" ") + " " + bron.tekst) : s;
        const c = voorbereid ? controleerSom(voorbereid, `${bron.titels.join(" ")} ${bron.tekst}`) : { ok: false as const, reden: "open bron niet publiceerbaar" };
        if (c.ok) kandidaten2.push({ id, bron, som: c.som });
        else beoordeeld.add(id);
      }
      if (kandidaten2.length) {
        const v2 = await verifieerSommen(ai, model, kandidaten2, u);
        if (v2.status === "fout") {
          for (const k of kandidaten2) controleUitval?.add(k.id);
        } else {
          for (const k of kandidaten2) {
            const o = v2.oordelen.get(k.id);
            if (!o) controleUitval?.add(k.id);
            else if (o.ok) goed.set(k.id, k.som);
            else { beoordeeld.add(k.id); u.verifAfgekeurd = (u.verifAfgekeurd || 0) + 1; }
          }
        }
      }
    } catch (e) { telAanroepFout(u, e); }
  }

  for (const id of herpogingRedenen.keys()) {
    if (goed.has(id) || controleUitval?.has(id)) continue;
    // Officiële bronnen krijgen bewust geen herpoging: daar telt de eerste afkeuring.
    if (!beoordeeld.has(id) && !u.officieleRuimte && !opties?.zonderHerpoging?.has(id)) { controleUitval?.add(id); continue; }
    afgekeurd?.add(id);
    u.somOpgegeven = (u.somOpgegeven || 0) + 1;
  }
  return goed;
}
const str = (x: any, n: number) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, n);
// Hele zinnen binnen n tekens (#2612): nooit een harde knip midden in een woord of zin.
const zin = (x: any, n: number) => kapOpZin(str(x, 100000), n);


// Prompt-echo (#378): het model herhaalt soms de instructie i.p.v. het bericht te schrijven; zo'n tekst nooit tonen of bewaren.
export function isPromptEcho(t: string): boolean {
  return /^\W*herschrijf\b/i.test(t) || /nieuws in (het )?kort'|eenvoudig nederlands \(b1\)|geef alleen de tekst zelf|alleen feiten uit de aangeleverde tekst/i.test(t);
}

export async function simpelWeer(ai: Ai, model: string, knmi: string, u: Usage): Promise<string> {
  const sys = STIJL + " Geef alleen de tekst zelf.";
  const user = `Herschrijf dit weerbericht voor heel Nederland in 2 of 3 korte, simpele zinnen (max 60 woorden). Noem vanmiddag/vanavond/morgen en verschillen tussen noord, midden en zuid alleen als dat erin staat. Getallen precies overnemen.\n\n${knmi.slice(0, 1500)}`;
  const t = heleTekst((await chat(ai, model, sys, user, 160, u)).replace(/\s+/g, " ").trim(), u.laatsteAfgekapt);
  return isPromptEcho(t) ? "" : t;
}

// "Lees verder": per bericht een langere uitleg (3–5 alinea's) en per bron de kernpunten, uit de artikeltekst zelf.
type DiepIn = { id: number; kop: string; kort: string; bronnen: { site: string; tekst: string }[] };
export type Diep = { uitleg: string[]; perBron: { site: string; punten: string[]; href?: string }[] };
export async function verdiep(ai: Ai, model: string, items: DiepIn[], u: Usage): Promise<Map<number, Diep>> {
  const sys = STIJL + " Antwoord alleen met geldige JSON, zonder uitleg of markdown.";
  const user =
    `Schrijf voor elk bericht een eenvoudige langere uitleg voor wie meer wil weten dan de korte samenvatting ("kort").\n` +
    `- "uitleg": 3 tot 5 korte alinea's (samen 120 tot 220 woorden): wat er precies gebeurde, de achtergrond, wie erbij betrokken zijn, wat het betekent en wat er nu gaat gebeuren. Vul "kort" aan met nieuwe details (getallen, achtergrond) en herhaal geen zin uit "kort". Noem een bronnaam nooit als verkoper, aanbieder of kanaal ("via iCulture"). Alleen wat in de bronteksten staat.\n` +
    `- "perBron": per bron 0 tot 4 korte kernpunten (elk max 15 woorden) met relevante aanvullende feiten die díe bron meldt. Herhaal "kort" en "uitleg" niet en voeg geen algemene opvulling toe; laat een bron zonder aanvullende feiten weg. "site" precies zoals aangeleverd.\n` +
    `Antwoord als {"items":[{"id":1,"uitleg":["alinea","..."],"perBron":[{"site":"...","punten":["..."]}]}]}\n\nBerichten:\n` +
    JSON.stringify(items);
  return jsonStap(ai, model, sys, user, 750 * items.length + 100, u, true, (txt) => {
  const out = new Map<number, Diep>();
  const j = jsonFrom(txt);
  const arr = Array.isArray(j) ? j : j?.items;
  for (const x of Array.isArray(arr) ? arr : []) {
    const id = Number(x?.id);
    const src = items.find((i) => i.id === id);
    if (!src) continue;
    const uitleg = (Array.isArray(x.uitleg) ? x.uitleg : String(x.uitleg || "").split(/\n\s*\n/)).map((p: any) => stripBronvermelding(zin(p, 900), src.bronnen.map((b) => b.site))).filter((p: string) => p.length > 20).slice(0, 6);
    const perBron = (Array.isArray(x.perBron) ? x.perBron : [])
      .map((b: any) => {
        const naam = str(b?.site, 60);
        const exact = src.bronnen.find((s) => s.site === naam);
        const varianten = [...new Set(src.bronnen.filter((s) => s.site.trim().toLowerCase() === naam.toLowerCase()).map((s) => s.site))];
        const site = exact?.site ?? (varianten.length === 1 ? varianten[0] : naam);
        return { site, punten: (Array.isArray(b?.punten) ? b.punten : []).filter((p: any) => typeof p === "string").map((p: string) => puntKlaar(str(p, 100000), 160)).filter(Boolean).slice(0, 4) };
      })
      .filter((b: any) => b.punten.length && src.bronnen.some((s) => s.site === b.site));
    if (uitleg.join(" ").length >= 250) out.set(id, { uitleg, perBron });
  }
  return out;
  });
}
