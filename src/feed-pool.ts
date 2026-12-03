import { POOL_GROOTTE, PoolEigenaars } from "./videopool";

// ------------------------------------------------------------- vaste videopool (#50)
// iOS laat maar een paar decoders tegelijk toe en onthoudt per element of het mag spelen. Daarom precies
// POOL_GROOTTE <video>-elementen, één keer gemaakt en geparkeerd in .f-park als ze niet in een slide staan.
export type Pool = { els: HTMLVideoElement[]; park: HTMLDivElement; eigenaars: PoolEigenaars };
export function maakPool(): Pool {
  const park = document.createElement("div");
  park.className = "f-park";
  park.hidden = true;
  const els = Array.from({ length: POOL_GROOTTE }, (_, slot) => {
    const el = document.createElement("video");
    el.muted = true;
    el.playsInline = true;
    el.setAttribute("webkit-playsinline", "");
    el.loop = true;
    el.dataset.slot = String(slot);
    park.appendChild(el);
    return el;
  });
  return { els, park, eigenaars: new PoolEigenaars() };
}

export type VideoMetFrames = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta?: { mediaTime?: number; presentedFrames?: number }) => void) => number;
  cancelVideoFrameCallback?: (h: number) => void;
  webkitDecodedFrameCount?: number;
};
export type FrameStand = { gepresenteerd: number; gedecodeerd: number; op: number; mediaTijd: number; rvfc: boolean; decode: boolean };

// Tellers voor diagnose van stilstaande tijd en beeld.
export const diag = ((window as unknown as { __nikVideo?: { herladen: number; vast: number; stil: number } }).__nikVideo ??= { herladen: 0, vast: 0, stil: 0 });
diag.stil ??= 0;

export type HlsBesturing = { config: { maxBufferLength: number; maxMaxBufferLength: number; maxBufferSize: number }; startLoad: (p?: number) => void; recoverMediaError: () => void };
