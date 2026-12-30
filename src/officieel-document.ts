import { officieleUrl } from "./aparte-kaart";
import { normLink } from "./linknorm";

export function officieelDocument(href: unknown, alleenMetId = false): string {
  if (typeof href !== "string" || !officieleUrl(href)) return "";
  try {
    const url = new URL(href);
    if (url.username || url.password) return "";
    const host = url.hostname.replace(/\.$/, "");
    const id = url.searchParams.get("did") || url.searchParams.get("id") || "";
    if (/^(?:.*\.)?tweedekamer\.nl$/.test(host) && url.pathname === "/kamerstukken/detail" && /^\d{4}D\d+$/i.test(id)) {
      return "tweedekamer.nl/kamerstukken/" + id.toLowerCase();
    }
    if (/^(?:.*\.)?rechtspraak\.nl$/.test(host) && /^ECLI:[A-Z0-9:.]+$/i.test(id)) return "rechtspraak.nl/" + id.toUpperCase();
    return alleenMetId ? "" : normLink(href);
  } catch { return ""; }
}

export function kaartDocument(i: { bronnen?: { href?: string }[] }): string {
  return i.bronnen?.length === 1 ? officieelDocument(i.bronnen[0]?.href) : "";
}
