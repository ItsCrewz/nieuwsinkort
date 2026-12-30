// Op de voorpagina kan hetzelfde bericht in twee verschillende kaarten staan.
export type KaartVariant = "kort" | "besproken-herhaal";

export function vindKaart(id: string, variant?: KaartVariant) {
  const kaarten = [...document.querySelectorAll<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)]
    .filter((el) => el.getClientRects().length > 0);
  return kaarten.find((el) => variant && el.classList.contains(variant)) ?? kaarten[0];
}
