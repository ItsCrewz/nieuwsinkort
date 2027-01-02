import { animeer, DUUR, rustig } from "./beweging";

/** Staat de miniatuur zichtbaar op het scherm, dus niet buiten beeld of volledig achter de balken? */
export function kaartZichtbaar(miniatuur: HTMLImageElement): boolean {
  const kaart = miniatuur.parentElement?.getBoundingClientRect();
  const balk = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
  const rubrieken = document.querySelector(".nf-tabs")?.getBoundingClientRect();
  if (!kaart?.width || !kaart.height ||
      kaart.bottom <= Math.max(0, balk) || kaart.right <= 0 ||
      kaart.top >= document.documentElement.clientHeight || kaart.left >= document.documentElement.clientWidth) return false;
  return !(rubrieken && kaart.bottom <= rubrieken.bottom && Math.max(kaart.top, balk, 0) >= rubrieken.top &&
      kaart.left >= rubrieken.left && kaart.right <= rubrieken.right);
}

/** Zet een beeld van breedte x hoogte bijgesneden (cover) op vlak r, eventueel met ronde hoeken. */
export function filmPositie(breedte: number, hoogte: number, r: DOMRect, hoek?: number) {
  const schaal = Math.max(r.width / breedte, r.height / hoogte);
  const x = Math.max(0, breedte - r.width / schaal) / 2;
  const y = Math.max(0, hoogte - r.height / schaal) / 2;
  return {
    transform: `translate(${r.x - x * schaal}px, ${r.y - y * schaal}px) scale(${schaal})`,
    clipPath: `inset(${y}px ${x}px${hoek === undefined ? "" : ` round ${hoek / schaal}px`})`,
  };
}

// Alleen de miniatuur beweegt. De speler blijft op zijn plek en wordt direct gestart.
export function filmreis(
  laag: HTMLElement | null,
  speler: HTMLElement | null | undefined,
  miniatuur: HTMLImageElement | null | undefined,
  terug = false,
) {
  if (!laag || !speler || !miniatuur?.naturalWidth || !miniatuur.naturalHeight || rustig() || document.hidden) return;
  const kaart = miniatuur.parentElement?.getBoundingClientRect();
  let doel = speler.getBoundingClientRect();
  if (speler instanceof HTMLVideoElement && getComputedStyle(speler).objectFit === "contain") {
    const heeftMetadata = speler.videoWidth > 0 && speler.videoHeight > 0;
    if (terug && !heeftMetadata) return;
    // Vóór de eerste paint past de miniatuur in hetzelfde vlak als de feedposter.
    const b = heeftMetadata ? speler.videoWidth : miniatuur.naturalWidth;
    const h = heeftMetadata ? speler.videoHeight : miniatuur.naturalHeight;
    const schaal = Math.min(doel.width / b, doel.height / h);
    const breedte = b * schaal;
    const hoogte = h * schaal;
    doel = new DOMRect(doel.x + (doel.width - breedte) / 2, doel.y + (doel.height - hoogte) / 2, breedte, hoogte);
  }
  if (!kaart || !doel.width || !doel.height || !kaartZichtbaar(miniatuur)) return;

  const breedte = doel.width;
  const hoogte = breedte * miniatuur.naturalHeight / miniatuur.naturalWidth;
  const beeld = new Image();
  beeld.className = "film-reis";
  beeld.alt = "";
  beeld.setAttribute("aria-hidden", "true");
  beeld.referrerPolicy = miniatuur.referrerPolicy;
  beeld.src = miniatuur.currentSrc || miniatuur.src;
  beeld.style.width = `${breedte}px`;
  beeld.style.height = `${hoogte}px`;
  const frames = [filmPositie(breedte, hoogte, kaart), filmPositie(breedte, hoogte, doel)];
  const animatie = animeer(beeld, terug ? frames.reverse() : frames, {
    duration: terug ? DUUR[2] : DUUR[3],
    easing: getComputedStyle(laag).getPropertyValue(terug ? "--ease-uit" : "--ease-in").trim(),
    fill: "both",
  });
  if (!animatie) return;
  laag.dataset.filmReis = terug ? "terug" : "heen";
  laag.append(beeld);
  const opruimen = () => {
    if (beeld.parentElement !== laag) return;
    beeld.remove();
    laag.dataset.filmReis = "geopend";
    animatie.cancel();
  };
  void animatie.finished.then(terug ? undefined : opruimen, opruimen);
  return { klaar: animatie.finished, opruimen };
}
