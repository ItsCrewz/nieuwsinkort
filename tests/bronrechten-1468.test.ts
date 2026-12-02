import assert from "node:assert/strict";
import { bronrechten, instagramToegestaan, rechtVoorHost } from "../src/bronrechten";
import { onRequest } from "../functions/media/beeld/[[path]]";
import { runJob } from "../worker/src/index";

let calls = 0;
const origineel = globalThis.fetch;
globalThis.fetch = (async () => { calls++; throw new Error("onverwachte netwerkaanroep"); }) as typeof fetch;
try {
  const beeld = "https://images.nu.nl/test.jpg";
  assert.equal((await onRequest({ request: new Request("https://lokaal/media/beeld/images.nu.nl/test.jpg") })).status, 404);
  assert.equal((await runJob({ url: "https://kg.meowing.de/nos/atom.xml", kind: "insta" }, 0)).ok, false);
  assert.equal((await runJob({ url: "https://www.nu.nl/artikel", kind: "artj" }, 0)).ok, false);
  assert.equal(calls, 0);
  assert.equal(rechtVoorHost(beeld, "beeld"), false);
  bronrechten.beeld.push("images.nu.nl");
  bronrechten.jina.push("www.nu.nl");
  bronrechten.instagram.push("nos");
  assert.equal(rechtVoorHost(beeld, "beeld"), true);
  assert.equal(rechtVoorHost("https://www.nu.nl/artikel", "jina"), true);
  assert.equal(instagramToegestaan("nos"), true);
  assert.equal(instagramToegestaan("ander"), false);
} finally { globalThis.fetch = origineel; }
console.log("Bronrechten: standaard geen proxy-, Jina- of Instagram-netwerkverzoeken");
