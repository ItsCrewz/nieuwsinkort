import { Icon, type IconName } from "./icons";
import { cap } from "./nieuws-hulp";
import type { Weer } from "./types";
import { veiligeUrl } from "./url";

// ---------------------------------------------------------------- weer
export type Kind = "sun" | "rain" | "partly" | "cloud";

export function weatherKind(s?: string): Kind {
  const t = (s || "").toLowerCase();
  if (/half|wisselend|opklaring|zon en wolk|licht bewolkt|af en toe zon/.test(t)) return "partly";
  if (/regen|bui|motregen|onweer|hagel|sneeuw|natte/.test(t)) return "rain";
  if (/zon|helder|onbewolkt/.test(t)) return "sun";
  return "cloud";
}

export const KIND_CLASS: Record<Kind, string> = { sun: "ic-sun", rain: "ic-rain", partly: "ic-partly", cloud: "" };

export function WarnBanner({ text }: { text: string }) {
  const t = text.toLowerCase();
  const lvl = t.includes("rood") ? "lvl-rood" : t.includes("oranje") ? "lvl-oranje" : "";
  const m = /^(.{0,80}?[.:])\s+(.*)$/s.exec(text);
  return (
    <div className={`alert ${lvl}`} role="status">
      <Icon name="alert" className="sm" />
      <div>{m ? <><strong>{m[1]}</strong> {m[2]}</> : <strong>{text}</strong>}</div>
    </div>
  );
}

const gr = (n?: number) => (typeof n === "number" ? `${n}°` : "–");
const Pt = () => <span className="wx-pt" aria-hidden="true"> · </span>;

// Compacte weerstrook voor in de footer (#2812): één regel op desktop, afbrekend op mobiel; zonder bruikbare data niets (de footer blijft gewoon staan).
export function WeerStrook({ W }: { W?: Weer }) {
  const nu = W?.nu ?? {};
  const vd = W?.vandaag ?? {};
  const dagen = (Array.isArray(W?.dagen) ? W.dagen : []).filter((d) => d && (typeof d.min === "number" || typeof d.max === "number")).slice(0, 3);
  const heeftNu = typeof nu.temp === "number";
  const bereik = typeof vd.min === "number" || typeof vd.max === "number" ? `${gr(vd.min)}/${gr(vd.max)}` : "";
  const extra = [bereik, typeof vd.neerslagkans === "number" ? `${vd.neerslagkans}%` : "", vd.wind || ""].filter(Boolean);
  const bronnen = (Array.isArray(W?.bronnen) ? W.bronnen : []).filter((b) => b && b.site);
  if (!heeftNu && !extra.length && !dagen.length && !W?.waarschuwing) return null;
  const kind = weatherKind(nu.omschrijving);
  return (
    <section className="wx" aria-label="Weer in heel Nederland">
      {W?.waarschuwing ? <WarnBanner text={W.waarschuwing} /> : null}
      <p className="wx-line">
        {heeftNu ? <span className="wx-nu"><Icon name={kind as IconName} className={`wx-icon ${KIND_CLASS[kind]}`} /><b className="tnum">{nu.temp}°</b>{nu.omschrijving ? ` ${nu.omschrijving}` : ""}</span> : null}
        {extra.length ? <span className="tnum">{extra.map((e, i) => <span key={e}>{i ? <Pt /> : null}{e}</span>)}</span> : null}
        {dagen.length ? <span className="tnum" aria-label="Komende dagen">{dagen.map((d, i) => <span key={d.dag + i}>{i ? <Pt /> : null}{cap(d.dag.slice(0, 2))} {gr(d.max)}/{gr(d.min)}</span>)}</span> : null}
        {bronnen.length ? <span className="wx-src">{bronnen.map((b, i) => <span key={b.site}>{i ? <Pt /> : null}<a href={veiligeUrl(b.href)} target="_blank" rel="noreferrer">{b.site}</a></span>)}</span> : null}
      </p>
    </section>
  );
}
