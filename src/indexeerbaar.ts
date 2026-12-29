import { officieleKaart } from "./aparte-kaart";

// Dezelfde regel voor de berichtpagina en beide sitemaps.
export const indexeerbaar = (i: { ruw?: boolean; cat?: string; alleenLink?: boolean; geverifieerd?: boolean; bronnen?: { href?: string }[] }) =>
  !i.ruw && !i.alleenLink && i.cat !== "politiek" && !officieleKaart(i);
