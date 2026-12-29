import assert from "node:assert/strict";
import { Budget } from "../worker/src/budget";
import { YOUTUBE_DAGLIMIET, YOUTUBE_DATA, youtubeDag } from "../worker/src/youtube-api";
import { YOUTUBE_MAX_LEEFTIJD } from "../src/youtube-api";

// Echte DO-handler, uitsluitend lokale doubles; gelijktijdige verzoeken delen één harde teller.
const data = new Map<string, any>();
let alarm: number | null = null, calls = 0;
const storage = {
  get: async (k: string) => structuredClone(data.get(k)),
  put: async (k: string, v: unknown) => { await Promise.resolve(); data.set(k, structuredClone(v)); },
  delete: async (k: string) => data.delete(k),
  getAlarm: async () => alarm,
  setAlarm: async (tijd: number) => { alarm = tijd; },
};
const env: any = { NIEUWS: { get: async () => null, put: async () => { throw new Error("geen KV-schrijver"); } }, YOUTUBE_API_KEY: "uitsluitend-testwaarde" };
const b = new Budget({ storage } as any, env);
const kanaal = "UC5xziMuoFAOpX9mwUVhe2Jw";
const req = () => new Request("https://budget/youtube", { method: "POST", body: JSON.stringify({ kanalen: [kanaal] }) });
data.set("youtube-api-meter", { dag: youtubeDag(Date.now()), units: YOUTUBE_DAGLIMIET - 1 });
const origineel = globalThis.fetch;
try {
  globalThis.fetch = async () => { calls++; await Promise.resolve(); return Response.json({ items: [] }); };
  const antwoorden = await Promise.all(Array.from({ length: 20 }, () => b.fetch(req())));
  assert.ok(antwoorden.every((r) => r.ok));
  assert.equal(calls, 1, "parallelle aanroepen overschrijden het dagbudget niet");
  assert.equal(data.get("youtube-api-meter").units, YOUTUBE_DAGLIMIET);
  assert.notEqual(alarm, null, "opruimen gepland vóór API-I/O");
  const vervallen = Date.now() - YOUTUBE_MAX_LEEFTIJD;
  data.set(YOUTUBE_DATA, { poging: 0, kanalen: { [kanaal]: { playlist: "UUtest", at: vervallen } }, videos: [] });
  await b.alarm();
  assert.equal(data.has(YOUTUBE_DATA), false, "alarm verwijdert verlopen metadata zonder uurrun");
  delete env.YOUTUBE_API_KEY;
  assert.deepEqual(await (await b.fetch(req())).json(), []);
  assert.equal(calls, 1, "zonder secret geen API-call");
} finally { globalThis.fetch = origineel; }
console.log("YouTube Budget-DO: concurrentie, daglimiet, alarm en ontbrekende secret geslaagd");
