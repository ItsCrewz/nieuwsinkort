import { describe, expect, it } from "vitest";
import { capText, vttText } from "../src/samenvatting-tekst";

describe("samenvatting-tekst (karakterisering)", () => {
  it("capText voegt segmenten samen, laat dubbele regels en [muziek] weg", () => {
    const j = { events: [{ segs: [{ utf8: "Hallo  " }, { utf8: "wereld" }] }, { segs: [{ utf8: "Hallo wereld" }] }, { segs: [{ utf8: "[muziek]" }] }, { segs: [{ utf8: "tot ziens" }] }, {}] };
    expect(capText(j)).toBe("Hallo wereld tot ziens");
    expect(capText(null)).toBe("");
  });
  it("vttText slaat kop, tijdregels en nummers over en strip tags", () => {
    const v = "WEBVTT\nKind: captions\nLanguage: nl\n\n1\n00:00:01.000 --> 00:00:02.000\n<c>Eerste</c> regel\n\n2\n00:00:02.000 --> 00:00:03.000\nEerste regel\nTweede";
    expect(vttText(v)).toBe("Eerste regel Tweede");
  });
});
