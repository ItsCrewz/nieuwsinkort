import { CATS } from "./rubrieken-config";
import type { View } from "./types";

// `rubrieken` staat alleen op #/rubrieken (de ontdekkingspagina, #2612 fase 5); view blijft dan "alles".
export type Route = { view: View; selected: string | null; video: string | null; rubrieken?: true; bewaard?: true };

export function parseHash(hash: string): Route {
  const delen = hash.replace(/^#\/?/, "").split(/\/(.*)/s);
  let pad: string;
  let parameter: string | undefined;
  try {
    pad = decodeURIComponent(delen[0]);
    parameter = delen[1] === undefined ? undefined : decodeURIComponent(delen[1]);
  } catch { return { view: "alles", selected: null, video: null }; }
  if (pad === "bericht" && parameter !== undefined) return { view: "alles", selected: parameter, video: null };
  if (pad === "rubrieken" && !parameter) return { view: "alles", selected: null, video: null, rubrieken: true };
  if (hash === "#/bewaard") return { view: "alles", selected: null, video: null, bewaard: true };
  const c = parameter === undefined && CATS.find((c) => c.slug === pad);
  if (c) return { view: c.id, selected: null, video: null };
  if (pad === "filmpjes" && parameter !== "") {
    return { view: "filmpjes", selected: null, video: parameter ?? null };
  }
  return { view: "alles", selected: null, video: null };
}

export function viewHash(v: View) {
  if (v === "alles") return "#/";
  const c = CATS.find((c) => c.id === v);
  return `#/${c ? c.slug : v}`;
}

// Zelfde tekst als <title> in index.html (SEO, #598)
export const HOME_TITEL = "Nieuws in Kort - Het nieuws van vandaag samengevat";

export function viewTitel(view: View): string {
  if (view === "alles") return HOME_TITEL;
  const label = CATS.find((cat) => cat.id === view)?.label ?? "Filmpjes";
  return `${label} · Nieuws in Kort`;
}
