// Kaartreis: bij openen reist de foto van de aangeklikte kaart door naar het artikel, bij terug weer naar de kaart. Zonder foto reist bij openen de kop
// (niet bij terug: dan schuift tekst over tekst).
// Dit bestand wijst alleen aan wat reist (data-reis) en meet begin en eind; de beweging zelf staat in kaartreis-stijl.ts.
import { REIS_CSS } from "./kaartreis-stijl";

const VARS = ["--kr", "--kx", "--ky", "--ks", "--fx", "--fy", "--fw", "--fh", "--fvan"];
let laatste: object | null = null;
let stijl: HTMLStyleElement | null = null;
const zetStijl = () => {
  if (stijl) return;
  stijl = document.createElement("style");
  stijl.textContent = REIS_CSS;
  document.head.append(stijl);
};

/** Raakt het element het scherm? Een foto die van ver buiten beeld komt aanvliegen leidt af. */
const inBeeld = (el: Element | null | undefined) => {
  const r = el?.getBoundingClientRect();
  return !!r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
};
const maat = (el: HTMLElement | null) => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, letter: parseFloat(getComputedStyle(el).fontSize) || 1 };
};

/** De kaart van dit bericht. Een bericht kan twee keer op de voorpagina staan: de aangeklikte (focus) gaat voor, anders de eerste in beeld. */
function meetKaart(id: string) {
  const kaarten = [...document.querySelectorAll<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)].filter(inBeeld);
  const el = kaarten.find((k) => k.contains(document.activeElement)) ?? kaarten[0];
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
  return el ? { el, foto: el.querySelector<HTMLElement>(".d-head .d-img"), kop: maat(kop) } : null;
}

/** Aanroepen vlak vóór de overgang; `na` direct na de DOM-wissel, `klaar` als de overgang voorbij is. */
export function kaartReis(id: string, openen: boolean) {
  zetStijl();
  const root = document.documentElement;
  const eigen = (laatste = {});
  const wis = () => {
    document.querySelectorAll("[data-reis]").forEach((el) => el.removeAttribute("data-reis"));
    delete root.dataset.reisFoto;
    VARS.forEach((v) => root.style.removeProperty(v));
  };
  wis(); // een ingehaalde reis laat zo nooit een dubbele view-transition-name achter
  let kaart = openen ? meetKaart(id) : null;
  let artikel = openen ? null : meetArtikel();
  // Terug: alleen laten reizen wat je ook ziet, en geen doorgeveegde carrousel (die toont een andere foto dan de kaart).
  const foto = openen ? !!kaart?.foto : inBeeld(artikel?.foto) && !artikel?.foto?.querySelector(".bl-track")?.scrollLeft;
  const kop = openen && !!kaart?.kop && !kaart.foto;
  const soort = foto ? "foto" : kop ? "kop" : "";
  const begin = foto ? (kaart ?? artikel)?.foto?.getBoundingClientRect() : null;
  if (soort) (kaart ?? artikel)?.el.setAttribute("data-reis", soort);
  return {
    na() {
      if (!soort || laatste !== eigen) return;
      if (openen) artikel = meetArtikel(); else kaart = meetKaart(id);
      if (!kaart || !artikel) return;
      const zet = (v: string, w: string | number) => root.style.setProperty(v, String(w));
      if (foto) {
        const eind = (openen ? artikel.foto : kaart.foto)?.getBoundingClientRect();
        if (!begin?.width || !begin.height || !eind?.width || !eind.height) return;
        zet("--fx", `${eind.left}px`);
        zet("--fy", `${eind.top}px`);
        zet("--fw", `${eind.width}px`);
        zet("--fh", `${eind.height}px`);
        zet("--fvan", `translate(${begin.left - eind.left}px,${begin.top - eind.top}px) scale(${begin.width / eind.width},${begin.height / eind.height})`);
        root.dataset.reisFoto = "";
        zet("--kr", kaart.hoek);
        // De kaart kent vaak alleen een kleine versie: die ligt achter de grote foto tot die geladen is.
        const plek = openen && kaart.bron ? artikel.foto?.querySelector<HTMLElement>(".bl-slide") : null;
        if (plek) plek.style.background = `center/cover url(${JSON.stringify(kaart.bron)})`;
      } else {
        if (kaart.foto || artikel.foto || !kaart.kop || !artikel.kop) return;
        zet("--kx", `${kaart.kop.x - artikel.kop.x}px`);
        zet("--ky", `${kaart.kop.y - artikel.kop.y}px`);
        zet("--ks", kaart.kop.letter / artikel.kop.letter);
      }
      (openen ? artikel : kaart).el.setAttribute("data-reis", soort);
    },
    klaar() { if (laatste === eigen) wis(); },
  };
}
