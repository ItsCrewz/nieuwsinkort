// Randgevallen van functions/meer.ts (onRequestGet): sleutel, KV-fout en cache-headers, met een nep-KV.
import assert from "node:assert/strict";
import { onRequestGet as meer } from "../functions/meer";

let n = 0;
const t = async (naam: string, fn: () => Promise<void>) => { await fn(); n++; console.log("✓", naam); };

const req = (pad: string) => new Request(`https://nieuws.example${pad}`);
const kvMet = (meerData: any) => ({ async get(_k: string, _o: any) { return meerData; } });
const check = (r: Response, cache: string | null) => {
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.match(r.headers.get("content-type") || "", /^application\/json/);
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  assert.equal(r.headers.get("cache-control"), cache);
};

await t("geen sleutel, lege sleutel en te lange sleutel geven 400", async () => {
  const env = { NIEUWS: kvMet({ items: {} }) };
  for (const pad of ["/meer", "/meer?k=", `/meer?k=${"a".repeat(601)}`]) {
    const r = await meer({ request: req(pad), env });
    assert.equal(r.status, 400, pad);
    check(r, null);
    assert.deepEqual(await r.json(), { fout: "geen sleutel" });
  }
});

await t("sleutel van precies 600 tekens wordt nog opgezocht", async () => {
  const k = "a".repeat(600);
  const r = await meer({ request: req(`/meer?k=${k}`), env: { NIEUWS: kvMet({ items: { [k]: { broncontrole: 1, uitleg: ["x."] } } }) } });
  assert.equal(r.status, 200);
});

await t("ontbrekende KV-binding geeft 400", async () => {
  const r = await meer({ request: req("/meer?k=bericht"), env: {} });
  assert.equal(r.status, 400);
  check(r, null);
});

await t("KV-fout geeft 503 en na herstel is de inhoud beschikbaar", async () => {
  let reads = 0;
  const inhoud = { broncontrole: 1, uitleg: ["Extra tekst."] };
  const kv = { async get(_k: string, _o: any) { if (++reads === 1) throw new Error("KV down"); return { items: { bericht: inhoud } }; } };
  const err = console.error; console.error = () => {};
  try {
    const r = await meer({ request: req("/meer?k=bericht"), env: { NIEUWS: kv } });
    assert.equal(r.status, 503);
    check(r, "no-store");
    assert.equal(r.headers.get("retry-after"), "60");
    assert.deepEqual(await r.json(), { fout: "tijdelijk niet beschikbaar" });
    const herstel = await meer({ request: req("/meer?k=bericht"), env: { NIEUWS: kv } });
    assert.equal(herstel.status, 200);
    check(herstel, "public, max-age=0, s-maxage=60, must-revalidate");
    assert.deepEqual(await herstel.json(), { uitleg: inhoud.uitleg });
    assert.equal(reads, 2);
  } finally { console.error = err; }
});

await t("onbekende sleutel, lege KV en zonder items geven 404 met korte s-maxage", async () => {
  for (const data of [{ items: { ander: { broncontrole: 1, uitleg: ["x."] } } }, null, {}, { items: null }]) {
    const r = await meer({ request: req("/meer?k=bericht"), env: { NIEUWS: kvMet(data) } });
    assert.equal(r.status, 404);
    check(r, "public, max-age=0, s-maxage=30");
    assert.equal(r.headers.get("retry-after"), null);
    assert.deepEqual(await r.json(), { fout: "niet gevonden" });
  }
});

await t("bekende sleutel geeft 200 met hervalidatie en beveiligingsheaders", async () => {
  const m = { broncontrole: 1, uitleg: ["Extra tekst."], perBron: [{ site: "a.nl", href: "https://a.nl/x", punten: ["p"] }] };
  const r = await meer({ request: req("/meer?k=bericht"), env: { NIEUWS: kvMet({ items: { bericht: m } }) } });
  assert.equal(r.status, 200);
  check(r, "public, max-age=0, s-maxage=60, must-revalidate");
  assert.deepEqual(await r.json(), { uitleg: m.uitleg, perBron: m.perBron });
});

await t("sleutel met speciale tekens wordt gedecodeerd opgezocht", async () => {
  const k = "https://a.nl/x?y=1 &z";
  const r = await meer({ request: req(`/meer?k=${encodeURIComponent(k)}`), env: { NIEUWS: kvMet({ items: { [k]: { broncontrole: 1, uitleg: ["ok"] } } }) } });
  assert.equal(r.status, 200);
});

await t("de meer-blob wordt per KV-binding 60 s hergebruikt (één KV-lezing/parse voor veel verzoeken)", async () => {
  let reads = 0;
  const kv = { async get(_k: string, _o: any) { reads++; return { items: { a: { broncontrole: 1, uitleg: ["x."] } } }; } };
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) {
    const r = await meer({ request: req("/meer?k=a"), env: { NIEUWS: kv } });
    assert.equal(r.status, 200);
  }
  assert.equal(reads, 1);
  assert.ok(performance.now() - t0 < 2000);
  const kv2 = { async get(_k: string, _o: any) { reads++; return { items: {} }; } };
  assert.equal((await meer({ request: req("/meer?k=a"), env: { NIEUWS: kv2 } })).status, 404);
  assert.equal(reads, 2);
});

const traag = (data: () => any, teller: { n: number }) => ({ async get(_k: string, _o: any) { teller.n++; await new Promise((r) => setTimeout(r, 20)); return data(); } });

await t("gelijktijdige missers delen één lopende KV-lezing (#1049)", async () => {
  const teller = { n: 0 };
  const kv = traag(() => ({ items: { a: { broncontrole: 1, uitleg: ["x."] } } }), teller);
  const rs = await Promise.all(Array.from({ length: 20 }, () => meer({ request: req("/meer?k=a"), env: { NIEUWS: kv } })));
  assert.equal(teller.n, 1);
  for (const r of rs) { assert.equal(r.status, 200); assert.deepEqual(await r.json(), { uitleg: ["x."] }); }
});

await t("gelijktijdige verzoeken voor verschillende sleutels delen één lezing en krijgen elk hun eigen verdieping", async () => {
  const teller = { n: 0 };
  const kv = traag(() => ({ items: { a: { broncontrole: 1, uitleg: ["een."] }, b: { broncontrole: 1, uitleg: ["twee."] }, c: { broncontrole: 1, uitleg: ["drie."] } } }), teller);
  const sleutels = ["a", "b", "c", "d"];
  const rs = await Promise.all(sleutels.map((k) => meer({ request: req(`/meer?k=${k}`), env: { NIEUWS: kv } })));
  assert.equal(teller.n, 1);
  assert.deepEqual(await rs[0].json(), { uitleg: ["een."] });
  assert.deepEqual(await rs[1].json(), { uitleg: ["twee."] });
  assert.deepEqual(await rs[2].json(), { uitleg: ["drie."] });
  assert.equal(rs[3].status, 404);
});

await t("verschillende bindings blijven gescheiden bij gelijktijdige lezing", async () => {
  const teller = { n: 0 };
  const kv1 = traag(() => ({ items: { a: { broncontrole: 1, uitleg: ["een."] } } }), teller), kv2 = traag(() => ({ items: { a: { broncontrole: 1, uitleg: ["twee."] } } }), teller);
  const [r1, r2] = await Promise.all([meer({ request: req("/meer?k=a"), env: { NIEUWS: kv1 } }), meer({ request: req("/meer?k=a"), env: { NIEUWS: kv2 } })]);
  assert.equal(teller.n, 2);
  assert.deepEqual(await r1.json(), { uitleg: ["een."] });
  assert.deepEqual(await r2.json(), { uitleg: ["twee."] });
});

await t("mislukte gedeelde lezing geeft overal 503 en een volgende aanvraag probeert opnieuw", async () => {
  const teller = { n: 0 };
  let stuk = true;
  const kv = traag(() => { if (stuk) throw new Error("KV down"); return { items: { a: { broncontrole: 1, uitleg: ["x."] } } }; }, teller);
  const err = console.error; console.error = () => {};
  try {
    const rs = await Promise.all(Array.from({ length: 5 }, () => meer({ request: req("/meer?k=a"), env: { NIEUWS: kv } })));
    assert.equal(teller.n, 1);
    for (const r of rs) {
      assert.equal(r.status, 503);
      check(r, "no-store");
      assert.equal(r.headers.get("retry-after"), "60");
      assert.deepEqual(await r.json(), { fout: "tijdelijk niet beschikbaar" });
    }
    stuk = false;
    assert.equal((await meer({ request: req("/meer?k=a"), env: { NIEUWS: kv } })).status, 200);
    assert.equal(teller.n, 2);
  } finally { console.error = err; }
});

await t("synchroon gooiende KV-get geeft 503 en blijft niet hangen", async () => {
  const teller = { n: 0 };
  let stuk = true;
  const kv = { get(_k: string, _o: any) { teller.n++; if (stuk) throw new Error("KV down"); return Promise.resolve({ items: { a: { broncontrole: 1, uitleg: ["x."] } } }); } };
  const err = console.error; console.error = () => {};
  try {
    assert.equal((await meer({ request: req("/meer?k=a"), env: { NIEUWS: kv } })).status, 503);
    stuk = false;
    assert.equal((await meer({ request: req("/meer?k=a"), env: { NIEUWS: kv } })).status, 200);
    assert.equal(teller.n, 2);
  } finally { console.error = err; }
});

await t("ontbrekende blob geeft 404 en wordt bij de volgende aanvraag opnieuw gelezen", async () => {
  const teller = { n: 0 };
  const kv = traag(() => null, teller);
  const rs = await Promise.all([1, 2, 3].map(() => meer({ request: req("/meer?k=a"), env: { NIEUWS: kv } })));
  for (const r of rs) assert.equal(r.status, 404);
  assert.equal(teller.n, 1);
  assert.equal((await meer({ request: req("/meer?k=a"), env: { NIEUWS: kv } })).status, 404);
  assert.equal(teller.n, 2);
});

console.log(`${n} meer-randgevallen-tests geslaagd`);
