import assert from "node:assert/strict";
import { capText, vttText } from "../src/samenvatting-tekst";

const t = (naam: string, fn: () => void) => { fn(); console.log("✓", naam); };
t("capText voegt segmenten samen, laat dubbele regels en [muziek] weg", () => {
    const j = { events: [{ segs: [{ utf8: "Hallo  " }, { utf8: "wereld" }] }, { segs: [{ utf8: "Hallo wereld" }] }, { segs: [{ utf8: "[muziek]" }] }, { segs: [{ utf8: "tot ziens" }] }, {}] };
    assert.equal(capText(j), "Hallo wereld tot ziens");
    assert.equal(capText(null), "");
});
t("vttText slaat kop, tijdregels en nummers over en strip tags", () => {
    const v = "WEBVTT\nKind: captions\nLanguage: nl\n\n1\n00:00:01.000 --> 00:00:02.000\n<c>Eerste</c> regel\n\n2\n00:00:02.000 --> 00:00:03.000\nEerste regel\nTweede";
    assert.equal(vttText(v), "Eerste regel Tweede");
});

