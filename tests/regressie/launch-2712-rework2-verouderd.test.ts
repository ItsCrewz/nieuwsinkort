// Rework 2 (#2712, C2): ook een geslaagd live-antwoord kan verouderd zijn; dat telt als offline en overschrijft de offlinekopie niet.
import assert from "node:assert/strict";
import { act, createElement } from "react";
import { zetNepDom } from "../hulp/nepdom";
import { bewaarOffline, leesOffline } from "../../src/offline-data";

const oud = { datum: "oud", gegenereerd: "2026-09-01T12:00:00Z", dag_samenvatting: "Oud statisch nieuws.", items: [], filmpjes: [], dumpert: [] };
const vers = { datum: "vandaag", gegenereerd: new Date(Date.now() - 3600e3).toISOString(), dag_samenvatting: "Verse offlinekopie.", items: [], filmpjes: [], dumpert: [] };
const dom = zetNepDom({ "/data.json": oud });
window.setInterval = (() => 1) as unknown as typeof window.setInterval;
window.clearInterval = (() => {}) as typeof window.clearInterval;
const { createRoot } = await import("react-dom/client");
const { useData } = await import("../../src/app-data");
let toestand!: ReturnType<typeof useData>;
function Proef() { toestand = useData(); return null; }
const draai = async () => {
  const root = createRoot(dom.container as unknown as Element);
  await act(async () => { root.render(createElement(Proef)); });
  await act(async () => root.unmount());
};

// 1. Verouderd live-200 zonder offlinekopie: waarschuwing, en niet bewaard als offlinekopie.
await draai();
assert.equal(toestand.data?.dag_samenvatting, "Oud statisch nieuws.");
assert.equal(toestand.error, true);
assert.equal(toestand.offlineTijd, Date.parse(oud.gegenereerd));
assert.equal(leesOffline(), null, "verouderd antwoord overschrijft/maakt geen offlinekopie");

// 2. Met een actuele offlinekopie gaat die voor en blijft ze staan.
bewaarOffline(vers);
const voor = leesOffline();
await draai();
assert.equal(toestand.data?.dag_samenvatting, "Verse offlinekopie.");
assert.equal(toestand.error, true);
assert.equal(toestand.offlineTijd, voor!.tijd);
assert.equal((leesOffline()?.data as { dag_samenvatting?: string }).dag_samenvatting, "Verse offlinekopie.");
console.log("✓ verouderd live-antwoord telt als offline en laat de offlinekopie intact");
