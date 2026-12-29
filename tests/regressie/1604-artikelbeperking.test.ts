import assert from "node:assert/strict";
import { normLink } from "../../src/linknorm";
import { verversArtikels } from "../../worker/src/artikel-verversen";
import { runArt, type Job } from "../../worker/src/ophalen";
import type { RunCtx } from "../../worker/src/run-ctx";

const url = "https://www.nu.nl/binnenland/nieuws";
const l = normLink(url);
const al = Array.from({ length: 10 }, (_, i) => `Alinea ${i} beschrijft hoe de gemeente inwoners informeert over de nieuwe brug en de werkzaamheden bij het station.`);
const html = (tekst: string[]) => `<article>${tekst.map((p) => `<p>${p}</p>`).join("")}</article>`;
const pagina = (body: string, extra?: Record<string, string>) => new Response(body, { headers: { "content-type": "text/html", ...extra } });
const maakContext = (antwoord: () => Response) => {
  const jobs: Job[] = [];
  const st = { art: { [l]: al }, artVrij: { [l]: 1 }, artAt: { [l]: 0 }, artJ: {}, diep: { [l]: {} } };
  const c = {
    st, now: Date.now(), since: 0, clusters: [{ cat: "nl", c: [{ href: url }] }],
    artVooraf: new Map([[l, al.join(" ")]]),
    env: { FETCHER: { idFromName: (x: string) => x, get: () => ({ fetch: async (_u: string, init: RequestInit) => {
      const gevraagd: Job[] = JSON.parse(String(init.body)).jobs;
      jobs.push(...gevraagd);
      return Response.json(await Promise.all(gevraagd.map(async (j) => j.kind === "artj"
        ? { url, ok: true, status: 200, json: al, vrij: true }
        : runArt(j, c.now))));
    } }) } },
  } as unknown as RunCtx;
  globalThis.fetch = async () => antwoord();
  return { c, st, jobs };
};

const echt = globalThis.fetch;
try {
  const gevallen: [string, () => Response][] = [
    ["noai", () => pagina('<meta name="robots" content="noai">' + html(al.slice(0, 1)))],
    ["TDM", () => pagina(html(al.slice(0, 1)), { "tdm-reservation": "1" })],
    ["betaalmuur", () => pagina('<script type="application/ld+json">{"@type":"NewsArticle","isAccessibleForFree":false}</script>')],
    ["challenge", () => new Response(null, { status: 503, headers: { "cf-mitigated": "challenge" } })],
    ["blokkade in foutbody", () => new Response("<title>Access denied</title>", { status: 503 })],
    ["noai in foutbody", () => new Response('<meta name="robots" content="noai">', { status: 429 })],
    ["403 na vrij artikel", () => new Response(null, { status: 403 })],
  ];
  for (const [naam, antwoord] of gevallen) {
    let vrij = false;
    const { c, st, jobs } = maakContext(() => vrij ? pagina(html(al)) : antwoord());
    await verversArtikels(c);
    assert.equal(st.artVrij[l], -1, naam);
    assert.deepEqual(st.art[l], [], naam);
    assert.equal(c.artVooraf.has(l), false, naam);
    assert.equal(st.diep[l], undefined, naam);
    assert.deepEqual(jobs.map((j) => j.kind), ["art"], naam);

    // Zelfs een oude Jina-markering geeft na intrekking geen toestemming voor een Jina-verversing.
    c.st.artJ![l] = 1;
    st.artAt[l] = 0;
    await verversArtikels(c);
    assert.deepEqual(jobs.map((j) => j.kind), ["art", "art"], naam);
    assert.equal(st.artVrij[l], -1, naam);

    vrij = true;
    st.artAt[l] = 0;
    await verversArtikels(c);
    assert.equal(st.artVrij[l], 1, naam);
    assert.deepEqual(st.art[l], al, naam);
  }
  const tijdelijk = maakContext(() => new Response("<title>Tijdelijk onbereikbaar</title>", { status: 503 }));
  await verversArtikels(tijdelijk.c);
  assert.equal(tijdelijk.st.artVrij[l], 1);
  assert.deepEqual(tijdelijk.st.art[l], al);
  assert.deepEqual(tijdelijk.jobs.map((j) => j.kind), ["art"]);

  let geannuleerd = false;
  const stream = new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode(" ".repeat(128 * 1024) + "<title>Access denied</title>")); },
    cancel() { geannuleerd = true; },
  });
  globalThis.fetch = async () => new Response(stream, { status: 503 });
  assert.equal((await runArt({ url, kind: "art" }, Date.now())).vrij, undefined);
  assert.equal(geannuleerd, true, "de foutbody wordt na het begrensde begin geannuleerd");

  const { c, st, jobs } = maakContext(() => { throw new Error("onverwachte directe ophaling"); });
  st.artVrij[l] = 0;
  c.st.artJ![l] = 1;
  await verversArtikels(c);
  assert.deepEqual(jobs.map((j) => j.kind), ["artj"]);
  assert.equal(st.artVrij[l], 0, "een Jina-antwoord mag de tekst niet als vrij markeren");
} finally {
  globalThis.fetch = echt;
}
console.log("✓ Nieuwe voorbehouden trekken de vrijgave in en Jina kan die niet herstellen");
