export const YT_ORIGIN = "https://www.youtube-nocookie.com";

type YtBericht = { event?: string; info?: unknown; videoId?: string };

export function ytBericht(e: { origin: string; source: unknown; data: unknown }, frame: { contentWindow: unknown } | null | undefined): YtBericht | null {
  if (e.origin !== YT_ORIGIN || !frame?.contentWindow || e.source !== frame.contentWindow) return null;
  try {
    const d = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
    return d && typeof d === "object" ? d : null;
  } catch { return null; }
}

export function ytOpdracht(frame: Window | null | undefined, func: string, args: unknown[] = []) {
  frame?.postMessage(JSON.stringify({ event: "command", func, args }), YT_ORIGIN);
}

export function ytLuister(frame: Window | null | undefined, id: string) {
  frame?.postMessage(JSON.stringify({ event: "listening", id, channel: "widget" }), YT_ORIGIN);
}

type YtStart = { actief: boolean; gepauzeerd: boolean; klaar: boolean; status: number | null; pogingen: number; sinds: number; nu: number; gespeeld?: boolean; fout?: boolean };

export function ytEmbedUrl(id: string, actief: boolean, origin: string): string {
  const params = new URLSearchParams({ autoplay: actief ? "1" : "0", cc_load_policy: "0", mute: "1", playsinline: "1", enablejsapi: "1", controls: "1", rel: "0", modestbranding: "1", iv_load_policy: "3", loop: "1", playlist: id, origin });
  return `${YT_ORIGIN}/embed/${id}?${params}`;
}

// Alleen een onReady van een eigen YouTube-frame krijgt de opdracht.
export function ytOndertitelsBijBericht(e: MessageEvent, frames: Iterable<HTMLIFrameElement>): void {
  for (const frame of frames) {
    if (ytIsGereed(e, frame)) ytOpdracht(frame.contentWindow, "unloadModule", ["captions"]);
  }
}

// Kort bufferen is normaal; pas na zo lang ononderbroken bufferen zonder voortgang bieden we herstel aan.
export const YT_BUFFER_VAST_MS = 12000;
export function ytBufferVast(s: { actief: boolean; gepauzeerd: boolean; fout?: boolean; status: number | null; bufferSinds: number | null; nu: number }): boolean {
  return s.actief && !s.gepauzeerd && !s.fout && s.status === 3 && s.bufferSinds !== null && s.nu - s.bufferSinds >= YT_BUFFER_VAST_MS;
}

export function ytToonHint(s: YtStart): boolean {
  return s.actief && !s.gepauzeerd && !s.fout && !s.gespeeld && s.status !== 1 && s.status !== 3 && s.nu - s.sinds >= 1500;
}

// Is dit een onReady van precies dit frame? Andere frames en andere origins tellen niet.
export function ytIsGereed(e: { origin: string; source: unknown; data: unknown }, frame: { contentWindow: unknown } | null | undefined): boolean {
  return ytBericht(e, frame)?.event === "onReady";
}

// Onthoudt per frame-venster dat het gereed meldde, los van welk frame op dat moment actief is:
// een vooraf geladen buur meldt vaak vóór de wissel, en na terugkeer komt er geen nieuwe onReady.
export function ytGereedLijst() {
  const gereed = new WeakSet<object>();
  return {
    meld(e: { origin: string; source: unknown; data: unknown }, frames: Iterable<{ contentWindow: unknown }>): boolean {
      for (const f of frames) if (ytIsGereed(e, f)) { gereed.add(f.contentWindow as object); return true; }
      return false;
    },
    is: (win: unknown) => !!win && gereed.has(win as object),
  };
}

// De activatieklok loopt door bij pauze en statuswissels, ook zonder onReady.
export function ytStartBesluit(s: YtStart): "wacht" | "probeer" | "vangnet" {
  if (!s.actief || s.fout || s.status === 1 || s.status === 3 || s.gespeeld) return "wacht";
  if (ytToonHint(s)) return "vangnet";
  if (s.klaar && !s.gepauzeerd && s.pogingen < 3 && s.nu - s.sinds >= s.pogingen * 500) return "probeer";
  return "wacht";
}

export function ytEchteFout(code: unknown): boolean { return typeof code === "number" && [100, 101, 150, 152].includes(code); }
export function ytSpelerFout(code: unknown): boolean { return ytEchteFout(code) || code === 2 || code === 5 || code === 153; }
export function geluidMag(wens: boolean, tik: boolean, geblokkeerd: boolean): boolean { return wens && tik && !geblokkeerd; }
// Geluid per bron: een YouTube-blokkade geldt alleen voor YouTube, een native blokkade alleen voor poolvideo's.
export function geluidVoorSlide(kind: string, wens: boolean, tik: boolean, nativeBlocked: boolean, ytBlocked: boolean): boolean {
  return geluidMag(wens, tik, kind === "youtube" ? ytBlocked : nativeBlocked);
}
// Alleen een echte weigering telt; de 1,5 s-timeout en onError tonen hooguit de hint (ytToonHint).
export function autoplayGeblokkeerd(soort: string, _code?: unknown): boolean {
  return soort === "onAutoplayBlocked" || soort === "NotAllowedError";
}

export function ytStatusNaam(status: number | null): string {
  switch (status) {
    case -1: return "unstarted";
    case 0: return "ended";
    case 1: return "playing";
    case 2: return "paused";
    case 3: return "buffering";
    case 5: return "cued";
    default: return "onbekend";
  }
}

// Bij teruggaan blijft de eerste geblokkeerde video als vangnet staan.
export function ytVerwijderBesluit(code: unknown, i: number, actief: number, aantal: number, richting: -1 | 1): { verwijder: boolean; actief: number } {
  if (!ytEchteFout(code) || i < 0 || i >= aantal || aantal <= 1 || (i === actief && richting === -1 && i === 0)) return { verwijder: false, actief };
  if (i < actief) return { verwijder: true, actief: actief - 1 };
  if (i > actief) return { verwijder: true, actief };
  return { verwijder: true, actief: richting === -1 ? i - 1 : Math.min(i, aantal - 2) };
}
