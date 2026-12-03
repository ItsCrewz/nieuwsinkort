export function fitCard(el: HTMLElement) {
  const sum = el.querySelector<HTMLElement>(".nc-sum");
  el.classList.remove("fit-imgsm", "fit-imgxs", "fit-noimg", "fit-nopts", "fit-scroll");
  el.querySelectorAll<HTMLElement>(".nc-pts li").forEach((li) => (li.hidden = false));
  if (sum) {
    sum.classList.remove("clamp");
    sum.style.removeProperty("--sum-lines");
  }
  const over = () => el.scrollHeight - el.clientHeight > 1;
  if (!el.clientHeight || !over()) return;
  // eerst de foto kleiner, dan de punten en samenvatting, als laatste de foto weg
  el.classList.add("fit-imgsm");
  if (!over()) return;
  // punten één voor één van achteren weghalen; pas als er geen meer past, de hele lijst weg
  const pts = [...el.querySelectorAll<HTMLElement>(".nc-pts li")];
  for (let k = pts.length - 1; k >= 0 && over(); k--) pts[k].hidden = true;
  if (pts.length && !over()) return;
  if (pts.length) el.classList.add("fit-nopts");
  if (sum) {
    const lh = parseFloat(getComputedStyle(sum).lineHeight) || 26;
    const lines = Math.round(sum.getBoundingClientRect().height / lh);
    let keep = lines - Math.ceil((el.scrollHeight - el.clientHeight) / lh);
    sum.classList.add("clamp");
    for (keep = Math.max(2, Math.min(keep, lines)); ; keep--) {
      sum.style.setProperty("--sum-lines", String(keep));
      if (!over() || keep <= 2) break;
    }
    if (!over()) return;
  }
  if (el.querySelector(".nc-img")) {
    el.classList.add("fit-imgxs");
    if (!over()) return;
    el.classList.add("fit-noimg");
    if (!over()) return;
  }
  el.classList.add("fit-scroll");
}

