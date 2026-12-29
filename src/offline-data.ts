import { corrigeerData } from "./correcties";
const SLEUTEL = "nieuwsinkort-laatste-data";
const MAX_LEEFTIJD = 24 * 60 * 60 * 1000;
const MAX_BYTES = 1024 * 1024;

export function bewaarOffline(data: unknown, tijd = Date.now()) {
  try {
    // API-metadata uitsluitend online; geen onbeheersbare kopie in lokale opslag.
    if (data && typeof data === "object" && !Array.isArray(data)) { const { artikelVideos, ...rest } = data as Record<string, unknown>; data = rest; }
    const tekst = JSON.stringify({ tijd, data });
    if (new TextEncoder().encode(tekst).length <= MAX_BYTES) localStorage.setItem(SLEUTEL, tekst);
    else localStorage.removeItem(SLEUTEL);
  } catch { /* Opslag kan uitgeschakeld of vol zijn. */ }
}

export function leesOffline(nu = Date.now()): { data: unknown; tijd: number } | null {
  try {
    const tekst = localStorage.getItem(SLEUTEL);
    if (!tekst || new TextEncoder().encode(tekst).length > MAX_BYTES) return null;
    const waarde = JSON.parse(tekst);
    if (!Number.isFinite(waarde.tijd) || waarde.tijd > nu || nu - waarde.tijd > MAX_LEEFTIJD || !waarde.data || typeof waarde.data !== "object" || Array.isArray(waarde.data)) return null;
    return { ...waarde, data: corrigeerData(waarde.data) };
  } catch { return null; }
}
