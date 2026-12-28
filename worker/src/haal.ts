// Eén plek voor uitgaande Worker-fetches (#565): User-Agent, Accept, timeout en overige opties per aanroep, met dezelfde
// waarden als voorheen (vastgelegd in tests/worker-fetch-gedrag.test.ts). `extern: true` loopt via `externeFetch`,
// dat elk redirectdoel controleert (en zelf `redirect: "manual"` zet); zonder `extern` is het een gewone fetch.
import { externeFetch } from "./url";
import { neemVerzoek, type VerzoekBudget } from "./subrequests";

export interface HaalOpties {
  ua?: string;
  accept?: string;
  /** milliseconden; weggelaten = geen timeout */
  timeout?: number;
  /** overige headers; komen ná ua/accept en winnen dus bij dubbele namen */
  headers?: Record<string, string>;
  redirect?: RequestRedirect;
  method?: string;
  body?: string;
  extern?: boolean;
  weigerRedirect?: (url: string) => boolean | Promise<boolean>;
  verzoekBudget?: VerzoekBudget;
}

export function haal(url: string, o: HaalOpties = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (o.ua !== undefined) headers["User-Agent"] = o.ua;
  if (o.accept) headers.Accept = o.accept;
  Object.assign(headers, o.headers);
  const init: RequestInit = {};
  if (o.method) init.method = o.method;
  if (Object.keys(headers).length) init.headers = headers;
  if (o.body !== undefined) init.body = o.body;
  if (o.timeout !== undefined) init.signal = AbortSignal.timeout(o.timeout);
  if (o.redirect) init.redirect = o.redirect;
  if (o.extern) return externeFetch(url, init, o.weigerRedirect, o.verzoekBudget);
  neemVerzoek(o.verzoekBudget);
  return fetch(url, init);
}
