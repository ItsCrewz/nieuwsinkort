import { dagkaarten } from "./dagkaarten";
import { laadOfficieleStand, officieleKaarten, planOfficieleTaak, toonOfficieleKaarten, type OfficieleStand, type OfficieleTaak } from "./officieel-run";
// nieuwsinkort-uur: elke 5 minuten (06:00–23:00 Amsterdam; zwaardere bronnen elke 15 of 30 minuten, zie tier.ts) feeds ophalen, samenvatten met Workers AI en in KV zetten.
// De Pages Function /data.json voegt dit samen met de data.json van de routine.
// Free plan: de cron zelf doet bijna niets (10 ms CPU); het werk gebeurt in Durable Objects (30 s CPU per verzoek)
// en het ophalen wordt verdeeld over meerdere Fetcher-DO's (elk max 50 externe verzoeken).
// Opbouw (#303): basis.ts (Env), ophalen.ts (Fetcher/runJob), state.ts, run-*.ts (de fases van een run), run-ctx.ts (gedeelde staat).
import { berekenBody, etag, voorafTekst } from "../../functions/data.json";
import { ams } from "../../src/tijd";
import { zonderOphaaltijd } from "../../src/youtube-api";
import { Env, UA } from "./basis";
import { haal } from "./haal";
import { type Bronfout } from "./bronfouten";
import { Budget, neuronFactor, nieuwsNeuronen, utcDag } from "./budget";
import { telOp, type LlmState, verschilStand } from "./llm";
import { DAG_MS, bewaarKvStand, herstelBasis, kvStateWint, leesState, leesStateRest, legeRun, maakTel, moetSchrijven, onvolledigMelding, schrijfState, telKvDag, type KvStand, type Tel, voegTellerToe } from "./opslag";
import { bewaakteRun } from "./run-status";
import { geefSlot, meetInterval, neemSlot, uurSleutel } from "./runslot";
import { zonderGisteren } from "./videomoment";
import { MAX_ALARMS_PER_UUR, vooraf } from "./vooraf";
import { magPubliceren } from "../../src/publicatie";
import { DurableObject } from "cloudflare:workers";
import { voorbereiden, jobs, bronstats } from "./run-voorbereiden";
import { kandidaten, routine, samenvattingen, voorafArtikels, budget, items } from "./run-samenvatten";
import { filmpjes, fotos } from "./run-media";
import { leesVerder, weer } from "./run-uitleg";
import { wegschrijven, kvOpslaan } from "./run-opslaan";
import type { RunCtx } from "./run-ctx";
import type { State } from "./state";
import { nachtSamenvatten } from "./run-nacht";
import { cronSoort } from "./samenvat-wachtrij";

export type { Env } from "./basis";
export { haalArtikelBatches } from "./ophalen";
export { hostHeaders } from "./ophalen";
export { runJob } from "./ophalen";
export { Fetcher } from "./ophalen";

export { Budget };

export function kiesVoorAI<T>(byCat: Record<string, T[]>, tier: number, capN: number): T[] {
  const ronde = tier >= 3 ? ["nl", "nl", "haarlem"] : ["nl", "nl", "tech", "haarlem", "showbizz", "sport"];
  const pick: T[] = [];
  if (tier < 3) {
    for (const c of ["f1", "voetbal", "auto"]) {
      if (pick.length >= capN) break;
      const x = byCat[c]?.shift();
      if (x !== undefined) pick.push(x);
    }
  }
  while (pick.length < capN && ronde.some((c) => byCat[c]?.length)) {
    for (const c of ronde) {
      if (pick.length >= capN) break;
      const x = byCat[c]?.shift();
      if (x !== undefined) pick.push(x);
    }
  }
  return pick;
}

export class Runner extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const u = new URL(req.url);
    // Alleen /run start een run; /info leest (vooraf-log en tellers uit DO-opslag), al het andere is 404 zonder run.
    if (u.pathname === "/info") return Response.json({ vooraf: (await this.ctx.storage.get<any>("vooraf"))?.laatst ?? null, tellers: (await this.ctx.storage.get<unknown[]>("tellers")) || [] });
    if (u.pathname !== "/run") return new Response("onbekend", { status: 404 });
    const force = u.searchParams.get("force") === "1", geplandP = u.searchParams.get("gepland"), geplandTijd = geplandP && /^\d{10,15}$/.test(geplandP) ? +geplandP : undefined;
    const nacht = geplandTijd !== undefined && cronSoort(geplandTijd) === "nacht";
    // Reserveer vóór de run; gelijktijdige force-verzoeken mogen niet door de limiet glippen.
    const nu = Date.now();
    const tel = maakTel(this.env.NIEUWS, this.ctx.storage);
    const opslag = tel.opslag as DurableObjectStorage;
    const slot = await this.ctx.blockConcurrencyWhile(async () => {
      const laatst = await opslag.get<number>("laatsteRun");
      if (force && laatst !== undefined && nu - laatst < 10 * 60e3) return "te-snel" as const;
      if (!await neemSlot(opslag, nu)) return "bezig" as const;
      await opslag.put("laatsteRun", nu);
      if (nacht) return 15;
      // interval uit de werkelijke afstand tussen geplande runs; een handmatige (force)run hergebruikt het laatste interval en verschuift de meting niet
      let interval = (await opslag.get<number>("runInterval")) ?? 60;
      if (!force) {
        interval = meetInterval(await opslag.get<number>("vorigeRunStart"), nu);
        await opslag.put("vorigeRunStart", nu);
        await opslag.put("runInterval", interval);
      }
      return interval;
    });
    // geweigerd verzoek is geen mislukte run: telt niet mee in de faalreeks
    if (slot === "te-snel") return Response.json({ ok: false, err: "Laatste run minder dan 10 minuten geleden" }, { status: 429 });
    if (slot === "bezig") return Response.json({ ok: false, overgeslagen: "vorige run nog bezig" }, { status: 409 });
    let res: Response;
    // KV-kopie van run-status: bij een andere faalreeks/laatste fout, anders hooguit elke 50 minuten (de DO-opslag blijft elke run bijwerken)
    const kvBeleid = {
      mag: async (s: { faalReeks: number; laatsteFout: string | null }, oud: { faalReeks: number; laatsteFout: string | null }) => s.faalReeks !== oud.faalReeks || s.laatsteFout !== oud.laatsteFout || moetSchrijven(((await opslag.get<KvStand>("kvstand")) || {})["run-status"], undefined, Date.now()),
      gedaan: () => bewaarKvStand(opslag, { "run-status": { at: Date.now() } }),
    };
    let bronfouten: Bronfout[] = [];
    try { res = await bewaakteRun(() => this.run(force, slot, tel, geplandTijd, (f) => { bronfouten = f; }), opslag, tel.kv, kvBeleid, () => bronfouten); }
    finally { await geefSlot(opslag, nu).catch(() => console.error("run-slot vrijgeven mislukt")); }
    await telKvDag(this.ctx.storage, utcDag(Date.now()), tel.kvN()).catch(() => console.error("kv-dagteller opslaan mislukt"));
    // lege succesrun zichtbaar maken (#478): alleen in het bestaande tellerregel-object, geen extra opslag-write
    const uitkomst: any = await res.clone().json().catch(() => null) /* geen JSON (bv. 429-tekst): geen lege-run-controle */, leeg = legeRun(uitkomst);
    if (leeg) console.warn("LEGE RUN: success zonder effect");
    await voegTellerToe(this.ctx.storage, { at: new Date().toISOString(), soort: "run", kv: tel.kvN(), doWrites: tel.doN(), ...(leeg ? { leeg: true as const } : {}) }).catch(() => console.error("tellers opslaan mislukt"));
    return leeg ? Response.json({ ...uitkomst, leeg: true }, { status: res.status }) : res;
  }

  async alarm() {
    const opslag = this.ctx.storage;
    const taak = await opslag.get<OfficieleTaak>("officieel-taak").catch(() => undefined);
    if (taak) {
      // Plan eerst het bestaande video-alarm opnieuw. Beide alarms hebben hun eigen subrequestlimiet.
      await opslag.setAlarm(Date.now() + 1000);
      await opslag.delete("officieel-taak");
      if (taak.dag === ams().iso && taak.utc === utcDag() && Date.now() - taak.now < 4 * 60e3) {
        try {
          const stand = await opslag.get<OfficieleStand>("officieel");
          await officieleKaarten(this.env, opslag as DurableObjectStorage, taak, stand);
        } catch { console.error("officiële stukken: verwerking mislukt"); }
      }
      return;
    }
    await this.videoAlarm();
  }

  private async videoAlarm() {
    const tel = maakTel(this.env.NIEUWS, this.ctx.storage), env = { ...this.env, NIEUWS: tel.kv } as Env, opslag = tel.opslag as DurableObjectStorage;
    const A = ams(), U = utcDag(), BUDGET = +(env.BUDGET || 9000) / neuronFactor(env.NEURON_FACTOR);
    const uurNu = uurSleutel(Date.now());
    const k: any = (await opslag.get("vooraf")) || { uur: uurNu, n: 0 };
    if (k.uur !== uurNu || k.n >= MAX_ALARMS_PER_UUR) return;
    // eerlijk deel per run van wat er tot 85% nog over is na de nieuwsreserve, x1.5 (begin van de dag inhalen)
    const st: any = (await leesStateRest(opslag).catch(() => { console.error("alarm: DO-state lezen mislukt"); return null; })) ?? await env.NIEUWS.get("state", "json").catch(() => { console.error("alarm: KV state lezen mislukt"); return null; }); // DO-state; KV alleen vóór de eerste run na de overstap
    const vidN = +((await env.NIEUWS.get(`vid-neurons:${U}`).catch(() => { console.error("alarm: KV video-neuronen lezen mislukt"); return null; })) || 0) || 0;
    const officieel = await opslag.get<OfficieleStand>("officieel");
    const extra = officieel?.utc === U ? Math.max(0, officieel.neuronen - (st?.neuronDag === U ? st.officieleNeuronen || 0 : 0)) : 0;
    const used = nieuwsNeuronen(st, U) + vidN + extra;
    const runsLeft = Math.max(1, 23 - A.h + 1);
    const vrij = 0.85 * BUDGET - used - Math.max(0, 23 - A.h) * 260;
    const perAlarm = Math.max(0, Math.min(1200, (vrij / runsLeft) * 1.5));
    const ks: KvStand = (await opslag.get("kvstand")) || {}, wijz: KvStand = {};
    let r: any = { overgeslagen: "geen budget", vrij: Math.round(vrij) };
    if (perAlarm >= 40) {
      try { r = await vooraf(env, perAlarm, ks["sv-klaar"] && ks["sv-klaar"].h ? { h: ks["sv-klaar"].h!, at: ks["sv-klaar"].at } : null); } catch (e: any) { r = { fout: String(e?.message || e).slice(0, 200) }; }
    }
    const sv0 = r.svKlaar; delete r.svKlaar;
    if (sv0?.geschreven) wijz["sv-klaar"] = { at: Date.now(), h: sv0.h };
    if (r.klaar !== undefined) {
      try {
        const [statR, uur, sv] = await Promise.all([
          haal(`${env.SITE.replace(/\/$/, "")}/data.json?statisch=1`, { ua: UA }),
          env.NIEUWS.get("uur", "json"), env.NIEUWS.get("sv-klaar", "json"),
        ]);
        if (statR.ok && uur) {
          const stat = await statR.json() as any;
          if (Array.isArray(stat?.items)) stat.items = stat.items.filter(magPubliceren);
          const uurData = uur as any;
          if (Array.isArray(uurData?.items)) uurData.items = uurData.items.filter(magPubliceren);
          const body = await berekenBody(stat, uur, sv);
          const tag = await etag(body), h = `${ams().iso}|${await etag(zonderOphaaltijd(await berekenBody(zonderGisteren(stat), zonderGisteren(uurData), sv)))}`;
          // alleen schrijven als de etag anders is (of de vorige write 24 uur of ouder is)
          if (moetSchrijven(ks["data-vooraf"], h, Date.now(), DAG_MS)) {
            await env.NIEUWS.put("data-vooraf", voorafTekst(ams().iso, tag, body));
            wijz["data-vooraf"] = { at: Date.now(), h };
          }
        }
      } catch { console.error("KV-schrijffout data-vooraf na video-alarm"); }
    }
    k.n++; k.laatst = { ...r, perAlarm: Math.round(perAlarm), used: Math.round(used), at: new Date().toISOString() };
    await opslag.put("vooraf", k); // het vooraf-log staat alleen nog in DO-opslag (Worker /status leest het via /info)
    await bewaarKvStand(opslag, wijz).catch(() => console.error("kvstand opslaan mislukt"));
    console.log("vooraf", JSON.stringify(k.laatst));
    if (r.nogTeDoen > 0 && r.stop !== "dagbudget" && r.stop !== "run-budget" && k.n < MAX_ALARMS_PER_UUR) await this.ctx.storage.setAlarm(Date.now() + 5 * 60e3);
    await telKvDag(this.ctx.storage, utcDag(Date.now()), tel.kvN()).catch(() => console.error("kv-dagteller opslaan mislukt"));
    await voegTellerToe(this.ctx.storage, { at: new Date().toISOString(), soort: "alarm", kv: tel.kvN(), doWrites: tel.doN() }).catch(() => console.error("tellers opslaan mislukt"));
  }

  // Verbruik van externe aanbieders wordt bij een mislukte run apart in `state.llm` bijgeschreven.
  llmBewaar: (() => Promise<void>) | null = null;
  async run(force: boolean, interval = 60, tel: Tel = maakTel(this.env.NIEUWS, this.ctx.storage), geplandTijd?: number, meldBronfouten: (fouten: Bronfout[]) => void = () => {}) {
    this.llmBewaar = null;
    try { return await this.runBinnen(force, interval, tel, geplandTijd, meldBronfouten); }
    catch (e) { await this.bewaarLlm(); throw e; }
    finally { this.llmBewaar = null; }
  }
  async bewaarLlm() { await this.llmBewaar?.(); }
  /** Schrijft het verbruik van een mislukte run bij in de state in DO-opslag; de KV-kopie volgt de 50-minutenregel. */
  async bewaarLlmDo(tel: Tel, voor: LlmState, na: LlmState, klaar: { stAt: number; llm: string } | null = null): Promise<boolean> {
    const status = { volledig: true };
    try {
      const g = await leesState(tel.opslag);
      // basis als in runBinnen: wint de KV-kopie (halve DO-write), dan die als basis en alle DO-delen opnieuw schrijven
      const kv = g ? await tel.kv.get("state", "json").catch(() => { console.error("run: KV state lezen mislukt"); return null; }) : null;
      const kvWint = !!g && kvStateWint(g.st, kv, g.at);
      if (g?.onvolledig && !kvWint) console.error(onvolledigMelding(kv));
      const basis: State | null = !g ? await tel.kv.get("state", "json") : kvWint ? (g.onvolledig ? herstelBasis(g.st, kv) : kv) : g.st;
      const vorige = kvWint ? Object.fromEntries(Object.keys(g!.json).map((k) => [k, ""])) : g?.json || {};
      // het verschil van deze run staat er al in (st:llm lukte, daarna faalde st:at/KV): niet nog een keer bijtellen
      if (klaar && basis?.stAt === klaar.stAt && JSON.stringify(basis.llm || {}) === klaar.llm) return true;
      const llm = telOp(basis?.llm || {}, verschilStand(voor, na));
      if (!basis && !Object.keys(llm).length) return false;
      // Ook na een afgebroken eerste run moet de volgende run de externe limieten kennen.
      const nu = Date.now();
      const st: State = basis ?? { datum: ams(nu).iso, neuronDag: utcDag(nu), stAt: nu, neurons: 0, calls: 0, runs: 0, sums: {}, links: {} };
      st.llm = llm;
      await schrijfState(tel.opslag, st, vorige, status);
      // ingekorte DO-state: de commit-markering meteen wissen, vóór de KV-put; faalt die, dan blijft de oude KV-kopie winnen
      if (!status.volledig) await tel.opslag.delete("st:at");
      const ks: KvStand = (await tel.opslag.get("kvstand")) || {};
      // ingekorte DO-state (te groot deel): KV direct volledig bijschrijven en de commit-markering wissen, zodat de volgende run de KV-kopie kiest
      if (!status.volledig || moetSchrijven(ks.state, undefined, nu)) { await tel.kv.put("state", JSON.stringify(st)); await bewaarKvStand(tel.opslag, { state: { at: nu } }); }
      return true;
    } catch (x) {
      console.error("opslagfout state (llm)", x);
      if (!status.volledig) await tel.opslag.delete("st:at").catch(() => {}); // best-effort: een onvolledige state houdt geen geldige markering
      return false;
    }
  }
  /** Een run: de fases delen één context (RunCtx) en lopen na elkaar; gedrag ongewijzigd (#303). */
  private async runBinnen(force: boolean, interval: number, tel: Tel, geplandTijd: number | undefined, meldBronfouten: (fouten: Bronfout[]) => void) {
    const c = { runner: this, force, interval, tel, geplandTijd, meldBronfouten } as unknown as RunCtx;
    if (geplandTijd !== undefined && cronSoort(geplandTijd) === "nacht") return nachtSamenvatten(c, this.env);
    await voorbereiden(c, this.env);
    await jobs(c);
    await bronstats(c);
    await kandidaten(c);
    await routine(c);
    await samenvattingen(c);
    await voorafArtikels(c);
    laadOfficieleStand(c, await c.opslag.get<OfficieleStand>("officieel").catch(() => undefined));
    await budget(c);
    await items(c);
    await filmpjes(c);
    await fotos(c);
    await leesVerder(c);
    await weer(c);
    const ruimte = Math.min(c.BUDGET - c.used(), c.runBudget - c.usage.neurons);
    toonOfficieleKaarten(c);
    await dagkaarten(c);
    await wegschrijven(c);
    const resultaat = await kvOpslaan(c);
    await planOfficieleTaak(c, ruimte).catch(() => console.error("officiële stukken: plannen mislukt"));
    return resultaat;
  }
}

async function toegelaten(req: Request, sleutel?: string): Promise<boolean> {
  const bearer = /^Bearer ([^\s]+)$/i.exec(req.headers.get("Authorization") || "");
  if (!sleutel || !bearer) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([sleutel, bearer[1]].map(async (s) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))));
  let verschil = 0;
  for (let i = 0; i < a.length; i++) verschil |= a[i] ^ b[i];
  return verschil === 0;
}

// ---------------------------------------------------------------- worker
export default {
  async scheduled(ev: ScheduledController, env: Env, _ctx: ExecutionContext) {
    if (cronSoort(ev.scheduledTime) === "pauze") { console.log(`skipped: buiten cronvenster (uur=${ams(ev.scheduledTime).h})`); return; }
    const stub = env.RUNNER.get(env.RUNNER.idFromName("runner"));
    try {
      const r = await stub.fetch(`https://do/run?gepland=${ev.scheduledTime}`);
      const body = await r.text();
      if (r.status === 409) console.log("skipped: vorige run nog bezig", body.slice(0, 200));
      else if (!r.ok) console.error("run mislukt", r.status, body.slice(0, 500));
      else {
        let leeg = false;
        try { leeg = JSON.parse(body).leeg === true; } catch { /* geen JSON */ }
        if (leeg) console.warn("LEGE RUN: success zonder effect");
        console.log(body.slice(0, 2000));
      }
    } catch {
      console.error("run starten mislukt");
    }
  },
  async fetch(req: Request, env: Env): Promise<Response> {
    const u = new URL(req.url);
    if (u.pathname === "/run") {
      if (!await toegelaten(req, env.RUN_KEY)) return new Response("nee", { status: 403 });
      const stub = env.RUNNER.get(env.RUNNER.idFromName("runner"));
      return stub.fetch(`https://do/run?force=${u.searchParams.get("force") || ""}`);
    }
    if (u.pathname === "/uur") {
      if (!await toegelaten(req, env.RUN_KEY)) return new Response("nee", { status: 403 });
      return new Response((await env.NIEUWS.get("uur")) || "{}", { headers: { "content-type": "application/json" } });
    }
    if (u.pathname === "/status") {
      const d: any = await env.NIEUWS.get("uur", "json");
      // vooraf-log en KV-tellers staan in DO-opslag van de Runner (/info); KV `vooraf-log` alleen als terugval voor de overgang
      let vf: unknown = null, tellers: unknown[] = [];
      try { const i: any = await (await env.RUNNER.get(env.RUNNER.idFromName("runner")).fetch("https://do/info")).json(); vf = i.vooraf ?? null; tellers = Array.isArray(i.tellers) ? i.tellers.slice(-12) : []; } catch { /* Runner onbereikbaar: terugval */ }
      if (!vf) vf = await env.NIEUWS.get("vooraf-log", "json").catch(() => { console.error("info: KV vooraf-log lezen mislukt"); return null; });
      return Response.json(d ? { gegenereerd: d.gegenereerd, ...d.meta, vooraf: vf, kvTellers: tellers } : { leeg: true });
    }
    return new Response("nieuwsinkort-uur", { status: 200 });
  },
};
