// Durable Object `Budget`: één instantie ("dag") is de enige eigenaar van slot, video-neuronen en uurrem van
// /samenvatting (Pages Function roept deze aan via de binding BUDGET_DO). Logica: src/budget.ts.
import { haalYoutube, ruimKvYoutube, ruimYoutube, youtubeWektijd, YOUTUBE_DATA } from "./youtube-api";
import { verseYoutube, YOUTUBE_MAX_LEEFTIJD, type ArtikelYoutube } from "../../src/youtube-api";
import { DurableObject } from "cloudflare:workers";
import { BudgetLogica, type Reservering } from "../../src/budget";
// meting, foutclassificatie en UTC-dagteller: pure logica in src/budget.ts (ook voor de Pages Function), hier voor de Worker
export { utcDag, neuronFactor, aiFout, nieuwsNeuronen, zetDagTeller, quotaSleutel } from "../../src/budget";

interface BudgetEnv { NIEUWS: KVNamespace; YOUTUBE_API_KEY?: string }

export class Budget extends DurableObject<BudgetEnv> {
  private l = new BudgetLogica({
    get: (k: string) => this.ctx.storage.get(k), put: (k: string, v: unknown) => this.ctx.storage.put(k, v), delete: (k: string | string[]) => this.ctx.storage.delete(k as any),
    list: (o: { prefix: string; limit?: number }) => this.ctx.storage.list(o), putMany: (o: Record<string, unknown>) => this.ctx.storage.put(o), // putMany: één atomaire write
  } as any, {
    spiegel: async (datum, n) => {
      try { await this.env.NIEUWS.put(`vid-neurons:${datum}`, String(n), { expirationTtl: 3 * 86400 }); return true; }
      catch { console.error("budget: KV-spiegel schrijven mislukt"); return false; }
    },
    zaad: async (datum) => { try { return +((await this.env.NIEUWS.get(`vid-neurons:${datum}`)) || 0) || 0; } catch { console.error("budget: KV-spiegel lezen mislukt"); return null; } },
  }, Date.now, {
    zaad: async (datum) => { try { return JSON.parse((await this.env.NIEUWS.get(`groq-chat:${datum}`)) || "{}"); } catch { console.error("budget: Groq KV-spiegel lezen mislukt"); return null; } },
    spiegel: async (datum, stand) => {
      try { await this.env.NIEUWS.put(`groq-chat:${datum}`, JSON.stringify(stand), { expirationTtl: 3 * 86400 }); return true; }
      catch { console.error("budget: Groq KV-spiegel schrijven mislukt"); return false; }
    },
  });
  // Mutex: externe I/O (KV-zaad/-spiegel) opent de input gate, dus zonder dit kunnen operaties interleaven en elkaars stand overschrijven.
  private keten: Promise<unknown> = Promise.resolve();
  private serieel<T>(f: () => Promise<T>): Promise<T> {
    const r = this.keten.then(f, f);
    this.keten = r.catch(() => {}); // de fout zelf gaat via `r` naar de aanroeper; de keten mag er niet op blijven hangen
    return r;
  }
  // Pages gebruikt voor de dagcache een aparte instantie per cachesleutel.
  schrijfDagcache(schrijf: () => Promise<void>): Promise<void> {
    return this.serieel(schrijf);
  }
  async fetch(req: Request): Promise<Response> {
    if (req.method !== "POST") return new Response("nee", { status: 405 });
    const b: any = await req.json().catch(() => { console.error("budget: ongeldige request-body"); return {}; });
    const pad = new URL(req.url).pathname.slice(1);
    // YouTube staat buiten de mutex: tientallen trage API-calls mogen het budget niet ophouden.
    return pad === "youtube" ? this.youtube(b) : this.serieel(() => this.doe(pad, b));
  }
  private ytOpslag = {
    get: <T>(k: string) => this.ctx.storage.get<T>(k),
    put: (k: string, v: unknown) => this.ctx.storage.put(k, v),
    delete: (k: string) => this.ctx.storage.delete(k),
  };
  private ytRonde: Promise<ArtikelYoutube[]> | null = null;
  private async planYoutube(): Promise<void> {
    const tijd = await youtubeWektijd(this.ytOpslag);
    if (tijd !== null) await this.ctx.storage.setAlarm(tijd);
  }
  /** Wacht op de ronde, zodat dezelfde uurrun nieuwe video's publiceert; de budgetmutex blijft vrij. */
  private async youtube(b: any): Promise<Response> {
    if (!Array.isArray(b.kanalen) || b.kanalen.length > 40 || b.kanalen.some((id: unknown) => typeof id !== "string")) return new Response("ongeldig", { status: 400 });
    const sleutel = this.env.YOUTUBE_API_KEY;
    if (!sleutel) return Response.json(await haalYoutube(this.ytOpslag, sleutel, b.kanalen));
    // Geen await tussen controle en toewijzing: gelijktijdige aanroepen delen dezelfde ronde.
    this.ytRonde ??= this.ytHaal(sleutel, b.kanalen).finally(() => { this.ytRonde = null; });
    return Response.json(await this.ytRonde);
  }
  private async ytHaal(sleutel: string, kanalen: string[]): Promise<ArtikelYoutube[]> {
    try {
      // Eerst een opruimalarm zetten, ook als het proces tijdens netwerk-I/O stopt.
      if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now() + YOUTUBE_MAX_LEEFTIJD);
      const videos = await haalYoutube(this.ytOpslag, sleutel, kanalen);
      await this.planYoutube();
      return videos;
    } catch {
      console.error("budget: YouTube-ronde mislukt");
      return verseYoutube((await this.ytOpslag.get<{ videos: ArtikelYoutube[] }>(YOUTUBE_DATA))?.videos);
    }
  }
  async alarm(): Promise<void> {
    await this.ytRonde;
    await ruimYoutube(this.ytOpslag, Date.now());
    await ruimKvYoutube(this.env.NIEUWS as any, Date.now());
    await this.planYoutube();
  }
  private async doe(a: string, b: any): Promise<Response> {
    if (a === "claim" && typeof b.id === "string") return Response.json({ tok: await this.l.claim(b.id) });
    if (a === "vrij" && typeof b.id === "string" && typeof b.tok === "string") { await this.l.geefVrij(b.id, b.tok); return Response.json({ ok: true }); }
    if (a === "stand" && typeof b.datum === "string") return Response.json({ video: await this.l.stand(b.datum) });
    if (a === "reserveer" && typeof b.datum === "string") return Response.json(await this.l.reserveer(b as Reservering));
    if (a === "verreken" && typeof b.datum === "string" && typeof b.delta === "number") return Response.json({ video: await this.l.verreken(b.datum, b.delta) });
    if (a === "groq-bij") {
      if (typeof b.datum !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.datum) || !b.verschil || typeof b.verschil !== "object" || Array.isArray(b.verschil)) return new Response("ongeldig", { status: 400 });
      const verschil: any = {};
      for (const [naam, waarde] of Object.entries(b.verschil)) {
        if (!waarde || typeof waarde !== "object" || Array.isArray(waarde)) return new Response("ongeldig", { status: 400 });
        const v = waarde as Record<string, unknown>;
        if (["calls", "tokens", "maandTokens"].some((k) => k in v && !Number.isFinite(v[k])) || ("venster" in v && !Array.isArray(v.venster))) return new Response("ongeldig", { status: 400 });
        verschil[naam] = { calls: 0, tokens: 0, venster: [], ...v };
      }
      await this.l.groqBij(b.datum, verschil); return Response.json({ ok: true });
    }
    return new Response("onbekend", { status: 404 });
  }
}
