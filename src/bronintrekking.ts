import { normLink } from "./linknorm";
import { tekstHash } from "./teksthash";

export const bronMerk = (href: string) => tekstHash(normLink(href));
export const kaartVersie = (i: { id?: string; kop?: string; ai?: string; samenvatting?: string }) =>
  tekstHash(JSON.stringify([i.id, i.kop, i.ai, i.samenvatting]));

export type Bronintrekking = { bronnen: string[]; routine: string[] };
export const intrekkingMerk = (d: { bronintrekking?: Bronintrekking }) =>
  d.bronintrekking ? tekstHash(JSON.stringify(d.bronintrekking)) : undefined;
