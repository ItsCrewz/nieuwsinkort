const wacht = new Set<HTMLElement>();

export function fitCard(el: HTMLElement) {
  if (!wacht.size) requestAnimationFrame(pasKaarten);
  wacht.add(el);
}

function pasKaarten() {
  // Herstellen, meten en opnieuw passen gebeurt in hetzelfde frame: zo is er nooit een ongepaste paint.
  const kaarten = [...wacht];
  wacht.clear();
  const standen = kaarten.map((el) => el.scrollTop);
  kaarten.forEach(herstel);
  // Lees alle natuurlijke maten vóór de eerste schrijfactie van het passen.
  for (const schrijf of kaarten.map(meetKaart)) schrijf?.();
  kaarten.forEach((el, i) => { if (standen[i]) el.scrollTop = standen[i]; });
}

function herstel(el: HTMLElement) {
  el.classList.remove("fit-imgsm", "fit-imgxs", "fit-noimg", "fit-nopts", "fit-scroll");
  el.querySelectorAll<HTMLElement>(".nc-pts li").forEach((li) => (li.hidden = false));
  el.querySelector(".nc-sum")?.classList.remove("clamp");
}

function meetKaart(el: HTMLElement) {
  const ruimte = el.clientHeight;
  const body = el.querySelector<HTMLElement>(".nc-body");
  if (!ruimte || !body) return;
  const css = getComputedStyle(el);
  let over = body.offsetHeight + parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) - ruimte;
  if (over <= 1) return;

  const img = el.querySelector<HTMLElement>(".nc-img");
  const foto = img?.offsetHeight ?? 0;
  // De maximale fotohoogten zijn 38, 24 en 16 cqh (index.css).
  const maxFoto = img ? parseFloat(getComputedStyle(img).maxHeight) : 0;
  const klein = Math.min(foto, maxFoto * 24 / 38);
  over -= foto - klein;
  const punten = [...el.querySelectorAll<HTMLElement>(".nc-pts li")];
  const lijst = punten[0]?.parentElement;
  const gat = lijst ? parseFloat(getComputedStyle(lijst).rowGap) : 0;
  const tussenruimte = parseFloat(getComputedStyle(body).rowGap);
  let zichtbaar = punten.length;
  while (over > 1 && zichtbaar) {
    over -= punten[--zichtbaar].offsetHeight + (zichtbaar ? gat : 0);
  }
  const geenPunten = over > 1 && !!lijst;
  if (geenPunten) over -= tussenruimte;

  const sum = el.querySelector<HTMLElement>(".nc-sum");
  let regels = 0;
  if (over > 1 && sum) {
    const regelhoogte = parseFloat(getComputedStyle(sum).lineHeight);
    const hoogte = sum.offsetHeight;
    regels = Math.max(2, Math.floor((hoogte - over + 1) / regelhoogte));
    over -= Math.max(0, hoogte - regels * regelhoogte);
  }
  const extraKlein = over > 1 && !!img;
  const xs = Math.min(klein, maxFoto * 16 / 38);
  if (extraKlein) over -= klein - xs;
  const geenFoto = over > 1 && !!img;
  if (geenFoto) over -= xs + tussenruimte;
  return () => {
    el.classList.add("fit-imgsm");
    for (const punt of punten.slice(zichtbaar)) punt.hidden = true;
    if (geenPunten) el.classList.add("fit-nopts");
    if (regels && sum) {
      sum.style.setProperty("--sum-lines", String(regels));
      sum.classList.add("clamp");
    }
    if (extraKlein) el.classList.add("fit-imgxs");
    if (geenFoto) el.classList.add("fit-noimg");
    if (over > 1) el.classList.add("fit-scroll");
  };
}
