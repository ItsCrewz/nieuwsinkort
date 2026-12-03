import { meetDagdekking } from "./dagdekking";

/** Meet de volledige items-lijst van een opgeslagen datarespons. */
export function meetDagdekkingBestand(data: unknown, nu: number) {
  if (!data || typeof data !== "object" || !Array.isArray((data as { items?: unknown }).items)) {
    throw new TypeError("Respons bevat geen items-lijst");
  }
  const items = (data as { items: unknown[] }).items;
  const tijden = items.map((item) => item && typeof item === "object" ? (item as { t?: number | null }).t : undefined);
  return { aantal: items.length, ...meetDagdekking(tijden.map((t) => ({ t })), nu) };
}
