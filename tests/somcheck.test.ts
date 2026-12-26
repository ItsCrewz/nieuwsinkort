// Controle van AI-samenvattingen (#476): worker/src/somcheck.ts, herpoging in summarize en hergebruik van gecachete sommen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { controleerSom, samenvattingOk, zuiverSom, bevatMetaZin, inconsistenteRichting, type SomIn } from "../worker/src/somcheck";
import { summarize, type Usage } from "../worker/src/ai";
import { splitState } from "../worker/src/opslag";

let n = 0;
const t = async (naam: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("✓", naam); };
const florida = { kop: "Privéjet crash in Florida", ai: "Privéjet crash in Florida.", samenvatting: "Negen inzittenden om het leven.", punten: ["Florida", "Florida"] };
const FL_TITEL = "Negen doden bij crash privéjet in woonwijk Florida, toestel ontploft naast drukke weg";
const goed = {
  kop: "Negen doden bij privéjet-crash in Florida",
  ai: "Een privévliegtuig stortte neer in een woonwijk in de Amerikaanse staat Florida. Alle negen inzittenden kwamen om.",
  samenvatting: "Het toestel viel naast een drukke weg uit de lucht. Het ging in vlammen op. Alle negen mensen aan boord overleefden het niet.",
  punten: ["Het toestel ontplofte naast een drukke weg", "Er zijn beelden van de val"],
};

await t("Florida-antwoord wordt afgekeurd (kern gelijk aan kop)", () => {
  const r = controleerSom(florida);
  assert.equal(r.ok, false);
  assert.equal(samenvattingOk(florida), false);
});
await t("kern leeg, ai ⊂ kop, bijna gelijk aan kop of aan een brontitel: af", () => {
  assert.equal(controleerSom({ ...goed, ai: "" }).ok, false);
  assert.equal(controleerSom({ ...goed, ai: "Crash in Florida" }).ok, false);
  assert.equal(controleerSom({ ...goed, kop: "Privéjet crasht in Florida!", ai: "privejet crasht in florida" }).ok, false);
  assert.equal(controleerSom({ ...goed, ai: "Hoofdletters, leestekens én accenten tellen niet mee: PRIVÉJET crash in Florida." }).ok, true);
});
await t("kern voegt < 3 inhoudswoorden toe aan de kop: af (Florida-varianten uit de review)", () => {
  const kop = "Privéjet crash in Florida";
  assert.equal(controleerSom({ ...goed, kop, ai: "Privéjet stort neer in Florida" }).ok, false);
  assert.equal(controleerSom({ ...goed, kop, ai: kop + ". Negen doden." }).ok, false);
  assert.equal(controleerSom({ ...goed, kop, ai: "Privéjet in Florida neergestort" }).ok, false);
  assert.equal(controleerSom({ ...goed, kop, ai: "Een privéjet crasht in een woonwijk in Florida; negen doden." }).ok, true);
});
await t("een kern die op de brontitel lijkt maar iets toevoegt blijft goed (Gielegou Rige met lege fd, Loiza Lamers/Showbytes)", () => {
  const sommen = JSON.parse(readFileSync("tests/fixtures/sommen-goed.json", "utf8"));
  for (const naam of ["Gielegou", "Loiza"]) {
    const { titels, ...s } = sommen.find((x: any) => JSON.stringify(x).includes(naam)) || {};
    assert.ok(s.kop, naam + " staat in de fixture");
    assert.ok(controleerSom(s).ok, naam);
  }
});
await t("samenvatting leeg of te kort, of gelijk aan kop/kern: af; leeg bij een inhoudelijke kern mag (dunne bron)", () => {
  assert.equal(controleerSom({ ...goed, samenvatting: "Negen inzittenden om het leven" }).ok, false);
  assert.equal(controleerSom({ ...goed, samenvatting: goed.kop }).ok, false);
  assert.equal(controleerSom({ ...goed, samenvatting: goed.ai }).ok, false);
  assert.equal(controleerSom({ ...goed, samenvatting: "" }).ok, true);
  assert.equal(controleerSom({ ...goed, ai: "Korte kern.", samenvatting: "" }).ok, false);
});
await t("losse slechte punten vallen weg, de som blijft", () => {
  const r = controleerSom({ ...goed, punten: ["Florida", goed.punten[0], goed.punten[0].toUpperCase(), goed.kop, "Een ander feit over de crash"] });
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.som.punten, [goed.punten[0], "Een ander feit over de crash"]);
  const leeg = controleerSom({ ...goed, punten: ["Florida", "Florida"] });
  assert.ok(leeg.ok);
  if (leeg.ok) assert.deepEqual(leeg.som.punten, []);
});
await t("goede sommen uit de uurdata (fixture) blijven ongewijzigd goedgekeurd", () => {
  const sommen = JSON.parse(readFileSync("tests/fixtures/sommen-goed.json", "utf8"));
  assert.ok(sommen.length >= 5);
  for (const { titels, ...s } of sommen) {
    const r = controleerSom(s);
    assert.ok(r.ok, s.kop);
    if (r.ok) assert.deepEqual(r.som, s);
  }
});
await t("gecachete slechte som wordt genegeerd, een som met slechte punten opgeschoond", () => {
  assert.equal(zuiverSom({ ...florida, at: 1 }), null);
  assert.equal(zuiverSom(null), null);
  const z = zuiverSom({ ...goed, punten: ["Florida", "Florida"], at: 5 });
  assert.deepEqual(z, { ...goed, punten: [], at: 5 });
});

// ---- summarize: precies één herpoging via de externe keten
const items = [{ id: 1, cat: "nl", bronnen: ["RTL Nieuws"], titels: [FL_TITEL], tekst: "Bij een vliegtuigcrash in een woonwijk ..." }];
const antwoord = (s: object) => JSON.stringify({ items: [{ id: 1, ...s }] });
const usage = (extern = true): Usage => ({ neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llm: { ...(extern ? { sleutel: "test-fixture" } : {}), state: {}, wacht: { totaal: 0 } } });
const cf = (a: string) => { const ai = { n: 0, run: async () => { ai.n++; return { response: a }; } }; return ai; };
const origineel = globalThis.fetch;
let groqCalls = 0;
const groq = (...a: string[]) => { groqCalls = 0; globalThis.fetch = (async () => Response.json({ choices: [{ message: { content: a[Math.min(groqCalls++, a.length - 1)] } }], usage: { prompt_tokens: 100, completion_tokens: 50 } })) as typeof fetch; };
try {
  await t("afgekeurd antwoord: één herpoging via Groq, de goede tweede som wordt gebruikt", async () => {
    groq(antwoord(goed));
    const u = usage(), ai = cf(antwoord(florida)), af = new Set<number>();
    const res = await summarize(ai as any, "m", items, u, af);
    assert.equal(ai.n, 1);
    assert.equal(groqCalls, 1);
    assert.deepEqual(res.get(1), goed);
    assert.equal(af.size, 0);
    assert.deepEqual([u.somAfgekeurd, u.somHerpoging, u.somOpgegeven || 0], [1, 1, 0]);
    assert.equal(u.terugval || 0, 0, "herpoging telt alleen als somHerpoging");
  });
  await t("ook de herpoging afgekeurd: geen som, id in afgekeurd, nooit een tweede herpoging", async () => {
    groq(antwoord(florida));
    const u = usage(), ai = cf(antwoord(florida)), af = new Set<number>();
    const res = await summarize(ai as any, "m", items, u, af);
    assert.equal(res.size, 0);
    assert.deepEqual([...af], [1]);
    assert.equal(ai.n, 1);
    assert.equal(groqCalls, 1);
    assert.equal(u.somOpgegeven, 1);
  });
  await t("zonder externe keten geen herpoging en geen extra Cloudflare-aanroep", async () => {
    groq(antwoord(goed));
    const u = usage(false), ai = cf(antwoord(florida)), af = new Set<number>();
    assert.equal((await summarize(ai as any, "m", items, u, af)).size, 0);
    assert.equal(ai.n, 1);
    assert.equal(groqCalls, 0);
    assert.deepEqual([...af], [1]);
  });
  await t("keten vol (ruimteVoor false): geen herpoging, wel afgekeurd, niets telt als terugval", async () => {
    groq(antwoord(goed));
    const u = usage(), ai = cf(antwoord(florida)), af = new Set<number>();
    const vol = { dag: new Date().toISOString().slice(0, 10), calls: 1e9, tokens: 1e12 };
    for (const m of ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"]) u.llm!.state[`groq:${m}`] = vol as any;
    assert.equal((await summarize(ai as any, "m", items, u, af)).size, 0);
    assert.equal(groqCalls, 0);
    assert.deepEqual([...af], [1]);
    assert.equal(u.terugval || 0, 0);
  });
  await t("goed antwoord: geen herpoging", async () => {
    groq(antwoord(florida));
    const ai = cf(antwoord(goed)), u = usage();
    assert.deepEqual((await summarize(ai as any, "m", items, u)).get(1), goed);
    assert.equal(groqCalls, 0);
    assert.equal(u.somAfgekeurd || 0, 0);
  });
} finally { globalThis.fetch = origineel; }

// Regressietests voor meta-zinnen (#40 #41 #78): AI beschrijft de bron i.p.v. nieuws.
await t("bevatMetaZin: patronen die de bron beschrijven worden herkend (#40 #41 #78)", () => {
  // Positief: meta-zinnen
  assert.equal(bevatMetaZin("De resultaten staan beschreven op de website."), true); // staa[nt] variant
  assert.equal(bevatMetaZin("Het rapport staat beschreven in de bijlage."), true); // staat variant
  assert.equal(bevatMetaZin("Het rapport is te vinden op de site van het RIVM."), true);
  assert.equal(bevatMetaZin("De toespraak is te lezen op nu.nl."), true);
  assert.equal(bevatMetaZin("RTL houdt een liveblog bij over het incident."), true);
  assert.equal(bevatMetaZin("De wedstrijd is live te volgen via Ziggo Sport."), true);
  assert.equal(bevatMetaZin("Inmiddels 42 punten en 7 reacties op het Hacker News-bericht."), true);
  assert.equal(bevatMetaZin("De kenmerken staan beschreven in het rapport."), true);
  assert.equal(bevatMetaZin("NOS houdt een liveblog over de aardbeving."), true);
  // Negatief: gewoon nieuws
  assert.equal(bevatMetaZin("De brand brak uit in een appartementencomplex in Amsterdam."), false);
  assert.equal(bevatMetaZin("Het kabinet besloot het minimumloon te verhogen met twee procent."), false);
  assert.equal(bevatMetaZin("Ajax won met 3-1 van Feyenoord in de Klassieker."), false);
  assert.equal(bevatMetaZin("De beschreven schade bedraagt miljoenen euro's."), false);
  assert.equal(bevatMetaZin(""), false);
});

await t("controleerSom keurt meta-zin in ai of samenvatting af (#40 #41 #78)", () => {
  // Regressie #40: artikel-URL in kern
  assert.equal(controleerSom({ ...goed, ai: "Het volledige rapport is te vinden op de site van het RIVM." }).ok, false);
  // Regressie #41: liveblog-verwijzing
  assert.equal(controleerSom({ ...goed, ai: "NOS houdt een liveblog bij over de ramp in Spanje." }).ok, false);
  // Regressie #78: meta in samenvatting (kern goed)
  assert.equal(controleerSom({ ...goed, samenvatting: "Meer details staan beschreven op de website van de gemeente." }).ok, false);
});

// Regressietest voor tegengestelde richting (#274): "sluit Top 2000 af" in kop vs "startte... Top 2000" in ai.
await t("inconsistenteRichting: opener vs sluit en stijgt vs daalt detecteren (#274)", () => {
  // Positief: tegengesteld — SLUIT_RE vs OPEN_RE
  assert.equal(inconsistenteRichting("Top 2000 sluit af na recordjaar", "De Top 2000 start vanavond met de eerste uitzending."), true);
  assert.equal(inconsistenteRichting("Festival stopt na twintig jaar", "Festival opent zijn deuren dit weekend."), true);
  assert.equal(inconsistenteRichting("Rente stijgt naar recordhoogte", "De rente daalt verder."), true);
  assert.equal(inconsistenteRichting("Werkloosheid daalt verder", "Het cijfer stijgt onverwacht."), true);
  assert.equal(inconsistenteRichting("Kabinet gelanceerd na weken formeren", "Kabinet stopt voortijdig na crisis."), true);
  // Negatief: gelijk of neutraal
  assert.equal(inconsistenteRichting("Top 2000 sluit af", "De Top 2000 stopt vanavond."), false); // beide SLUIT
  assert.equal(inconsistenteRichting("Ajax wint van PSV", "Ajax speelt morgen."), false);
  assert.equal(inconsistenteRichting("", ""), false);
  assert.equal(inconsistenteRichting("Rente stijgt", "Rente stijgt verder."), false);
});

await t("controleerSom keurt tegengestelde richting kop/kern af (#274)", () => {
  // Regressie #274: kop heeft "sluit af", ai heeft "startte"
  assert.equal(controleerSom({ ...goed, kop: "Top 2000 sluit af na recordjaar", ai: "De Top 2000 start vanavond op Radio 2 met de eerste uitzending van het jaar." }).ok, false);
  // Geen afkeuring als richting consistent (beide SLUIT_RE)
  assert.equal(controleerSom({ ...goed, kop: "Top 2000 sluit af", ai: "De Top 2000 stopt na twee weken, negen miljoen luisteraars woonden het bij." }).ok, true);
});

await t("afkeurmarkering staat in DO-opslag (st:rest), geen eigen KV-sleutel", () => {
  const delen = splitState({ somAfgekeurd: { "cluster-1": 123 }, sums: {}, links: {}, hashes: {} });
  assert.deepEqual(JSON.parse(delen["st:rest"]).somAfgekeurd, { "cluster-1": 123 });
  assert.ok(!Object.keys(delen).some((k) => /afgekeurd/i.test(k)));
});

// Regressietests #2512: vals-positieven richtingcontrole
await t("inconsistenteRichting negatief: verschillende grootheden en historisch begin (#2512)", () => {
  // Vals positief was: andere financiële grootheden (omzet vs winst) — nu false dankzij subject-matching
  assert.equal(inconsistenteRichting("Omzet stijgt naar recordhoogte", "De winst daalt door hogere kosten."), false);
  // Vals positief was: 'begon' in historische context — nu false na verwijdering uit OPEN_RE
  assert.equal(inconsistenteRichting("Festival stopt na twintig jaar", "Het festival begon in 2006 en trekt jaarlijks duizenden bezoekers."), false);
});

await t("controleerSom: brontekst-richtingcheck keurt ai af die de bron tegenspreekt (#2512)", () => {
  const bron = "Het nieuwe museum gaat maandag open voor bezoekers.";
  const hallucinatie: SomIn = { ...goed, kop: "Museum opent maandag", ai: "Het museum sluit zijn deuren definitief na financiële problemen.", samenvatting: "Het museum gaat dicht na problemen met de financiering." };
  assert.equal(controleerSom(hallucinatie, bron).ok, false, "bron zegt 'opent', ai zegt 'sluit' → afgekeurd");
  // Geen afkeuring als richting consistent met bron
  const consistent: SomIn = { ...goed, kop: "Museum opent maandag", ai: "Het nieuwe museum opent maandagochtend officieel zijn deuren voor bezoekers.", samenvatting: "Bezoekers zijn vanaf maandag welkom in het nieuwe museum.", punten: [] };
  assert.equal(controleerSom(consistent, bron).ok, true, "richting consistent met bron → goed");
  // Geen brontekst: gedraagt zich als vóór de fix
  assert.equal(controleerSom(hallucinatie).ok, false, "zonder bron: kop/ai-check vangt het nog steeds");
});

await t("bevatMetaZin: 'het artikel beschrijft' herkend (#2512)", () => {
  assert.equal(bevatMetaZin("Het artikel beschrijft de gevolgen van de overstromingen."), true);
  assert.equal(bevatMetaZin("Het artikel beschrijft hoe de coalitie tot stand kwam."), true);
  // Geen afkeuring bij gewoon gebruik van 'beschrijft' zonder 'het artikel'
  assert.equal(bevatMetaZin("De wetenschapper beschrijft een nieuw fenomeen."), false);
});

await t("controleerSom: meta-zin in punten valt weg, rest blijft (#2512)", () => {
  const metMetaPunt = { ...goed, punten: ["Meer informatie is te vinden op de website.", goed.punten[0]] };
  const r = controleerSom(metMetaPunt);
  assert.ok(r.ok, "som met meta-punt in punten wordt niet afgekeurd");
  if (r.ok) assert.deepEqual(r.som.punten, [goed.punten[0]], "meta-punt gefilterd, goed punt blijft");
});

console.log(`\n${n} somcheck-tests geslaagd`);

// Regressietests #2512 (ronde 2): brongebonden feitencontrole (opener/sluiter, cijfers, rangorde, onderwerp), meta-verbod & richting
await t("inconsistenteRichting negatief: historisch openen en andere tijdsperiode (#2512)", () => {
  assert.equal(inconsistenteRichting("Winkelketen sluit vestiging in Haarlem", "De zaak opende in 1998 in het centrum."), false);
  assert.equal(inconsistenteRichting("Export stijgt sterk in 2026", "In 2024 daalde de export nog licht door hoge energieprijzen."), false);
});

await t("controleerSom brongebonden: gezamenlijk foutieve kop+kern (opener/sluiter) afgekeurd (#2512)", () => {
  const bron = "Het nieuwe museum in Haarlem gaat maandag open voor bezoekers met een grote tentoonstelling over Nederlandse kunst.";
  const fout: SomIn = {
    kop: "Museum in Haarlem sluit maandag de deuren",
    ai: "Het nieuwe museum in Haarlem sluit maandag definitief zijn deuren na een grote tentoonstelling.",
    samenvatting: "Bezoekers kunnen niet meer terecht in het museum over Nederlandse kunst in Haarlem.",
    punten: [],
  };
  assert.equal(controleerSom(fout, bron).ok, false, "bron zegt 'gaat open', kop+ai zeggen 'sluit' → afgekeurd");
});

await t("controleerSom brongebonden: verzonnen/gewijzigd cijfer afgekeurd, exact cijfer goedgekeurd (#2512)", () => {
  const bron = "Bij de brand in het magazijn in Rotterdam raakten geen mensen gewond. De schade bedraagt naar schatting 120 duizend euro en twintig brandweerlieden waren uren bezig.";
  const verzonnen: SomIn = {
    kop: "Brand in magazijn Rotterdam veroorzaakt grote schade",
    ai: "Een brand in een magazijn in Rotterdam veroorzaakte 450 duizend euro schade, meldt de brandweer.",
    samenvatting: "Niemand raakte gewond bij de brand in het magazijn in Rotterdam. De brandweer was uren bezig.",
    punten: [],
  };
  assert.equal(controleerSom(verzonnen, bron).ok, false, "verzonnen bedrag 450 i.p.v. 120 afgekeurd");

  const juist: SomIn = {
    kop: "Brand in magazijn Rotterdam veroorzaakt 120 duizend euro schade",
    ai: "Niemand raakte gewond bij de brand in het magazijn in Rotterdam waar 20 brandweerlieden blusten.",
    samenvatting: "De schade door de brand in Rotterdam wordt geschat op 120 duizend euro. De brandweer was uren bezig.",
    punten: [],
  };
  assert.equal(controleerSom(juist, bron).ok, true, "cijfer 120 en telwoord twintig→20 goedgekeurd");
});

await t("controleerSom brongebonden: afwijkende rangorde afgekeurd, juiste rangorde goedgekeurd (#2512)", () => {
  const bron = "In de jaarlijkse ranglijst van drukste treinstations van ProRail staat station Haarlem dit jaar op plek 9 met ruim veertigduizend reizigers per dag.";
  const fouteRang: SomIn = {
    kop: "Station Haarlem op tweede plaats drukste stations",
    ai: "Station Haarlem eindigt op de tweede plaats in de jaarlijkse ranglijst van drukste treinstations van ProRail.",
    samenvatting: "Volgens ProRail maken dagelijks ruim veertigduizend reizigers gebruik van station Haarlem.",
    punten: [],
  };
  assert.equal(controleerSom(fouteRang, bron).ok, false, "tweede plaats i.p.v. plek 9 afgekeurd");

  const juisteRang: SomIn = {
    kop: "Station Haarlem op plek 9 van drukste stations",
    ai: "Station Haarlem staat op plek 9 in de jaarlijkse ranglijst van drukste treinstations van ProRail.",
    samenvatting: "Dagelijks reizen er ruim veertigduizend mensen via station Haarlem volgens het overzicht van ProRail.",
    punten: [],
  };
  assert.equal(controleerSom(juisteRang, bron).ok, true, "plek 9 uit bron goedgekeurd");
});

await t("controleerSom brongebonden: verkeerd onderwerp / hallucinatie afgekeurd, Engelse bron vertaald goedgekeurd (#2512)", () => {
  const bron = "De wijkagent in Haarlem-Noord waarschuwt bewoners voor nepagenten die aanbellen om sieraden en bankpassen op te halen bij ouderen.";
  const hallucinatie: SomIn = {
    kop: "Studenten in Utrecht protesteren tegen hogere collegegelden",
    ai: "Honderden studenten verzamelen zich op het plein in Utrecht om te demonstreren tegen de verhoging van het collegegeld.",
    samenvatting: "De onderwijsbonden steunen de actie van de studenten tegen de plannen van het ministerie.",
    punten: [],
  };
  assert.equal(controleerSom(hallucinatie, bron).ok, false, "hallucinatie over totaal ander onderwerp afgekeurd");
  assert.equal(zuiverSom(hallucinatie, bron), null, "ook bij cachehergebruik met brontekst afgekeurd");

  const engBron = "Apple announced a new laptop model with faster processors and longer battery life for professional users starting next month.";
  const nlVertaling: SomIn = {
    kop: "Apple kondigt nieuwe laptop met snellere chips aan",
    ai: "De nieuwe laptop van Apple krijgt snellere processors en een langere accuduur voor professionele gebruikers.",
    samenvatting: "Het apparaat komt volgende maand beschikbaar voor professionele gebruikers die meer rekenkracht nodig hebben.",
    punten: [],
  };
  assert.equal(controleerSom(nlVertaling, engBron).ok, true, "Engelse bron vertaald naar Nederlands blijft goedgekeurd");
});

await t("bevatMetaZin: liveblog, livestream en 'het artikel beschrijft' in kop/ai/sam/punten (#2512)", () => {
  assert.equal(bevatMetaZin("Volg het liveblog over de wedstrijd via onze site."), true);
  assert.equal(bevatMetaZin("De livestream is te volgen via de website van de omroep."), true);
  assert.equal(bevatMetaZin("Dit bericht bespreekt de gevolgen van het besluit."), true);
  assert.equal(controleerSom({ ...goed, kop: "Liveblog over de verkiezingen in Nederland" }).ok, false, "meta in kop afgekeurd");
  const metMetaPunt = controleerSom({ ...goed, punten: ["Meer informatie is te vinden op de website.", "Het toestel ontplofte naast een drukke weg"] });
  assert.equal(metMetaPunt.ok, true);
  if (metMetaPunt.ok) assert.deepEqual(metMetaPunt.som.punten, ["Het toestel ontplofte naast een drukke weg"], "meta-punt verwijderd");
});

await t("summarize: herpoging valideert óók tegen de brontekst (#2512)", async () => {
  const origFetch = globalThis.fetch;
  let extCalls = 0;
  globalThis.fetch = (async () => {
    extCalls++;
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ items: [{ id: 1, kop: "Brand in magazijn kost 999 euro", ai: "De brand in het magazijn in Rotterdam veroorzaakte 999 euro schade aan het pand.", samenvatting: "De brandweer bluste het vuur in het magazijn in Rotterdam zonder gewonden.", punten: [] }] }) } }],
      usage: { prompt_tokens: 10, completion_tokens: 10 },
    });
  }) as any;
  try {
    const ai: any = {
      run: async () => ({
        response: JSON.stringify({ items: [{ id: 1, kop: "Brand in magazijn kost 888 euro", ai: "De brand in het magazijn in Rotterdam veroorzaakte 888 euro schade aan het pand.", samenvatting: "De brandweer bluste het vuur in het magazijn in Rotterdam zonder gewonden.", punten: [] }] }),
      }),
    };
    const u: Usage = { neurons: 0, calls: 0, fails: 0, inTok: 0, outTok: 0, llm: { sleutel: "k", state: {} } };
    const afgekeurd = new Set<number>();
    const res = await summarize(ai, "m", [{ id: 1, cat: "nl", bronnen: ["NOS"], titels: ["Brand in magazijn Rotterdam"], tekst: "Bij de brand in het magazijn in Rotterdam raakten geen mensen gewond. De schade bedraagt 120 duizend euro en de brandweer bluste het vuur." }], u, afgekeurd);
    assert.equal(extCalls, 1, "herpoging via externe keten uitgevoerd");
    assert.equal(res.size, 0, "ook de herpoging met verzonnen cijfer 999 wordt afgekeurd");
    assert.equal(afgekeurd.has(1), true);
  } finally { globalThis.fetch = origFetch; }
});

// Regressietests #2512 (ronde 3: alle 5 reproduceerbare randgevallen uit codex-2 ronde 2)
await t("inconsistenteRichting negatief r2: uitgeschreven historische tijd en relatieve tijd (#2512)", () => {
  assert.equal(inconsistenteRichting("Festival stopt na twintig jaar", "Het festival startte twintig jaar geleden."), false);
  assert.equal(inconsistenteRichting("Rente stijgt vandaag sterk", "De rente daalt morgen weer."), false);
});

await t("controleerSom r2: entiteit-rangorde, uitgeschreven verzonnen bedrag en Engelse bron hallucinatie (#2512)", () => {
  const lijstBron = "De ranglijst van drukste stations van Nederland:\n1. Utrecht Centraal — 207.000 reizigers\n2. Amsterdam Centraal — 195.000 reizigers\n9. Haarlem — 41.000 reizigers";
  const foutEntiteitRang: SomIn = {
    kop: "Haarlem op tweede plaats drukste stations",
    ai: "Station Haarlem staat op de tweede plaats in de ranglijst van drukste stations van Nederland.",
    samenvatting: "Volgens de ranglijst verwerkt station Haarlem dagelijks tienduizenden reizigers in Nederland.",
    punten: [],
  };
  assert.equal(controleerSom(foutEntiteitRang, lijstBron).ok, false, "Haarlem (plek 9) op tweede plaats (Amsterdam) afgekeurd");

  const schadeBron = "Bij de brand in het magazijn in Rotterdam raakten geen mensen gewond. De schade bedraagt naar schatting 120 duizend euro en de brandweer bluste het vuur.";
  const uitgeschrevenFout: SomIn = {
    kop: "Brand in magazijn Rotterdam veroorzaakt grote schade",
    ai: "De brand in het magazijn in Rotterdam veroorzaakte negenhonderdduizend euro schade aan het gebouw.",
    samenvatting: "Niemand raakte gewond bij de brand in het magazijn in Rotterdam. De brandweer had het vuur snel onder controle.",
    punten: [],
  };
  assert.equal(controleerSom(uitgeschrevenFout, schadeBron).ok, false, "uitgeschreven negenhonderdduizend euro tegenover 120 duizend afgekeurd");

  const engBron = "Apple announced a new laptop model with faster processors and longer battery life for professional users starting next month.";
  const engHallucinatie: SomIn = {
    kop: "Studenten in Utrecht protesteren tegen hogere collegegelden",
    ai: "Honderden studenten verzamelen zich op het plein in Utrecht om te demonstreren tegen de verhoging van het collegegeld.",
    samenvatting: "De onderwijsbonden steunen de actie van de studenten tegen de plannen van het ministerie.",
    punten: [],
  };
  assert.equal(controleerSom(engHallucinatie, engBron).ok, false, "hallucinatie bij Engelse bron afgekeurd");
});

await t("bevatMetaZin r2: staat stil bij, Liveblog: en verzorgt een livestream (#2512)", () => {
  assert.equal(bevatMetaZin("Het artikel staat stil bij de gevolgen van het besluit."), true);
  assert.equal(bevatMetaZin("Liveblog: de verkiezingen in Nederland"), true);
  assert.equal(bevatMetaZin("NOS verzorgt een livestream van de toespraak."), true);
});

// Regressietests #2512 (ronde 4: randgevallen uit codex-2 ronde 3)
await t("inconsistenteRichting r3: verschillende gebeurtenissen met lidwoord 'Het' niet afgekeurd (#2512)", () => {
  assert.equal(inconsistenteRichting("Museum opent maandag in Haarlem", "Het festival stopt na tegenvallende bezoekersaantallen."), false);
});

await t("controleerSom r3: gedeeld kolomwoord 'reizigers' maskeert verkeerde entiteit niet; generieke Engelse vertaling wel ok (#2512)", () => {
  const lijstBron = "De ranglijst van drukste stations van Nederland:\n1. Utrecht Centraal — 207.000 reizigers\n2. Amsterdam Centraal — 195.000 reizigers\n9. Haarlem — 41.000 reizigers";
  const metReizigers: SomIn = {
    kop: "Station Haarlem verwerkt reizigers op tweede plaats",
    ai: "Station Haarlem staat op de tweede plaats met duizenden reizigers per dag in Nederland.",
    samenvatting: "Volgens de ranglijst verwerkt station Haarlem dagelijks veel reizigers in Nederland.",
    punten: [],
  };
  assert.equal(controleerSom(metReizigers, lijstBron).ok, false, "gedeeld woord 'reizigers' maskeert verkeerde entiteit Haarlem (plek 9) niet");

  const engGeneriek = "Heavy rain caused severe flooding across several coastal towns and local residents were evacuated overnight to emergency shelters.";
  const nlGeneriek: SomIn = {
    kop: "Hevige neerslag leidt tot overstromingen en evacuaties",
    ai: "Door hevige neerslag zijn straten ondergelopen en moesten bewoners vannacht naar noodopvang uitwijken.",
    samenvatting: "Meerdere kustplaatsen kampen met wateroverlast na langdurige buien. Hulpverleners vangen bewoners op.",
    punten: [],
  };
  assert.equal(controleerSom(nlGeneriek, engGeneriek).ok, true, "correcte Nederlandse vertaling zonder gedeelde Engelse woorden blijft goedgekeurd");
});

await t("somcheck: 'blijft open' tegenover 'gaat dicht' wordt afgekeurd (#2512)", () => {
  const bron = "Het museum gaat dicht na tegenvallende bezoekersaantallen en stijgende kosten in Haarlem.";
  const som = {
    punten: [],
    kop: "Museum blijft open in Haarlem",
    ai: "Het museum blijft open ondanks tegenvallende bezoekersaantallen en hogere kosten.",
    samenvatting: "Het museum in Haarlem blijft voorlopig geopend voor bezoekers ondanks de tegenvallende cijfers.",
  };
  for (const vorm of ["blijft open", "blijven open", "blijft geopend"]) {
    const variant = { ...som, kop: `Museum ${vorm} in Haarlem`, ai: som.ai.replace("blijft open", vorm) };
    assert.equal(controleerSom(variant, bron).ok, false, vorm);
    assert.equal(controleerSom(variant, bron.replace("gaat dicht", vorm)).ok, true, `terecht ${vorm}`);
  }
  assert.equal(inconsistenteRichting("Museum blijft open vandaag", "Museum gaat dicht morgen"), false);
});

await t("somcheck: 'nr. 1' met punt wordt niet gebroken bij zinsplitsing (#2512)", () => {
  const bron = "Drukte op stations volgens NS:\n1. Utrecht Centraal met 210.000 reizigers\n2. Amsterdam Centraal met 190.000 reizigers\n9. Station Haarlem met 42.000 reizigers";
  const som = {
    punten: [],
    kop: "Haarlem drukste station",
    ai: "Station Haarlem staat op nr. 1 volgens de nieuwste telling van NS.",
    samenvatting: "Uit cijfers van NS blijkt dat Station Haarlem op nr. 1 staat qua aantal reizigers.",
  };
  for (const afkorting of ["nr.", "no."]) {
    const variant = { ...som, ai: som.ai.replace("nr.", afkorting), samenvatting: som.samenvatting.replace("nr.", afkorting) };
    assert.equal(controleerSom(variant, bron).ok, false, afkorting);
    assert.equal(controleerSom({ ...variant, ai: variant.ai.replace("1", "9"), samenvatting: variant.samenvatting.replace("1", "9") }, bron).ok, true, `juiste rang ${afkorting}`);
  }
});

await t("somcheck: generieke Engelse bron blokkeert ongerelateerde samenvatting met verzonnen eigennamen (#2512)", () => {
  const bron = "Heavy rain caused flooding across several towns and disrupted local transport, officials said.";
  const hallucinatie = {
    punten: [],
    kop: "Ajax wint topper van PSV",
    ai: "Brian Brobbey maakte twee doelpunten voor Ajax tegen PSV in de eredivisie.",
    samenvatting: "Ajax heeft de thuiswedstrijd tegen PSV gewonnen door twee treffers van Brian Brobbey.",
  };
  assert.equal(controleerSom(hallucinatie, bron).ok, false);
});
