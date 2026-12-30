// Eén plek voor uitgaande Worker-fetches (#565): User-Agent, Accept, timeout en overige opties per aanroep, met dezelfde
// waarden als voorheen (vastgelegd in tests/worker-fetch-gedrag.test.ts). `extern: true` loopt via `externeFetch`,
// dat elk redirectdoel controleert (en zelf `redirect: "manual"` zet); zonder `extern` is het een gewone fetch.
import { externeFetch } from "./url";
import { openBron, OPEN_UA } from "../../src/open-bronnen";

export interface HaalOpties {
  ua?: string;
  accept?: string;
  /** milliseconden; weggelaten = geen timeout */
  timeout?: number;
  /** overige headers; komen ná ua/accept en winnen dus bij dubbele namen */
  headers?: Record<string, string>;
  redirect?: "error" | "follow" | "manual";
  method?: string;
  body?: string;
  extern?: boolean;
  weigerRedirect?: (url: string) => boolean | Promise<boolean>;
}

export function haal(url: string, o: HaalOpties = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (o.ua !== undefined) headers["User-Agent"] = o.ua;
  if (o.accept) headers.Accept = o.accept;
  Object.assign(headers, o.headers);
  // Nieuwe open bronnen: altijd herkenbaar, zonder Referer of cookies.
  if (openBron(url)) {
    for (const k of Object.keys(headers)) if (["user-agent", "referer", "cookie"].includes(k.toLowerCase())) delete headers[k];
    headers["User-Agent"] = OPEN_UA;
  }
  const init: RequestInit = {};
  if (o.method) init.method = o.method;
  if (Object.keys(headers).length) init.headers = headers;
  if (o.body !== undefined) init.body = o.body;
  if (o.timeout !== undefined) init.signal = AbortSignal.timeout(o.timeout);
  if (o.redirect) init.redirect = o.redirect;
  return o.extern ? (o.weigerRedirect ? externeFetch(url, init, o.weigerRedirect) : externeFetch(url, init)) : fetch(url, init);
}
