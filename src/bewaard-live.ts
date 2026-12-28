import type { Data } from "./types";
// Laatste gegevens van de app, zodat ook een direct geopend artikel de bewaarde berichten kan bijwerken.
export const bewaardLive: { data: Data | null; live: boolean } = { data: null, live: false };
