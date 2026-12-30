const wacht = new Set<HTMLElement>();
let gepland = false;

export function fitCard(el: HTMLElement) {
  wacht.add(el);
  if (gepland) return;
  gepland = true;
  requestAnimationFrame(bereidKaartenVoor);
}

function bereidKaartenVoor() {
  const kaarten = [...wacht].flatMap((el) => {
    const body = el.querySelector<HTMLElement>(".nc-body");
    if (!el.isConnected || !body) return [];
    // Bij een fotowissel kan React de kaartklassen vervangen terwijl de tekst nog is ingekort.
    if (!el.classList.contains("fit-imgsm") && !body.querySelector(".nc-sum.clamp, .nc-pts li[hidden]")) {
      return [{ el, body, meetvak: body }];
    }

    // Meet een kopie zodat een gepaste kaart tijdens het herpassen de leespositie behoudt.
    const meetvak = body.cloneNode() as HTMLElement;
    for (const kind of body.children) meetvak.append(kind.cloneNode(!kind.classList.contains("nc-img")));
    meetvak.classList.add("nc-meet");
    meetvak.inert = true;
    meetvak.querySelectorAll<HTMLElement>(".nc-pts li[hidden]").forEach((li) => { li.hidden = false; });
    meetvak.querySelector(".nc-sum")?.classList.remove("clamp");
    el.append(meetvak);
    return [{ el, body, meetvak }];
  });
  wacht.clear();
  // Elk frame heeft één fase: voorbereiden, alle maten lezen, of de uitkomst toepassen.
  requestAnimationFrame(() => {
    const schrijvers = kaarten.map(({ el, meetvak }) => meetKaart(el, meetvak));
    requestAnimationFrame(() => {
      kaarten.forEach(({ el, body, meetvak }, i) => {
        if (meetvak !== body) meetvak.remove();
        if (el.isConnected) schrijvers[i]?.(body);
      });
      gepland = false;
      if (wacht.size) {
        gepland = true;
        bereidKaartenVoor();
      }
    });
  });
}

function meetKaart(el: HTMLElement, body: HTMLElement) {
  const ruimte = el.clientHeight;
  if (!ruimte) return;
  const css = getComputedStyle(el);
  let over = body.offsetHeight + parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) - ruimte;
  const past = over <= 1;
  const img = past ? null : body.querySelector<HTMLElement>(".nc-img");
  const foto = img?.offsetHeight ?? 0;
  // De maximale fotohoogten zijn 38, 24 en 16 cqh (index.css).
  const maxFoto = img ? parseFloat(getComputedStyle(img).maxHeight) : 0;
  const klein = Math.min(foto, maxFoto * 24 / 38);
  over -= foto - klein;
  const punten = [...body.querySelectorAll<HTMLElement>(".nc-pts li")];
  const lijst = punten[0]?.parentElement;
  const gat = lijst ? parseFloat(getComputedStyle(lijst).rowGap) : 0;
  const tussenruimte = parseFloat(getComputedStyle(body).rowGap);
  let zichtbaar = punten.length;
  while (over > 1 && zichtbaar) {
    over -= punten[--zichtbaar].offsetHeight + (zichtbaar ? gat : 0);
  }
  const geenPunten = over > 1 && !!lijst;
  if (geenPunten) over -= tussenruimte;

  const sum = body.querySelector<HTMLElement>(".nc-sum");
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
  return (inhoud: HTMLElement) => {
    el.classList.toggle("fit-imgsm", !past);
    el.classList.toggle("fit-nopts", geenPunten);
    el.classList.toggle("fit-imgxs", extraKlein);
    el.classList.toggle("fit-noimg", geenFoto);
    el.classList.toggle("fit-scroll", over > 1);
    inhoud.querySelectorAll<HTMLElement>(".nc-pts li").forEach((punt, i) => { punt.hidden = i >= zichtbaar; });
    const samenvatting = inhoud.querySelector<HTMLElement>(".nc-sum");
    if (samenvatting) {
      if (regels) samenvatting.style.setProperty("--sum-lines", String(regels));
      samenvatting.classList.toggle("clamp", !!regels);
    }
  };
}
