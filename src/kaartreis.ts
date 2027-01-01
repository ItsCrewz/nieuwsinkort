// Kaartreis: bij openen reist de foto van de aangeklikte kaart door naar het artikel, bij terug weer naar de kaart. Zonder foto reist bij openen de kop
// (niet bij terug: dan schuift tekst over tekst). Bij terug klapt bovendien het hele artikel in tot de kaart, ook als de foto uit beeld is.
// Dit bestand wijst alleen aan wat reist (data-reis) en meet begin en eind; de beweging zelf staat in kaartreis-stijl.ts.
import { REIS_CSS } from "./kaartreis-stijl";

const VARS = ["--kr", "--ka", "--kx", "--ky", "--ks", "--fx", "--fy", "--fw", "--fh", "--fvan", "--bt", "--bb", "--bh", "--bi", "--bo", "--bs", "--kb", "--ke", "--et", "--eb", "--eh", "--br", "--bk"];
let laatste: object | null = null;
let stijl: HTMLStyleElement | null = null;
export const zetStijl = () => {
  if (stijl) return;
  stijl = document.createElement("style");
  stijl.textContent = REIS_CSS;
  document.head.append(stijl);
};

/** Raakt het element het scherm? Een foto die van ver buiten beeld komt aanvliegen leidt af. */
const inBeeld = (el: Element | null | undefined, dy = 0) => {
  const r = el?.getBoundingClientRect();
  return !!r && r.width > 0 && r.height > 0 && r.bottom + dy > 0 && r.top + dy < window.innerHeight;
};
const maat = (el: HTMLElement | null) => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, letter: parseFloat(getComputedStyle(el).fontSize) || 1 };
};

/** De kaart van dit bericht. Een bericht kan twee keer op de voorpagina staan: de aangeklikte (focus) gaat voor, anders de eerste in beeld. */
function meetKaart(id: string, dy = 0, doelkaart?: HTMLElement) {
  const kaarten = doelkaart ? [doelkaart] : [...document.querySelectorAll<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)];
  const zichtbaar = kaarten.filter((el) => inBeeld(el, dy));
  const el = zichtbaar.find((k) => k.contains(document.activeElement)) ?? zichtbaar[0];
  if (!el) return null;
  const foto = el.querySelector<HTMLElement>(".row-img, .held-beeld, .nc-img");
  const hoek = foto ? getComputedStyle(foto).borderTopLeftRadius : "";
  return {
    el, foto, kop: maat(el.querySelector<HTMLElement>(".kop, .nc-title")),
    hoek: el.classList.contains("held") ? "20px" : hoek === "0px" ? "20px 20px 0 0" : hoek, // een foto zonder eigen hoeken krijgt die van de kaart
    bron: foto?.querySelector("img")?.currentSrc ?? "",
  };
}
function meetArtikel() {
  const el = document.querySelector<HTMLElement>(".detail");
  const kop = el?.querySelector<HTMLElement>(".d-title") ?? null;
  const vak = el?.getBoundingClientRect();
  // Tijdens terugvegen (terugvegen.ts) is het artikel al een verschoven, gekrompen blad: daar begint het inklappen.
  const veeg = (v: string) => parseFloat(el?.style.getPropertyValue(v) ?? "") || 0;
  const schaal = el?.classList.contains("blad") && vak ? vak.width / el.offsetWidth : 0;
  const los = schaal && vak ? { rand: veeg("--vg") * schaal, hoog: vak.height - (veeg("--vt") + veeg("--vb")) * schaal, rond: 24 * schaal } : null;
  // Het zichtbare blad begint onder de bovenbalk (die blijft staan).
  const top = los && vak ? vak.top + veeg("--vt") * schaal : Math.max(0, document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0, vak?.top ?? 0);
  return el && vak ? { el, vak, top, los, foto: el.querySelector<HTMLElement>(".d-head .d-img"), kop: maat(kop) } : null;
}

/** Terug: het zichtbare stuk artikel wordt een blad dat inklapt tot de kaart. Begin- en eindmaat van dat blad; de tekst erop schaalt mee in procenten van de bladbreedte. */
function vouwNaar(root: HTMLElement, kaart: DOMRect, { vak, top, los }: { vak: DOMRect; top: number; los: { rand: number; hoog: number; rond: number } | null }) {
  const rand = los?.rand ?? Math.min(24, Math.max(0, vak.left));
  const breed = vak.width + 2 * rand;
  const hoog = los?.hoog ?? window.innerHeight - top;
  if (!(vak.width > 0 && hoog > 0)) return;
  // Het blad biedt ruimte voor artikel én kaart; clip-path bepaalt hoeveel ervan zichtbaar is.
  const vol = Math.max(hoog, kaart.height);
  const maten: Record<string, string> = {
    "--bs": `${kaart.width / breed}`, "--kb": `0px ${Math.max(0, kaart.width - breed)}px ${vol - hoog}px 0px`, "--ke": `0px ${Math.max(0, breed - kaart.width)}px ${vol - kaart.height}px 0px`,
    "--bt": `translate(${vak.left - rand}px,${top}px)`, "--bb": `${breed}px`, "--bh": `${vol}px`,
    "--bi": `${(rand / breed) * 100}%`, "--bo": `${((vak.top - top) / breed) * 100}%`,
    "--et": `translate(${kaart.left}px,${kaart.top}px)`, "--eb": `${kaart.width}px`, "--eh": `${kaart.height}px`,
  };
  for (const [v, w] of Object.entries(maten)) root.style.setProperty(v, w);
  if (los) { root.style.setProperty("--br", `${los.rond}px`); root.style.setProperty("--bk", "var(--card)"); }
  root.dataset.vouw = "";
  delete root.dataset.weg;
}

const halfInBeeld = (a: ReturnType<typeof meetArtikel>) => {
  const r = a?.foto?.getBoundingClientRect();
  if (!a || !r || r.width <= 0 || r.height <= 0) return false;
  const onder = a.los ? Math.min(window.innerHeight, a.top + a.los.hoog) : window.innerHeight;
  const breed = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
  const hoog = Math.max(0, Math.min(r.bottom, onder) - Math.max(r.top, a.top, 0));
  return breed * hoog >= r.width * r.height / 2;
};

/** Eerst het oude beeld meten; `na` meet de nieuwe DOM en telt de geplande scrollverschuiving erbij. */
export function kaartReis(id: string, openen: boolean) {
  zetStijl();
  const root = document.documentElement;
  const eigen = (laatste = {});
  const wis = () => {
    document.querySelectorAll("[data-reis]").forEach((el) => el.removeAttribute("data-reis"));
    delete root.dataset.reisFoto;
    VARS.forEach((v) => root.style.removeProperty(v));
    delete root.dataset.vouw;
    delete root.dataset.weg;
  };
  wis(); // een ingehaalde reis laat zo nooit een dubbele view-transition-name achter
  let kaart = openen ? meetKaart(id) : null;
  let artikel = openen ? null : meetArtikel();
  // Terug: alleen laten reizen wat je ook ziet (minstens de helft van de foto, anders komt hij van buiten beeld aanvliegen), en geen doorgeveegde carrousel (die toont een andere foto dan de kaart).
  const foto = openen ? !!kaart?.foto : halfInBeeld(artikel) && !artikel?.foto?.querySelector(".bl-track")?.scrollLeft;
  const kop = openen && !!kaart?.kop && !kaart.foto;
  const soort = foto ? "foto" : kop ? "kop" : "";
  const begin = foto ? (kaart ?? artikel)?.foto?.getBoundingClientRect() : null;
  if (soort) (kaart ?? artikel)?.el.setAttribute("data-reis", soort);
  // Een los blad schuift weg, tenzij `na` in de nieuwe DOM echt de kaart vindt (dan wist vouwNaar dit).
  if (artikel?.los) root.dataset.weg = "";
  return {
    na(dy: number, doelkaart?: HTMLElement) {
      if (laatste !== eigen) return;
      if (openen) artikel = soort ? meetArtikel() : null; else kaart = meetKaart(id, dy, doelkaart);
      if (!kaart || !artikel) return;
      const r = openen ? null : kaart.el.getBoundingClientRect();
      const eind = foto ? (openen ? artikel.foto : kaart.foto)?.getBoundingClientRect() : null;
      if (r) vouwNaar(root, new DOMRect(r.left, r.top + dy, r.width, r.height), artikel);
      if (!soort) return;
      const zet = (v: string, w: string | number) => root.style.setProperty(v, String(w));
      if (foto) {
        if (!begin?.width || !begin.height || !eind?.width || !eind.height) return;
        // Gebruik in beide richtingen de artikelfoto. Schaal hem uniform tot hij de kaart bedekt en snijd de overmaat weg.
        const bestemming = { left: eind.left, top: eind.top + dy, width: eind.width, height: eind.height };
        const [detail, klein] = openen ? [bestemming, begin] : [begin, bestemming];
        const schaal = Math.max(klein.width / detail.width, klein.height / detail.height);
        const x = Math.max(0, (detail.width - klein.width / schaal) / 2);
        const y = Math.max(0, (detail.height - klein.height / schaal) / 2);
        zet("--fx", `${detail.left}px`);
        zet("--fy", `${detail.top}px`);
        zet("--fw", `${detail.width}px`);
        zet("--fh", `${detail.height}px`);
        zet("--fvan", `translate(${klein.left - detail.left - x * schaal}px,${klein.top - detail.top - y * schaal}px) scale(${schaal})`);
        zet("--ka", `${y}px ${x}px`);
        root.dataset.reisFoto = "";
        zet("--kr", kaart.hoek.replace(/[\d.]+px/g, (r) => `${parseFloat(r) / schaal}px`));
        // De kaart kent vaak alleen een kleine versie: die ligt achter de grote foto tot die geladen is.
        const plek = openen && kaart.bron ? artikel.foto?.querySelector<HTMLElement>(".bl-slide") : null;
        if (plek) plek.style.background = `center/cover url(${JSON.stringify(kaart.bron)})`;
      } else {
        if (kaart.foto || artikel.foto || !kaart.kop || !artikel.kop) return;
        zet("--kx", `${kaart.kop.x - artikel.kop.x}px`);
        zet("--ky", `${kaart.kop.y - artikel.kop.y - dy}px`);
        zet("--ks", kaart.kop.letter / artikel.kop.letter);
      }
      (openen ? artikel : kaart).el.setAttribute("data-reis", soort);
    },
    klaar() { if (laatste === eigen) wis(); },
  };
}
