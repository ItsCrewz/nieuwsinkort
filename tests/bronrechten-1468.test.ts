import assert from "node:assert/strict";
import { bronrechten, instagramToegestaan, rechtVoorHost } from "../src/bronrechten";
import { onRequest } from "../functions/media/beeld/[[path]]";
import { runJob } from "../worker/src/index";

let calls = 0;
const origineel = globalThis.fetch;
globalThis.fetch = (async () => { calls++; throw new Error("onverwachte netwerkaanroep"); }) as typeof fetch;
try {
  const beeld = "https://images.nu.nl/test.jpg";
  // beeld staat sinds 25-12-2026 weer aan (zie bronrechten-beelden-2512.test.ts); een host buiten de lijst blijft 404 zonder netwerk
  assert.equal((await onRequest({ request: new Request("https://lokaal/media/beeld/onbekend.example/test.jpg") })).status, 404);
  assert.equal((await runJob({ url: "https://kg.meowing.de/nos/atom.xml", kind: "insta" }, 0)).ok, false);
  assert.equal((await runJob({ url: "https://www.nu.nl/artikel", kind: "artj" }, 0)).ok, false);
  assert.equal(calls, 0);
  assert.equal(rechtVoorHost("https://onbekend.example/test.jpg", "beeld"), false);
  assert.equal(rechtVoorHost("https://www.nu.nl/artikel", "jina"), false);
  assert.equal(instagramToegestaan("nos"), false);
  bronrechten.jina.push("www.nu.nl");
  bronrechten.instagram.push("nos");
  assert.equal(rechtVoorHost(beeld, "beeld"), true);
  assert.equal(rechtVoorHost("https://www.nu.nl/artikel", "jina"), true);
  assert.equal(instagramToegestaan("nos"), true);
  assert.equal(instagramToegestaan("ander"), false);
} finally { globalThis.fetch = origineel; }
console.log("Bronrechten: standaard geen Jina- of Instagram-netwerkverzoeken; onbekende beeldhost geen proxy");
