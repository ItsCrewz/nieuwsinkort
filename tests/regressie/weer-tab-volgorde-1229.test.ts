import assert from "node:assert/strict";
import { merge } from "../../src/dagdata";

// #1229: de recentste dataset bepaalt weer en rubriekbriefing; ontbrekende velden komen uit de andere.
const origineel = Date.now;
Date.now = () => Date.parse("2026-11-04T12:00:00Z");
try {
  const basis = { items: [], filmpjes: [] };
  const S = { ...basis, gegenereerd: "2026-11-04T09:00:00Z", weer: { nu: { temp: 12 }, dagen: [{ dag: "do" }], verwachting: "routine" } };
  const H = { ...basis, gegenereerd: "2026-11-04T10:00:00Z", weer: { nu: { temp: 9 } } };
  const nieuwUur: any = merge(S, H);
  assert.deepEqual(nieuwUur.weer, { nu: { temp: 9 }, dagen: [{ dag: "do" }], verwachting: "routine" });


  const oudUur: any = merge(S, { ...H, gegenereerd: "2026-11-04T08:00:00Z", weer: { nu: { temp: 9 }, verwachting: "uur" } });
  assert.deepEqual(oudUur.weer, { nu: { temp: 12 }, dagen: [{ dag: "do" }], verwachting: "routine" });

  const oudUurAanvul: any = merge({ ...S, weer: { nu: { temp: 12 } } }, { ...H, gegenereerd: "2026-11-04T08:00:00Z", weer: { nu: { temp: 9 }, dagen: [{ dag: "vr" }], verwachting: "uur" } });
  assert.deepEqual(oudUurAanvul.weer, { nu: { temp: 12 }, dagen: [{ dag: "vr" }], verwachting: "uur" });
  // Per veld: nieuwere verwachting zonder nu/dagen overschrijft alleen de verwachting.
  const alleenVerw: any = merge(S, { ...H, weer: { verwachting: "Regen" } });
  assert.deepEqual(alleenVerw.weer, { nu: { temp: 12 }, dagen: [{ dag: "do" }], verwachting: "Regen" });
  // Oudere dataset met alleen verwachting levert die aan als de nieuwere nu heeft.
  const oudVerw: any = merge(S, { ...H, gegenereerd: "2026-11-04T08:00:00Z", weer: { verwachting: "oud" } });
  assert.deepEqual(oudVerw.weer, { nu: { temp: 12 }, dagen: [{ dag: "do" }], verwachting: "routine" });
  const verwOud: any = merge({ ...S, weer: { verwachting: "alleen oud" } }, H);
  assert.deepEqual(verwOud.weer, { nu: { temp: 9 }, verwachting: "alleen oud" });
  // Ongeldige velden overschrijven niets.
  const ongeldig: any = merge(S, { ...H, weer: { nu: null, dagen: [], verwachting: 5 } });
  assert.deepEqual(ongeldig.weer, S.weer);
  // Alleen verwachting aan beide kanten: geen weer.
  assert.equal((merge({ ...S, weer: { verwachting: "a" } }, { ...H, weer: { verwachting: "b" } }) as any).weer, undefined);
} finally {
  Date.now = origineel;
}
console.log("✓ weer/tab_samenvatting: volgorde en ontbrekende velden (#1229)");
