import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";
import type { Weer } from "./types";
import { veiligeUrl } from "./url";
import { ams, amsTijdstip } from "./tijd";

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

// Voorkom waarschuwingen bij statisch renderen; in de browser meten vóór de eerste paint.
const useMeetEffect = typeof window !== "undefined" && typeof document !== "undefined" && document.documentElement ? useLayoutEffect : useEffect;

export type WeerProps = { W?: Weer; gegenereerd?: string };

// De Worker publiceert minstens ongeveer elk uur; na twee uur of na middernacht is het weer niet meer actueel.
export const WEER_MAX_MS = 2 * 60 * 60 * 1000;
const getal = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function weerVerloopt(W?: Weer, gegenereerd?: string): number | null {
  if (!W || typeof W !== "object" || !getal(W.nu?.temp) || !gegenereerd) return null;
  const g = Date.parse(gegenereerd);
  if (!Number.isFinite(g)) return null;
  const m = typeof W.bijgewerkt === "string" ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(W.bijgewerkt) : null;
  if (!m) return null;
  const a = ams(g), b = amsTijdstip(g, +m[1], +m[2], g);
  if (b === null) return null;
  // Een ouder weerveld uit een samengevoegde dataset mag niet vers lijken door een nieuwere publicatie.
  if (+m[1] * 60 + +m[2] > a.h * 60 + a.min) return null;
  return Math.min(g, b) + WEER_MAX_MS;
}

export function weerActueel(W: Weer | undefined, gegenereerd: string | undefined, nu = Date.now()): boolean {
  const einde = weerVerloopt(W, gegenereerd);
  if (einde === null || !gegenereerd) return false;
  const g = Date.parse(gegenereerd);
  return nu < einde && g <= nu + 5 * 60 * 1000 && ams(g).iso === ams(nu).iso;
}

const RICHTING = new Map(Object.entries({
  N: "noord", NNO: "noordnoordoost", NO: "noordoost", ONO: "oostnoordoost",
  O: "oost", OZO: "oostzuidoost", ZO: "zuidoost", ZZO: "zuidzuidoost",
  Z: "zuid", ZZW: "zuidzuidwest", ZW: "zuidwest", WZW: "westzuidwest",
  W: "west", WNW: "westnoordwest", NW: "noordwest", NNW: "noordnoordwest",
  VR: "variabel", VAR: "variabel",
}));

export function windVoluit(wind?: string): string {
  if (typeof wind !== "string") return "";
  const m = /^([A-Za-z]+)\s+(\d{1,2})\s*Bft$/i.exec(wind.trim());
  if (!m) return "";
  const richting = RICHTING.get(m[1].toUpperCase());
  return richting && +m[2] <= 12 ? `${richting} ${+m[2]} Bft` : "";
}

const gr = (n?: number) => (getal(n) ? `${n}°` : "–");
export const hoogLaag = (d?: { min?: number; max?: number }) => `${gr(d?.max)} / ${gr(d?.min)}`;

export function regenkans(W?: Weer): number | undefined {
  const k = W?.vandaag?.neerslagkans;
  return getal(k) && k >= 0 && k <= 100 ? k : undefined;
}

const WD = ["zo", "ma", "di", "wo", "do", "vr", "za"];
const DAGNAAM = ["Zondag", "Maandag", "Dinsdag", "Woensdag", "Donderdag", "Vrijdag", "Zaterdag"];

export function weerDagen(W: Weer, t: number) {
  const a = ams(t), basis = Date.UTC(a.y, a.m - 1, a.d);
  const dagen = Array.isArray(W.dagen) ? W.dagen : [];
  return [0, 1, 2, 3].flatMap((i) => {
    const wd = new Date(basis + i * 86400e3).getUTCDay();
    const d = i === 0 ? { ...W.vandaag, omschrijving: W.nu?.omschrijving }
      : dagen.find((x) => x && typeof x.dag === "string" && x.dag.slice(0, 2).toLowerCase() === WD[wd]);
    if (!d || (!getal(d.min) && !getal(d.max))) return [];
    return [{ naam: i === 0 ? "Vandaag" : DAGNAAM[wd], min: d.min, max: d.max, omschrijving: d.omschrijving }];
  });
}

function WeerIcoon({ tekst }: { tekst?: string }) {
  const k = weatherKind(tekst);
  return <Icon name={k as IconName} className={`wx-icon ${KIND_CLASS[k]}`.trim()} />;
}

// Weerknop in de header met een niet-modaal uitklappaneel; zonder actuele data helemaal niets.
export function WeerStrook({ W, gegenereerd }: WeerProps) {
  const [open, setOpen] = useState(false);
  const [, tik] = useState(0);
  const vak = useRef<HTMLDivElement>(null);
  const knop = useRef<HTMLButtonElement>(null);
  const paneel = useRef<HTMLElement>(null);
  const id = useId();
  const nu = Date.now();
  const actueel = weerActueel(W, gegenereerd, nu);

  useEffect(() => {
    let timer: number | undefined;
    const controleer = () => {
      window.clearTimeout(timer);
      const n = Date.now();
      tik((x) => x + 1);
      if (!weerActueel(W, gegenereerd, n)) { setOpen(false); return; }
      const einde = weerVerloopt(W, gegenereerd) ?? n;
      // Ook om middernacht opnieuw controleren; korte controles vangen een slapende computer op.
      timer = window.setTimeout(controleer, Math.max(50, Math.min(einde - n, 30000)));
    };
    controleer();
    document.addEventListener("visibilitychange", controleer);
    window.addEventListener("focus", controleer);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", controleer);
      window.removeEventListener("focus", controleer);
    };
  }, [W, gegenereerd]);

  useEffect(() => {
    if (!open) return;
    const buiten = (e: Event) => {
      if (vak.current && !e.composedPath().includes(vak.current)) setOpen(false);
    };
    const toets = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      knop.current?.focus();
    };
    document.addEventListener("pointerdown", buiten);
    document.addEventListener("click", buiten);
    document.addEventListener("keydown", toets);
    return () => {
      document.removeEventListener("pointerdown", buiten);
      document.removeEventListener("click", buiten);
      document.removeEventListener("keydown", toets);
    };
  }, [open]);

  // Op mobiel alleen de plaatsnaam verbergen als de header anders te vol wordt.
  useMeetEffect(() => {
    const el = vak.current, bar = el?.closest<HTMLElement>(".bar");
    const naam = el?.querySelector<HTMLElement>(".wx-plaats");
    const brand = bar?.querySelector<HTMLElement>(".brand");
    if (!actueel || !el || !bar || !naam || !brand) return;
    const meet = () => {
      naam.hidden = false;
      if (!window.matchMedia?.("(max-width: 640px)").matches) return;
      const b = brand.getBoundingClientRect(), c = el.getBoundingClientRect();
      const cs = getComputedStyle(bar), gap = parseFloat(cs.columnGap) || 0;
      const rechts = el.parentElement!.getBoundingClientRect().right;
      const grens = bar.getBoundingClientRect().right - (parseFloat(cs.paddingRight) || 0);
      naam.hidden = c.left < b.left + Math.max(b.width, brand.scrollWidth) + gap - 0.5 || rechts > grens + 0.5;
    };
    meet();
    // De meting verandert de headerlayout; voer die daarom buiten de ResizeObserver-ronde uit.
    let frame = 0;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
      if (!frame) frame = window.requestAnimationFrame(() => {
        frame = 0;
        meet();
      });
    }) : null;
    ro?.observe(bar);
    if (el.parentElement) ro?.observe(el.parentElement);
    window.addEventListener("resize", meet);
    return () => {
      ro?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", meet);
    };
  }, [actueel, W]);

  // De toplaag voorkomt dat glaslagen van de pagina over het paneel worden geschilderd.
  useMeetEffect(() => {
    const p = paneel.current;
    if (!p || !open || !actueel || typeof p.showPopover !== "function") return;
    p.setAttribute("popover", "manual");
    if (!p.matches(":popover-open")) p.showPopover();
    const plaats = () => {
      const h = vak.current?.closest(".topbar")?.getBoundingClientRect();
      const b = knop.current?.getBoundingClientRect();
      if (!h || !b) return;
      const w = p.getBoundingClientRect().width;
      p.style.top = `${Math.max(0, h.bottom) + 6}px`;
      p.style.left = `${window.innerWidth <= 640 ? 12 : Math.max(12, Math.min(b.right - w, window.innerWidth - w - 12))}px`;
    };
    plaats();
    window.addEventListener("resize", plaats);
    return () => {
      window.removeEventListener("resize", plaats);
      if (p.matches(":popover-open")) p.hidePopover();
      p.removeAttribute("popover");
    };
  }, [open, actueel]);

  if (!actueel || !W) return null;
  const huidig = W.nu!;
  const plaats = W.plaats || "Nederland";
  const kans = regenkans(W);
  const wind = windVoluit(W.vandaag?.wind);
  const dagen = weerDagen(W, Date.parse(gegenereerd!));
  const bronnen = (Array.isArray(W.bronnen) ? W.bronnen : []).filter((b) => b && b.site && typeof b.href === "string" && veiligeUrl(b.href));

  return (
    <div className="wx" ref={vak} data-open={open ? "true" : undefined} onBlur={(e) => {
      const naar = e.relatedTarget as Node | null;
      if (naar && !e.currentTarget.contains(naar)) setOpen(false);
    }}>
      <button ref={knop} type="button" className="srcbtn wx-knop" aria-expanded={open} aria-controls={id}
        aria-label={`${gr(huidig.temp)} ${plaats}, weersverwachting`}
        onClick={() => {
          const lees = document.querySelector<HTMLDetailsElement>(".leesinstellingen[open]");
          if (lees) lees.open = false;
          setOpen((o) => !o);
        }}>
        <WeerIcoon tekst={huidig.omschrijving} />
        <span className="tnum">{gr(huidig.temp)}</span>
        <span className="wx-plaats">{plaats}</span>
      </button>
      <section ref={paneel} id={id} className="wx-paneel" aria-label={`Weer in ${plaats}`} hidden={!open}>
        <div className="wx-nu">
          <WeerIcoon tekst={huidig.omschrijving} />
          <div>
            <p className="wx-titel">Weer nu in {plaats}</p>
            <p><b className="tnum">{gr(huidig.temp)}</b>{huidig.omschrijving ? ` ${huidig.omschrijving}` : ""}</p>
          </div>
        </div>
        {W.waarschuwing ? <WarnBanner text={W.waarschuwing} /> : null}
        <dl className="wx-details">
          <div><dt>Regenkans vandaag</dt><dd className="tnum">{kans !== undefined ? `${kans}%` : "Onbekend"}</dd></div>
          <div><dt>Wind vandaag</dt><dd>{wind || "Onbekend"}</dd></div>
        </dl>
        {dagen.length ? (
          <ul className="wx-verwachting" aria-label="Verwachting, hoogste / laagste temperatuur">
            {dagen.map((d) => (
              <li key={d.naam}>
                <span>{d.naam}</span>
                <span className="wx-dagicoon" title={d.omschrijving || undefined}>
                  <WeerIcoon tekst={d.omschrijving} />
                  {d.omschrijving ? <span className="sr-only">{d.omschrijving}</span> : null}
                </span>
                <span className="tnum wx-bereik">{hoogLaag(d)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {bronnen.length ? (
          <p className="wx-src">Bron: {bronnen.map((b, i) => (
            <span key={b.site}>{i ? ", " : ""}<a href={veiligeUrl(b.href)} target="_blank" rel="noreferrer">{b.site}</a></span>
          ))}</p>
        ) : null}
      </section>
    </div>
  );
}

// Toon het weer pas als de uitgestelde CSS actief is, zodat de header niet verspringt.
export async function laadWeer() {
  const s = await import("./stijlen");
  await s.laadStijlen();
  for (let i = 0; i < 20; i++) {
    const uit = [...document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"],style[data-vite-dev-id]')].some((n) =>
      /uitgesteld/.test(n instanceof HTMLLinkElement ? n.href : n.getAttribute("data-vite-dev-id") || "") && n.media === "not all");
    if (!uit) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  return { default: WeerStrook };
}
