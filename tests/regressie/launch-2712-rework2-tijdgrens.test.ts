// Rework 2 (#2712): caches lopen nooit voorbij 06:00 Amsterdam (de vorige dag telt daarna niet meer als actueel) en `volgende6`.
import assert from "node:assert/strict";
import { onRequestGet, voorafTekst, etag } from "../../functions/data.json";
import { volgende6 } from "../../src/vandaag";
import { dagcacheBinding } from "../budget-do";

let n = 0;
const t = async (naam: string, fn: () => Promise<void> | void) => { await fn(); n++; console.log("✓", naam); };
const echteNu = Date.now;
const om = (iso: string) => { Date.now = () => Date.parse(iso); };
const cc = (r: Response) => {
  const k = r.headers.get("cache-control") || "";
  const g = (naam: string) => Number(new RegExp(`${naam}=(\\d+)`).exec(k)?.[1] ?? 0);
  return { ma: g("max-age"), smax: g("s-maxage"), swr: g("stale-while-revalidate") };
};
const H06 = Date.parse("2026-11-05T05:00:00Z"); // 06:00 Amsterdam (winter)
const S = { gegenereerd: "2026-11-04T10:00:00Z", items: [], filmpjes: [], dumpert: [] };
const body = '{"items":[{"titel":"Gisteren","ai":"Korte uitleg van gisteren."}]}';
const tag = await etag(body);

try {
  await t("volgende6: vóór en na 06:00, ook op DST-wisseldagen", () => {
    assert.equal(volgende6(Date.parse("2026-11-05T04:59:50Z")), H06);
    assert.equal(volgende6(H06), Date.parse("2026-11-06T05:00:00Z"));
    assert.equal(volgende6(Date.parse("2026-10-25T23:00:00Z")), Date.parse("2026-10-26T05:00:00Z")); // na DST-einde: UTC+1
    assert.equal(volgende6(Date.parse("2026-03-29T04:00:00Z")), Date.parse("2026-03-30T04:00:00Z")); // na DST-begin: UTC+2
  });

  await t("data-vooraf van gisteren om 05:59:50: browser, edge en swr lopen niet voorbij 06:00", async () => {
    om("2026-11-05T04:59:50Z");
    const env = { ASSETS: { fetch: async () => Response.json(S) }, NIEUWS: { get: async (k: string) => k === "data-vooraf" ? `2026-11-04\n${tag}\n${body}` : null } };
    const r = await onRequestGet({ request: new Request("https://site.test/data.json?x=1"), env });
    assert.equal(r.status, 200);
    const { ma, smax, swr } = cc(r);
    assert.ok(ma <= 10 && smax <= 10 && smax + swr <= 10, `${ma}/${smax}/${swr}`);
  });

  await t("kant-en-klare data-vooraf (klaar=) wordt begrensd op 06:00", async () => {
    om("2026-11-05T04:59:50Z");
    const tekst = voorafTekst("2026-11-05", tag, body);
    const klaar = Number(/klaar=(\d+)/.exec(tekst)?.[1]);
    assert.ok(klaar <= H06, `klaar=${klaar}`);
    const env = { ASSETS: { fetch: async () => Response.json(S) }, NIEUWS: { get: async (k: string) => k === "data-vooraf" ? tekst : null } };
    const r = await onRequestGet({ request: new Request("https://site.test/data.json"), env });
    const { smax, swr } = cc(r);
    assert.ok(smax + swr <= 10, `${smax}/${swr}`);
  });

  await t("edgecache: vulling om 05:59:50 wordt om 06:00:10 niet meer geserveerd", async () => {
    const opslag = new Map<string, Response>();
    (globalThis as any).caches = { default: {
      match: async (r: Request) => opslag.get(r.url)?.clone(),
      put: async (r: Request, res: Response) => { opslag.set(r.url, res.clone()); },
    } };
    let assets = 0;
    const env = { BUDGET_DO: dagcacheBinding(), ASSETS: { fetch: async () => { assets++; return Response.json(S); } }, NIEUWS: { get: async (k: string) => k === "data-vooraf" ? `2026-11-04\n${tag}\n${body}` : null } };
    om("2026-11-05T04:59:50Z");
    const eerste = await onRequestGet({ request: new Request("https://site.test/data.json"), env });
    assert.equal(eerste.status, 200);
    assert.equal(opslag.size, 1);
    const bewaard = [...opslag.values()][0];
    assert.ok(Number(bewaard.headers.get("X-Edge-Hard")) <= H06);
    assert.ok(Number(bewaard.headers.get("X-Edge-Tot")) <= H06);
    const voor = assets;
    om("2026-11-05T05:00:10Z");
    const later = await onRequestGet({ request: new Request("https://site.test/data.json"), env });
    assert.ok(!(await later.text()).includes("Gisteren"), "gisterenberichten na 06:00 uit de cache");
    assert.ok(assets > voor, "na 06:00 is opnieuw gebouwd (de vorige data-vooraf telt niet meer)");
  });
} finally {
  Date.now = echteNu;
  delete (globalThis as any).caches;
}
console.log(`launch-2712-rework2-tijdgrens: ${n} tests geslaagd`);
