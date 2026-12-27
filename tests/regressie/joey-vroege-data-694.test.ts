import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { LaadFout, isTerugval, laadData } from "../../src/vroeg";

const data = JSON.parse(await readFile("public/data.json", "utf8"));
const actueel = { ...data, datum: "actueel" };
const geenWacht = { jitter: () => 0 };

// Niet-tijdelijke fouten (netwerk, onleesbare of ongeldige body, 4xx) op de vroege fetch: één herpoging op /data.json, na korte jitter.
for (const vroeg of [Promise.reject(new Error("netwerk")), Promise.resolve(new Response("geen json")), Promise.resolve(Response.json([])), Promise.resolve(new Response("weg", { status: 404 }))]) {
  const paden: string[] = [];
  const ophalen = (async (pad: string | URL | Request, opties?: RequestInit) => {
    paden.push(String(pad));
    assert.equal(opties?.cache, undefined, "geen no-cache: ETag en edgecache volstaan (H3)");
    return Response.json(actueel);
  }) as typeof fetch;
  assert.deepEqual(await laadData(vroeg, ophalen, undefined, geenWacht), actueel);
  assert.deepEqual(paden, ["/data.json"]);
}

// De herpoging wacht de jitter af.
{
  let wachtte = 0;
  const t0 = Date.now();
  await laadData(Promise.reject(new Error("netwerk")), (async () => Response.json(actueel)) as typeof fetch, undefined, { jitter: () => (wachtte = 40) });
  assert.ok(Date.now() - t0 >= 30 && wachtte === 40);
}

// C2 (#2712): na 503/5xx/429 of een time-out GEEN tweede /data.json-verzoek, direct de statische terugval (die als terugval herkenbaar is).
for (const status of [503, 500, 502, 429]) {
  const paden: string[] = [];
  const ophalen = (async (pad: string | URL | Request) => {
    paden.push(String(pad));
    return String(pad).includes("statisch=1") ? Response.json(data) : new Response("fout", { status: 503 });
  }) as typeof fetch;
  const d = await laadData(Promise.resolve(new Response("fout", { status })), ophalen, undefined, geenWacht);
  assert.deepEqual(d, data);
  assert.ok(isTerugval(d), "ook een verse statische terugval is herkenbaar als terugval");
  assert.deepEqual(paden, ["/data.json?statisch=1"], `status ${status}: geen directe tweede /data.json-aanvraag`);
}
{
  const paden: string[] = [];
  const ophalen = (async (pad: string | URL | Request) => { paden.push(String(pad)); return String(pad).includes("statisch=1") ? Response.json(data) : new Response("fout", { status: 503 }); }) as typeof fetch;
  assert.deepEqual(await laadData(null, ophalen, undefined, geenWacht), data);
  assert.deepEqual(paden, ["/data.json", "/data.json?statisch=1"], "zonder vroege fetch: één aanvraag, dan de terugval");
}
// Time-out op de vroege fetch: geen tweede /data.json, en de vroege aanvraag wordt echt afgebroken.
{
  let afgebroken = 0;
  const paden: string[] = [];
  const ophalen = (async (pad: string | URL | Request) => { paden.push(String(pad)); return Response.json(data); }) as typeof fetch;
  await laadData(new Promise<Response>(() => {}), ophalen, 5, { ...geenWacht, breekVroegAf: () => { afgebroken++; } });
  assert.equal(afgebroken, 1);
  assert.deepEqual(paden, ["/data.json?statisch=1"]);
}
// Zonder terugval-optie (de app kiest zelf eerst offline data): de fout komt door, met te herkennen soort.
{
  let fout: unknown;
  await laadData(Promise.resolve(new Response("x", { status: 503 })), (async () => { throw new Error("mag niet"); }) as typeof fetch, undefined, { terugval: false }).catch((e) => { fout = e; });
  assert.ok(fout instanceof LaadFout && fout.tijdelijk && /503/.test(fout.message));
}

assert.deepEqual(await laadData(Promise.resolve(Response.json(actueel)), (async () => {
  throw new Error("onverwachte aanvraag");
}) as typeof fetch), actueel);
await assert.rejects(laadData(null, (async () => new Response("fout", { status: 503 })) as typeof fetch), /503/);
console.log("✓ vroege data: geen directe tweede aanvraag na 503/timeout, jitter-herpoging en statische terugval");
