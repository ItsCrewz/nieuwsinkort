// Geluid ophalen voor Whisper/Groq: HLS, mp4 en Groq-transcriptie (uit functions/samenvatting.ts verplaatst, gedrag ongewijzigd).
export const MAX_SEC = 180; // hooguit de eerste 3 minuten geluid
const MAX_HLS = 12e6; // gezamenlijke grens voor daadwerkelijk gelezen segmentbytes
export const MAX_MP4 = 12e6; // mp4 zonder knippen: alleen korte filmpjes
type GroqEnv = { GROQ_API_KEY?: string; NIEUWS: { get(key: string, type?: "json" | "text"): Promise<any>; put(key: string, v: string, o?: { expirationTtl?: number }): Promise<void> } };

export async function hlsAudio(url: string, why: string[], maxSec = MAX_SEC): Promise<{ bytes: Uint8Array; sec: number } | null> {
  const get = async (u: string) => { const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (nieuwsinkort.nl)" }, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r; };
  let response = await get(url);
  let list = await response.text();
  let base = response.url || url;
  if (/#EXT-X-STREAM-INF/.test(list)) {
    // Kies een los audiospoor of de variant met de laagste bitrate
    const audio = /#EXT-X-MEDIA:TYPE=AUDIO[^\n]*URI="([^"]+)"/.exec(list)?.[1];
    let pickU = audio;
    if (!pickU) {
      const vs = [...list.matchAll(/#EXT-X-STREAM-INF:[^\n]*BANDWIDTH=(\d+)[^\n]*\n([^\n#]+)/g)].map((m) => ({ bw: +m[1], u: m[2].trim() })).sort((a, b) => a.bw - b.bw);
      pickU = vs[0]?.u;
    }
    if (!pickU) { why.push("HLS: geen spoor"); return null; }
    base = new URL(pickU, base).toString();
    response = await get(base);
    base = response.url || base;
    list = await response.text();
  }
  if (/#EXT-X-MAP|\.m4s/.test(list)) { why.push("HLS: fMP4-stukjes (niet ondersteund)"); return null; }
  const segs: { u: string; d: number }[] = [];
  let d = 0;
  for (const m of list.matchAll(/#EXTINF:([\d.]+)[^\n]*\n([^\n#]+)/g)) segs.push({ d: +m[1], u: new URL(m[2].trim(), base).toString() });
  const take: string[] = [];
  for (const s of segs) { if (d >= maxSec || take.length >= 40) break; take.push(s.u); d += s.d; }
  if (!take.length) { why.push("HLS: geen stukjes"); return null; }
  const parts: Uint8Array[] = [];
  let n = 0;
  for (const u of take) {
    const r = await get(u);
    const lengte = r.headers.get("content-length");
    if (lengte && /^\d+$/.test(lengte) && Number(lengte) > MAX_HLS - n) {
      await r.body?.cancel();
      throw new Error("HLS: geluid te groot");
    }
    if (!r.body) throw new Error("HLS: leeg antwoord");
    const lezer = r.body.getReader();
    try {
      while (true) {
        const { done, value } = await lezer.read();
        if (done) break;
        n += value.byteLength;
        if (n > MAX_HLS) throw new Error("HLS: geluid te groot");
        parts.push(value);
      }
    } catch (e) {
      await lezer.cancel().catch(() => {});
      throw e;
    } finally { lezer.releaseLock(); }
  }
  const bytes = new Uint8Array(n);
  let o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
  return { bytes, sec: d };
}
export async function mp4Audio(url: string, why: string[], maxBytes = MAX_MP4): Promise<{ bytes: Uint8Array; sec: number } | null> {
  const H = { "User-Agent": "Mozilla/5.0 (nieuwsinkort.nl)" };
  // eerst alleen het begin: staat de index (moov) vooraan, dan is een afgeknipt stuk nog af te spelen
  const r = await fetch(url, { headers: { ...H, Range: `bytes=0-${maxBytes - 1}` }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) { why.push(`mp4: HTTP ${r.status}${r.status === 403 ? " (link verlopen)" : ""}`); return null; }
  const delen: Uint8Array[] = [];
  let lengte = 0;
  const lezer = r.body?.getReader();
  if (lezer) {
    try {
      while (true) {
        const { done, value } = await lezer.read();
        if (done) break;
        lengte += value.length;
        if (lengte > maxBytes) {
          await lezer.cancel().catch(() => {});
          why.push("mp4: te groot (downloadlimiet overschreden)");
          return { bytes: new Uint8Array(0), sec: -1 };
        }
        delen.push(value);
      }
    } finally { lezer.releaseLock(); }
  }
  const bytes = new Uint8Array(lengte);
  let offset = 0; for (const deel of delen) { bytes.set(deel, offset); offset += deel.length; }
  const total = +((r.headers.get("content-range") || "").split("/")[1] || 0) || bytes.length;
  if (total <= bytes.length) return { bytes, sec: 0 };
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  const moov = head.indexOf("moov"), mdat = head.indexOf("mdat");
  if (moov >= 0 && (mdat < 0 || moov < mdat)) { why.push(`mp4: eerste ${Math.round(maxBytes / 1e6)} van ${Math.round(total / 1e6)} MB`); return { bytes, sec: 0 }; }
  why.push(`mp4: te groot (${Math.round(total / 1e6)} MB, index achteraan)`);
  return { bytes: new Uint8Array(0), sec: -1 };
}

// KV is een conservatieve rem, maar biedt geen atomaire tellers tussen locaties.
export async function groqAudio(env: GroqEnv, bytes: Uint8Array, schatting: number): Promise<{ tekst: string; sec: number } | null> {
  if (!env.GROQ_API_KEY || bytes.length > 25_000_000) return null;
  const nu = Date.now(), key = `groq-audio:${new Date(nu).toISOString().slice(0, 10)}`;
  try {
    const oud: { tijd: number; sec: number }[] = await env.NIEUWS.get(key, "json") || [];
    const gisteren = `groq-audio:${new Date(nu - 3600000).toISOString().slice(0, 10)}`;
    const vorig: { tijd: number; sec: number }[] = gisteren === key ? [] : await env.NIEUWS.get(gisteren, "json") || [];
    const uur = [...vorig, ...oud].filter((x) => x.tijd > nu - 3600000);
    if (oud.length >= 2000 || uur.filter((x) => x.tijd > nu - 60000).length >= 20 || uur.reduce((n, x) => n + x.sec, 0) + schatting > 7200 || oud.reduce((n, x) => n + x.sec, 0) + schatting > 28800) return null;
    const item = { tijd: nu, sec: schatting };
    oud.push(item);
    await env.NIEUWS.put(key, JSON.stringify(oud), { expirationTtl: 3 * 86400 });
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }), "audio.mp4");
    form.append("model", "whisper-large-v3-turbo"); form.append("response_format", "verbose_json");
    const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` }, body: form, signal: AbortSignal.timeout(30000) });
    if (!r.ok) return null;
    const data: any = await r.json();
    if (typeof data.text !== "string") return null;
    const duur = Number(data.duration);
    if (Number.isFinite(duur) && duur > 0) { item.sec = Math.max(schatting, duur); await env.NIEUWS.put(key, JSON.stringify(oud), { expirationTtl: 3 * 86400 }); }
    return { tekst: data.text.replace(/\s+/g, " ").trim(), sec: Number.isFinite(duur) && duur > 0 ? duur : schatting };
  } catch { console.error("samenvatting: Groq-audio niet beschikbaar"); return null; }
}
