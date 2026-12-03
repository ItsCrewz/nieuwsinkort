// YouTube-ondertiteling ophalen (uit functions/samenvatting.ts verplaatst, gedrag ongewijzigd).
export function capText(j: any): string {
  const out: string[] = [];
  for (const e of j?.events || []) {
    const t = (e.segs || []).map((s: any) => s.utf8 || "").join("").replace(/\s+/g, " ").trim();
    if (t && t !== out[out.length - 1]) out.push(t);
  }
  return out.join(" ").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
}
export function vttText(v: string): string {
  const out: string[] = [];
  for (const l of v.split("\n")) {
    if (!l.trim() || l.includes("-->") || /^(WEBVTT|Kind:|Language:|\d+$)/.test(l)) continue;
    const t = l.replace(/<[^>]+>/g, "").trim();
    if (t && t !== out[out.length - 1]) out.push(t);
  }
  return out.join(" ");
}
export async function ytCaptions(id: string, why: string[]): Promise<string> {
  const pick = (tr: any[]) => [...tr].sort((a, b) => (a.languageCode !== "nl" ? 1 : 0) - (b.languageCode !== "nl" ? 1 : 0) || (a.kind === "asr" ? 1 : 0) - (b.kind === "asr" ? 1 : 0))[0];
  for (const c of [
    { ua: "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip", client: { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 30 } },
    { ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)", client: { clientName: "IOS", clientVersion: "20.10.4", deviceModel: "iPhone16,2" } },
    { ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36", client: { clientName: "WEB_EMBEDDED_PLAYER", clientVersion: "1.20250310.01.00" }, embed: true },
    { ua: "Mozilla/5.0 (PlayStation; PlayStation 4/12.00) AppleWebKit/605.1.15 (KHTML, like Gecko)", client: { clientName: "TVHTML5_SIMPLY_EMBEDDED_PLAYER", clientVersion: "2.0" }, embed: true },
    { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1", client: { clientName: "MWEB", clientVersion: "2.20250311.03.00" } },
  ] as any[]) {
    try {
      const r = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": c.ua }, body: JSON.stringify({ context: { client: { ...c.client, hl: "nl", gl: "NL" }, ...(c.embed ? { thirdParty: { embedUrl: "https://nieuwsinkort.nl/" } } : {}) }, videoId: id }), signal: AbortSignal.timeout(8000) });
      const j: any = await r.json();
      const tr = j?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      if (!tr.length) { why.push(`YouTube ${c.client.clientName}: geen ondertiteling (${j?.playabilityStatus?.status || r.status})`); continue; }
      const t = pick(tr);
      const x = await fetch(String(t.baseUrl).replace(/&fmt=[^&]*/, "") + "&fmt=json3", { headers: { "User-Agent": c.ua }, signal: AbortSignal.timeout(8000) });
      if (!x.ok) { why.push(`YouTube-ondertiteling ${c.client.clientName}: HTTP ${x.status}`); continue; }
      const txt = capText(await x.json());
      if (txt.length > 40) return txt;
      why.push(`YouTube-ondertiteling ${c.client.clientName}: leeg`);
    } catch (e: any) { console.error("samenvatting: verwerking mislukt"); why.push(`YouTube ${c.client.clientName}: ${String(e?.message || e).slice(0, 60)}`); }
  }
  // terugval: Invidious-spiegels
  for (const h of ["inv.nadeko.net", "yewtu.be", "invidious.nerdvpn.de"]) {
    try {
      const r = await fetch(`https://${h}/api/v1/captions/${id}`, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) { why.push(`Invidious ${h}: HTTP ${r.status}`); continue; }
      const caps = ((await r.json()) as any)?.captions || [];
      if (!caps.length) { why.push(`Invidious ${h}: geen ondertiteling`); continue; }
      caps.sort((a: any, b: any) => (a.languageCode !== "nl" ? 1 : 0) - (b.languageCode !== "nl" ? 1 : 0));
      const v = await fetch(`https://${h}${caps[0].url}`, { signal: AbortSignal.timeout(6000) });
      const txt = vttText(await v.text());
      if (txt.length > 40) return txt;
    } catch (e: any) { console.error("samenvatting: verwerking mislukt"); why.push(`Invidious ${h}: ${String(e?.message || e).slice(0, 50)}`); }
  }
  return "";
}
