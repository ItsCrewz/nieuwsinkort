// Video bij artikelen (#1573): strenge onderwerpmatching en beide artikelpaden.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { videoScore, vindVideo } from "../src/artikelvideo";
import type { Item, Video } from "../src/types";

const T = 1798445000000, UUR = 36e5;
const item = (kop: string, ai = "", t = T): Item => ({ cat: "nl", kop, ai, samenvatting: "", punten: [], tijd: "", bronnen: [], t });
const film = (titel: string, id = "IWIHfyXCL7o", t = T + UUR): Video => ({ titel, ai: "", bron: "YouTube", href: `https://www.youtube.com/watch?v=${id}`, embed: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`, thumb: "", populariteit: "", tijd: "", t });

// Positief: zelfde gebeurtenis, onderscheidende gedeelde namen en woorden
{
  const a = item("Correspondent verwacht spannende uren na Amerikaanse aanval Cuba", "RTL-correspondent in Washington verwacht spannende uren na de aanval van Amerika op Cuba.");
  const v = film("Correspondent over aanval Amerika op Cuba | RTL Nieuws", "AAAAAAAAAAA");
  assert.ok(videoScore(a, v) >= 4);
  assert.equal(vindVideo(a, [film("Komt er een nieuwe Geer en Goor?", "BBBBBBBBBBB"), v])?.href, v.href);
  const b = item("Burgemeester Halsema sluit Dam af na demonstratie tegen kernenergie", "Amsterdamse burgemeester Halsema zegt dat de Dam wordt afgesloten door de demonstratie.");
  assert.ok(vindVideo(b, [film("Halsema sluit de Dam af bij demonstratie kernenergie")]));
}
// Positief (live data): werkwoordsvorm, synoniem VS/Amerika en generiek woord "correspondent"
{
  const kort = { ...film("Trump: ‘VS heeft Cuba aangevallen’", "IWIHfyXCL7o"), ai: "De Amerikaanse president Donald Trump zegt dat het Amerikaanse leger Cuba heeft aangevallen." };
  assert.equal(vindVideo(item("Trump zegt dat Amerikaans leger aanval op Cuba uitvoert", "President Donald Trump zegt dat het Amerikaanse leger een aanval op Cuba uitvoert."), [kort])?.href, kort.href, "aanval/aangevallen + Amerikaans/VS");
  // geen gedeelde handeling in de kop (vernietigt vs aangevallen): liever missen dan raden
  assert.equal(vindVideo(item("VS vernietigt militaire basis en scheepswerf op Cuba", "Het Amerikaanse leger heeft op Cuba een basis vernietigd, meldt president Donald Trump."), [kort]), null);
  // alleen "correspondent" + Cuba is te weinig; de beschrijving van de video kan het bewijs aanvullen
  const rtl = { ...film("Correspondent over aanval op Cuba | RTL Nieuws", "FFFFFFFFFFF"), ai: "De Amerikaanse president Donald Trump spreekt van een precisieaanval op Cuba." };
  assert.equal(vindVideo(item("Correspondent in Washington kijkt naar aanval op Cuba"), [rtl]), null, "correspondent is generiek");
  assert.ok(vindVideo(item("Trump meldt succesvolle precisieaanval van de VS op Cuba", "President Donald Trump zegt dat de VS Cuba heeft aangevallen."), [rtl]), "video.ai als aanvullend bewijs");
}
// Negatief: niets gedeeld, alleen een zwakke naam, of te ver uit elkaar in de tijd
{
  const trump = item("Trump bezoekt China voor handelsgesprekken", "Trump spreekt in Peking met de Chinese president over handel.");
  assert.equal(vindVideo(trump, [film("Trump: ‘VS heeft Cuba aangevallen’")]), null, "alleen Trump gedeeld");
  assert.equal(vindVideo(item("Man met steekwonden rijdt huis binnen"), [film("Komt er een nieuwe Geer en Goor?")]), null);
  assert.equal(vindVideo(item("Brand in loods in Zwolle", "Een grote brand in een loods in Zwolle."), [film("Brand in woning in Zwolle", "CCCCCCCCCCC")]), null, "alleen plaats + generiek woord");
  const a = item("Correspondent verwacht spannende uren na Amerikaanse aanval Cuba");
  assert.equal(vindVideo(a, [film("Correspondent over aanval Amerika op Cuba", "DDDDDDDDDDD", T + 40 * UUR)]), null, "buiten tijdvenster");
  assert.equal(vindVideo({ ...a, t: undefined }, [film("Correspondent over aanval Amerika op Cuba")]), null, "zonder tijd");
  assert.equal(vindVideo(a, [{ ...film("Correspondent over aanval Amerika op Cuba"), embed: "", href: "https://example.com/x.mp4" }]), null, "niet-YouTube");
  assert.equal(vindVideo(item("Correspondent verwacht uren na verkiezing in Peru"), [film("Correspondent over aanval Amerika op Cuba | RTL Nieuws", "GGGGGGGGGGG")]), null, "alleen generiek woord (correspondent) gedeeld");
  assert.equal(vindVideo(item("Amerikaanse aanval op Gaza", "De VS valt aan."), [film("Trump: ‘VS heeft Cuba aangevallen’", "HHHHHHHHHHH")]), null, "zelfde begrippen, andere plek");
  assert.equal(vindVideo(item("Verslaggever RTL Nieuws bij Ajax", "Verslaggever."), [film("Verslaggever RTL Nieuws bij PSV", "IIIIIIIIIII")]), null, "kanaalnamen en functietitels");
  assert.equal(vindVideo(a, undefined), null);
  assert.equal(vindVideo(a, [null as any, { titel: 5 } as any]), null);
  // andere gebeurtenis met dezelfde grote naam
  assert.equal(vindVideo(item("Verstappen wint in Monaco", "Max Verstappen won de race in Monaco."), [film("Verstappen kritisch na crash in Zandvoort")]), null);
}
// Negatief (review #1573): verschillende gebeurtenissen met dezelfde namen en plaats matchen niet
{
  const halsema = item("Burgemeester Halsema opent museum in Amsterdam", "Burgemeester Halsema opent vandaag het nieuwe museum in Amsterdam.");
  assert.equal(videoScore(halsema, film("Burgemeester Halsema sluit museum in Amsterdam na brand")), 0);
  assert.equal(vindVideo(halsema, [film("Burgemeester Halsema sluit museum in Amsterdam na brand")]), null);
  assert.ok(vindVideo(halsema, [film("Burgemeester Halsema opent nieuw museum in Amsterdam")]), "zelfde gebeurtenis blijft matchen");
  assert.equal(vindVideo(item("Ajax wint van Feyenoord in de Klassieker", "Ajax heeft Feyenoord verslagen."), [film("Ajax verliest van Feyenoord in de Klassieker")]), null);
  assert.equal(vindVideo(item("Gemeente Rotterdam sluit winkelcentrum na brand"), [film("Gemeente Rotterdam opent winkelcentrum na verbouwing")]), null);
  // BEGRIP te breed: "Verenigde" (Koninkrijk/Emiraten), "Trumps" en "aanvaller" is geen Amerika/aanval
  assert.equal(vindVideo(item("Verenigde Arabische Emiraten sluiten ambassade in Teheran"), [film("Verenigde Staten sluiten ambassade in Havana")]), null);
  assert.equal(vindVideo(item("Trumps vrouw bezoekt Parijs", "Trumps vrouw is in Parijs."), [film("Trumps beleid voor Cuba onder vuur")]), null);
}
// Alle weergavepaden van ArtikelDetail geven filmpjes door (App en Bewaard in Redactie)
for (const f of ["src/App.tsx", "src/redactie.tsx"]) assert.match(readFileSync(f, "utf8").replace(/\s+/g, " "), /<ArtikelDetail [^>]*filmpjes=\{(?:data\??\.artikelVideos)\}/, f);
console.log("artikelvideo: ok");
// Structurele gebeurteniseis (review 2): gedeelde namen/plaatsen volstaan niet, de handeling moet ook overeenkomen
{
  const geen = (kop: string, ai: string, titel: string) => assert.equal(vindVideo(item(kop, ai), [film(titel)]), null, `${kop} <=> ${titel}`);
  geen("Taylor Swift geeft concert in Londen", "", "Taylor Swift koopt woning in Londen");
  geen("Max Verstappen wint Grand Prix in Monaco", "", "Max Verstappen koopt appartement in Monaco");
  geen("Burgemeester Halsema opent museum in Amsterdam", "", "Burgemeester Halsema sluit museum in Amsterdam na brand");
  geen("Minister Rubio: Cubaanse droneprogramma bedreigt Amerikaanse veiligheid", "Rubio zegt dat Cuba drones heeft.", "Correspondent over aanval Amerika op Cuba | RTL Nieuws");
  geen("Trump waarschuwt voor wapens op Cuba", "", "Trump: ‘VS heeft Cuba aangevallen’");
  geen("Mark Rutte bezoekt fabriek in Eindhoven", "", "Mark Rutte sluit akkoord over fabriek in Eindhoven");
  geen("Koning Willem-Alexander opent tentoonstelling in Rotterdam", "", "Koning Willem-Alexander bezoekt ziekenhuis in Rotterdam");
  geen("Femke Bol breekt record op de 400 meter in Parijs", "", "Femke Bol trouwt in Parijs");
  geen("Ajax haalt nieuwe spits uit Brazilië", "", "Ajax speelt gelijk tegen PSV in Eindhoven");
  // zelfde gebeurtenis blijft matchen, ook met een gedeeld gebeurtenisbegrip of twee gewone woorden
  assert.ok(vindVideo(item("Taylor Swift geeft uitverkocht concert in Londen"), [film("Taylor Swift geeft uitverkocht concert in Londen: de beelden")]), "concert + uitverkocht + Swift + Londen");
  assert.ok(vindVideo(item("Trump meldt aanval op Cuba"), [film("Trump: ‘VS heeft Cuba aangevallen’")]), "gebeurtenisbegrip aanval");
  assert.ok(vindVideo(item("Verstappen wint Grand Prix van Monaco"), [film("Max Verstappen wint de Grand Prix in Monaco")]), "wint + grand + prix");
}
// Omgedraaide deelnemers zijn een ander verhaal, ook op dezelfde plaats
{
  assert.ok(vindVideo(item("Ajax verslaat Feyenoord in Rotterdam"), [film("Ajax verslaat Feyenoord in Rotterdam | NOS Sport")]));
  assert.equal(vindVideo(item("Ajax verslaat Feyenoord in Rotterdam"), [film("Feyenoord verslaat Ajax in Rotterdam")]), null);
  assert.equal(vindVideo(item("Rusland voert grote aanval op Oekraïne uit"), [film("Oekraïne voert grote aanval op Rusland uit")]), null);
  assert.equal(vindVideo(item("Nachtelijke aanval uit Rusland op Oekraïne"), [film("Nachtelijke aanval uit Oekraïne op Rusland")]), null);
  assert.ok(vindVideo(item("Nachtelijke aanval uit Rusland op Oekraïne"), [film("Nachtelijke aanval uit Rusland op Oekraïne")]));
  for (const kop of ["Vier jaar cel voor overval op juwelier in Haarlem", "Tbs voor overval op juwelier in Haarlem", "Vrijgesproken van overval op juwelier in Haarlem"]) {
    assert.ok(vindVideo(item(kop), [film(kop)]), kop);
    assert.equal(vindVideo(item(kop), [film(`${kop} | Piet J.`)]), null, `${kop}: naam`);
  }
}
// Strafzaken: geen naam in de videotitel die niet in de geanonimiseerde artikeltekst staat
{
  const om = { ...item("Celstraf geëist voor overval op juwelier in Haarlem", "Het OM eist celstraf tegen de verdachte van de overval op een juwelier in Haarlem."), bronnen: [{ site: "OM", href: "https://www.om.nl/actueel/x" }] };
  assert.ok(vindVideo(om, [film("Celstraf geëist voor overval op juwelier in Haarlem")]), "gewone titel blijft werken");
  for (const titel of ["Celstraf geëist voor overval Jansen op juwelier in Haarlem", "Jansen: celstraf geëist voor overval op juwelier in Haarlem", "Celstraf geëist voor overval op juwelier in Haarlem | Piet J."]) {
    assert.equal(vindVideo(om, [film(titel)]), null, titel);
    assert.equal(vindVideo({ ...om, bronnen: [] }, [film(titel)]), null, `zonder OM-bron: ${titel}`);
  }
}
