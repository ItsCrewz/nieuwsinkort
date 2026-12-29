// Alleen voor de server (berichtpagina, sitemaps, /vandaag); apart van artikelid.ts zodat de bronnenregistratie niet in de appbundel komt.
import { gedeeldeUrl, primairVan } from "./primaire-bronnen";
import { openBron } from "./open-bronnen";

// Zelfde regel als de artikelpagina: letterlijke feedtekst (ruw) en partijtekst (politiek) niet laten indexeren.
// Met een #1615-bron alleen indexeren als alle bronnen hergebruik toestaan en er geen partijstandpunt bij zit.
export const indexeerbaar = (item: { ruw?: boolean; cat?: string; alleenLink?: boolean; geverifieerd?: boolean; bronnen?: { href?: string }[] }) => !item.ruw && !item.alleenLink && item.cat !== "politiek" &&
  (!item.bronnen?.some((b) => gedeeldeUrl(b.href)) || (item.geverifieerd === true && item.bronnen.every((b) => { const p = primairVan(b.href); return p ? !p.partij : !!openBron(b.href); })));
