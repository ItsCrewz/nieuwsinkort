// Kleine herkenning voor gedeelde code: nieuwe open bronnen blijven eigen kaarten zonder foto's.
const RE = /^https?:\/\/(?:[^/?#]*\.)?(?:netherlands\.representation\.ec\.europa\.eu|prorail\.nl|cpb\.nl|cbg-meb\.nl|rdi\.nl|onderwijsinspectie\.nl|surf\.nl|koninklijkhuis\.nl|nctv\.nl|rekenkamer\.nl)\.?(?::\d+)?(?:[/?#]|$)/i;
export const openUrl = (u: unknown): boolean => typeof u === "string" && RE.test(u);
export const openKaart = (item: { bronnen?: { href?: string }[] } | null | undefined): boolean =>
  Array.isArray(item?.bronnen) && item!.bronnen!.some((b) => openUrl(b?.href));
