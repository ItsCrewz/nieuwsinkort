import assert from "node:assert/strict";
import { bronrechten, instagramToegestaan, rechtVoorHost } from "../src/bronrechten";
import { jinaHostToegestaan, JINA_HOSTS } from "../worker/src/jina-hosts";
import { onRequest } from "../functions/media/beeld/[[path]]";
import { runJob } from "../worker/src/index";

let calls = 0;
const origineel = globalThis.fetch;
globalThis.fetch = (async () => { calls++; throw new Error("onverwachte netwerkaanroep"); }) as typeof fetch;
try {
  const beeld = "https://images.nu.nl/test.jpg";
  // beeld staat sinds 25-12-2026 weer aan (zie bronrechten-beelden-2512.test.ts); jina-hosts staan in worker/src/jina-hosts.ts
  assert.equal((await onRequest({ request: new Request("https://lokaal/media/beeld/onbekend.example/test.jpg") })).status, 404);
  assert.equal((await runJob({ url: "https://kg.meowing.de/nos/atom.xml", kind: "insta" }, 0)).ok, false);
  // artj op een host buiten de jina-allowlist geeft false zonder netwerkaanroep
  assert.equal((await runJob({ url: "https://www.geenrecht.example/artikel", kind: "artj" }, 0)).ok, false);
  assert.equal(calls, 0);
  assert.equal(rechtVoorHost("https://onbekend.example/test.jpg", "beeld"), false);
  // jinaHostToegestaan gebruikt de Worker-only jina-hosts (besluit 25-12-2026)
  assert.equal(jinaHostToegestaan("https://www.nu.nl/artikel"), true);
  assert.equal(jinaHostToegestaan("https://www.volkskrant.nl/artikel"), true);
  assert.equal(jinaHostToegestaan("https://www.geenrecht.example/artikel"), false);
  assert.ok(JINA_HOSTS.includes("www.trouw.nl"), "trouw.nl staat in JINA_HOSTS");
  assert.ok(JINA_HOSTS.length >= 10, "minstens tien DPG/paywalled hosts");
  assert.equal(instagramToegestaan("nos"), false);
  bronrechten.instagram.push("nos");
  assert.equal(rechtVoorHost(beeld, "beeld"), true);
  assert.equal(instagramToegestaan("nos"), true);
  assert.equal(instagramToegestaan("ander"), false);
} finally { globalThis.fetch = origineel; }
console.log("Bronrechten: standaard geen Jina- of Instagram-netwerkverzoeken; onbekende beeldhost geen proxy");
