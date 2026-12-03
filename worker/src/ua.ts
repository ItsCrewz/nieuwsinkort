// User-Agents van alle uitgaande Worker-verzoeken op één plek. Waarden letterlijk zoals ze waren; gelijktrekken van de
// twee BR_UA-varianten (Chrome/130.0 vs. Chrome/130) is een apart issue. Functions/Pages hebben eigen UA's (functions/).
export const UA = "nieuwsinkort/1.0 (+https://nieuwsinkort.pages.dev)";
export const BR_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"; // feeds, "Lees verder"
export const BR_UA_X = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"; // X-syndication (x.ts)
export const IG_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
export const UA_VOORAF = "nieuwsinkort-uur/vooraf"; // Worker -> /samenvatting (vooraf.ts)
