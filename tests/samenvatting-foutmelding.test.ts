// #565 punt 22: een onleesbare request-body logt "ongeldige request-body" (was ten onrechte "fout bij fallback"); het antwoord blijft 400/onbekend.
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/samenvatting";

const logs: string[] = [];
const oud = console.error;
console.error = (...a: unknown[]) => { logs.push(a.map(String).join(" ")); };
try {
  const env: any = { NIEUWS: { get: async () => null, put: async () => {}, delete: async () => {} }, ASSETS: { fetch: async () => new Response("{}") } };
  const res = await onRequestPost({ request: new Request("https://nieuwsinkort.test/samenvatting", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{kapot" }), env });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as any).code, "onbekend");
  assert.deepEqual(logs, ["samenvatting: ongeldige request-body"]);
} finally { console.error = oud; }
console.log("✓ ongeldige request-body: 400 en eigen logmelding\n\n1 samenvatting-foutmelding-test geslaagd");
