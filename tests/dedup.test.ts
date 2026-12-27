// Draai: npm run test  (bundelt met esbuild en draait met node)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dedupVideos, canonUrl, videoKeys, titleTokens } from "../src/dedup";

let n = 0;
const t = (name: string, fn: () => void | Promise<void>) => {
  const klaar = () => { n++; console.log("✓", name); };
  const resultaat = fn();
  if (resultaat instanceof Promise) return resultaat.then(klaar);
  klaar();
};

t("tracking-parameters weg", () => {
  assert.equal(canonUrl("https://www.youtube.com/shorts/abcdefghijk?si=XYZ&feature=share"), "youtube.com/shorts/abcdefghijk");
  assert.equal(canonUrl("https://twitter.com/NOS/status/123?s=20&t=abc"), "x.com/NOS/status/123?t=abc");
  assert.equal(canonUrl("https://www.instagram.com/reel/C0de123/?igsh=MWQ1&utm_source=ig_web"), "instagram.com/reel/C0de123");
});

t("zelfde YouTube-id in shorts/watch/embed/youtu.be", () => {
  const ids = ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?si=1", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"];
  for (const h of ids) assert.ok(videoKeys({ titel: "x", href: h, bron: "YouTube" }).includes("yt:dQw4w9WgXcQ"), h);
  const r = dedupVideos(ids.map((href, i) => ({ titel: `Titel ${i}`, href, bron: "YouTube" })));
  assert.equal(r.list.length, 1);
  assert.equal(r.removed, 3);
});

t("Instagram p/ en reel/ zelfde shortcode", () => {
  const r = dedupVideos([
    { titel: "Reel A", href: "https://www.instagram.com/reel/ABC123xyz/", bron: "Instagram", embed: "https://scontent.cdninstagram.com/v/t66/abc.mp4?oe=1" },
    { titel: "Andere titel", href: "https://instagram.com/p/ABC123xyz/?igsh=1", bron: "Instagram" },
  ]);
  assert.equal(r.list.length, 1);
});

t("bijna-gelijke titel zonder bewijs op twee platforms blijft staan", () => {
  const r = dedupVideos([
    { titel: "Brand in Haarlemse binnenstad: brandweer rukt groots uit #nieuws", href: "https://www.instagram.com/reel/QQQ111/", bron: "Instagram", embed: "https://x.cdninstagram.com/v.mp4?oe=1", populariteit: "120 likes" },
    { titel: "Brand in Haarlemse binnenstad, brandweer rukt groots uit | NH Nieuws", href: "https://www.youtube.com/shorts/aaaaaaaaaaa", bron: "YouTube", embed: "https://www.youtube.com/embed/aaaaaaaaaaa", populariteit: "5,1k views" },
  ]);
  assert.equal(r.list.length, 2);
});

t("verschillende filmpjes blijven", () => {
  const r = dedupVideos([
    { titel: "Kabinet presenteert plannen voor woningbouw in 2027", href: "https://youtu.be/aaaaaaaaaa1", bron: "YouTube" },
    { titel: "Ajax verliest van PSV in spannende topper", href: "https://youtu.be/aaaaaaaaaa2", bron: "YouTube" },
    { titel: "Kat", href: "https://v.redd.it/abc", bron: "Reddit" },
    { titel: "Kat", href: "https://v.redd.it/def", bron: "Reddit" }, // korte gelijke titel ≠ zelfde filmpje
  ]);
  assert.equal(r.list.length, 4);
});

t("filmpje dat al bij Dumpert staat valt uit Filmpjes", () => {
  const d = [{ titel: "Gozer valt van fiets", href: "https://www.dumpert.nl/item/100_abc", bron: "Dumpert" }];
  const r = dedupVideos([{ titel: "Iets", href: "https://dumpert.nl/item/100_abc?ref=x", bron: "Reddit" }, { titel: "Anders", href: "https://youtu.be/bbbbbbbbbbb", bron: "YouTube" }], d);
  assert.equal(r.list.length, 1);
  assert.equal(r.list[0].bron, "YouTube");
});

t("X-status en mp4-pad zonder query", () => {
  const r = dedupVideos([
    { titel: "a", href: "https://x.com/NOS/status/1850000000000000000", bron: "X" },
    { titel: "b", href: "https://twitter.com/NOS/status/1850000000000000000?s=46", bron: "X" },
    { titel: "c", href: "https://site/1", embed: "https://video.twimg.com/amplify_video/123/vid/720x1280/x.mp4?tag=14", bron: "X" },
    { titel: "d", href: "https://site/2", embed: "https://video.twimg.com/amplify_video/123/vid/720x1280/x.mp4?tag=16", bron: "X" },
  ]);
  assert.equal(r.list.length, 2);
});

t("titel-tokens: bron-achtervoegsel, hashtags, emoji weg", () => {
  assert.deepEqual(titleTokens("Storm raast over Nederland 🌪️ #storm | RTL Nieuws"), ["storm", "raast", "nederland"]);
});

const live46 = [
  {
    "titel": "Dit gebeurde donderdagmiddag.",
    "ai": "De man is na zijn aanhouding meegenomen naar het politiebureau en heeft meerdere bekeuringen gekregen. Inmiddels is hij weer op vrije…",
    "href": "https://www.instagram.com/reel/DfHS9x8D8uK/",
    "tijd": "10:49",
    "bron": "Instagram"
  },
  {
    "titel": "Agent tasert bezorger na verkeerd parkeren",
    "ai": "Dit gebeurde donderdagmiddag. De man is na zijn aanhouding meegenomen naar het politiebureau en heeft meerdere bekeuringen gekregen.…",
    "href": "https://www.youtube.com/shorts/pUO-QxCiapA",
    "tijd": "10:47",
    "bron": "YouTube"
  },
  {
    "titel": "De beelden van de mishandeling in Beverwijk vorig jaar verspreidden zich razendsnel via sociale media en…",
    "ai": "De beelden van de mishandeling in Beverwijk vorig jaar verspreidden zich razendsnel via sociale media en veroorzaakten veel onrust in de…",
    "href": "https://www.instagram.com/reel/DfG5Y2UgaiS/",
    "tijd": "07:06",
    "bron": "Instagram"
  },
  {
    "titel": "Twee jaar cel voor mishandeling",
    "ai": "De beelden van de mishandeling in Beverwijk vorig jaar verspreidden zich razendsnel via sociale media en veroorzaakten veel onrust in de…",
    "href": "https://www.youtube.com/shorts/rZ4yboa9LR0",
    "tijd": "07:06",
    "bron": "YouTube"
  },
  {
    "titel": "Het constructieve aanbod van JA21, SGP en BBB gaat niet alleen over het belastingplan, maar óók over de…",
    "ai": "Het constructieve aanbod van JA21, SGP en BBB gaat niet alleen over het belastingplan, maar óók over de begrotingen. We bieden steun in…",
    "href": "https://www.instagram.com/reel/DfHXUJCN3Dv/",
    "tijd": "11:27",
    "bron": "Instagram"
  },
  {
    "titel": "JA21, SGP en BBB over hun constructieve bod aan het kabinet",
    "ai": "Het constructieve aanbod van JA21, SGP en BBB gaat over het belastingplan én over de begrotingen. Logisch om daarom óók iets te vinden…",
    "href": "https://www.youtube.com/watch?v=zBjezjqlL-Y",
    "tijd": "11:03",
    "bron": "YouTube"
  },
  {
    "titel": "We moeten af van de stikstofnormen zodat vergunningen weer kunnen worden afgegeven en boeren hun werk…",
    "ai": "We moeten af van de stikstofnormen zodat vergunningen weer kunnen worden afgegeven en boeren hun werk kunnen blijven doen. FVD is de…",
    "href": "https://www.instagram.com/reel/DfHQru_NxMB/",
    "tijd": "10:30",
    "bron": "Instagram"
  },
  {
    "titel": "Voorzitter agractie sluit acties tegen stikstofplan niet uit",
    "ai": "Boeren in heel Nederland wachtten vrijdagochtend in spanning de aangepaste stikstofplannen van landbouwminister Jaimi van Essen af.…",
    "href": "https://www.youtube.com/shorts/DinaGEQUV_c",
    "tijd": "11:41",
    "bron": "YouTube"
  }
];
t("caption: echte dubbele shorts behouden de beste bron en ook", () => {
  for (const [a, b] of [[0, 1], [2, 3]]) {
    const r = dedupVideos([live46[a], live46[b]]);
    assert.equal(r.list.length, 1);
    assert.equal(r.list[0].href, live46[b].href);
    assert.deepEqual((r.list[0] as any).ook, [{ bron: "Instagram", href: live46[a].href }]);
  }
});
t("caption: verschillende video's over hetzelfde onderwerp blijven apart", () => {
  for (const [a, b] of [[4, 5], [6, 7]]) assert.equal(dedupVideos([live46[a], live46[b]]).list.length, 2);
  const basis = { bron: "YouTube", titel: "Eerste opname van een gebeurtenis", href: "https://youtu.be/aaaaaaaaaaa", tijd: "10:00", ai: "Bekijk hier de beelden van het laatste nieuws vandaag. De politie hield een verdachte aan." };
  const ander = { ...basis, titel: "Tweede opname van een gebeurtenis", href: "https://youtu.be/bbbbbbbbbbb", ai: "Bekijk hier de beelden van het laatste nieuws vandaag. De brandweer bluste een grote brand." };
  assert.equal(dedupVideos([basis, ander]).list.length, 2);
  assert.equal(dedupVideos([{ ...basis, ai: "Kijk mee 👀 #nieuws" }, { ...ander, ai: "Kijk mee #nieuws" }]).list.length, 2);
  assert.equal(dedupVideos([live46[0], { ...live46[1], tijd: "18:00" }]).list.length, 2);
  assert.equal(dedupVideos([live46[0], { ...live46[1], tijd: "" }]).list.length, 2);
  assert.equal(dedupVideos([{ ...live46[0], _pub: 100000000 }, { ...live46[1], _pub: 100000000 + 181 * 60000 }]).list.length, 2);
  assert.equal(dedupVideos([live46[0]], [live46[1]]).list.length, 0);
});

t("caption-cache: zelfde uitkomst bij herhaling en na wijziging van titel/ai (#404)", () => {
  const ai = "Bekijk hier de beelden van het laatste nieuws vandaag. De politie hield een verdachte aan in de binnenstad.";
  const a: any = { bron: "YouTube", titel: "Eerste opname", href: "https://youtu.be/aaaaaaaaaaa", tijd: "10:00", ai };
  const b: any = { bron: "TikTok", titel: "Tweede opname", href: "https://www.tiktok.com/@x/video/2", tijd: "10:05", ai };
  assert.equal(dedupVideos([a, b]).list.length, 1);
  assert.equal(dedupVideos([a, b]).list.length, 1);
  b.ai = "Totaal andere tekst over de brandweer die een grote brand bluste in het centrum van de stad vandaag.";
  assert.equal(dedupVideos([a, b]).list.length, 2);
  b.ai = ai;
  assert.equal(dedupVideos([a, b]).list.length, 1);
});

t("middernacht: kloktijden zonder datum worden cyclisch vergeleken (#986)", () => {
  const ai = "Bekijk hier de beelden van het laatste nieuws vandaag. De politie hield een verdachte aan in de binnenstad.";
  const a: any = { bron: "YouTube", titel: "Eerste opname", href: "https://youtu.be/aaaaaaaaaaa", tijd: "23:55", ai };
  const b: any = { bron: "TikTok", titel: "Tweede opname", href: "https://www.tiktok.com/@x/video/2", tijd: "00:05", ai };
  assert.equal(dedupVideos([a, b]).list.length, 1);
  assert.equal(dedupVideos([b, a]).list.length, 1);
  // Vergelijking met de andere lijst (Dumpert).
  assert.equal(dedupVideos([a], [b]).list.length, 0);
  // Grens van 180 minuten.
  assert.equal(dedupVideos([{ ...a, tijd: "23:00" }, { ...b, tijd: "02:00" }]).list.length, 1);
  assert.equal(dedupVideos([{ ...a, tijd: "22:00" }, { ...b, tijd: "02:00" }]).list.length, 2);
  // Ongeldige of ontbrekende tijd: beide blijven.
  assert.equal(dedupVideos([a, { ...b, tijd: "" }]).list.length, 2);
  // Zelfde tekst op opeenvolgende dagen (datum bekend): niet samenvoegen op kloktijd alleen.
  const dag = Date.UTC(2025, 9, 30, 22, 55);
  assert.equal(dedupVideos([{ ...a, _pub: dag }, { ...b, _pub: dag + 24 * 3600000 + 10 * 60000 }]).list.length, 2);
  assert.equal(dedupVideos([{ ...a, _pub: dag }], [{ ...b, _pub: dag + 24 * 3600000 + 10 * 60000 }]).list.length, 1);
  // Uitgever-regel rond middernacht.
  const u1: any = { bron: "YouTube", _kanaal: "NU.nl", titel: "Nieuw huisdier in China: baksteen met mos", ai: "Trend.", href: "https://www.youtube.com/shorts/ZfTXBuD7OMs", tijd: "23:55" };
  const u2: any = { bron: "Instagram", _k: "NU.nl", titel: "Nieuw huisdier in China", ai: "Trend.", href: "https://www.instagram.com/reel/DfJsBJUv__8/", tijd: "00:05" };
  assert.equal(dedupVideos([u1, u2]).list.length, 1);
  assert.equal(dedupVideos([u2, u1]).list.length, 1);
});

// #429: zelfde uitgever op YouTube én Instagram, titel verschilt maar caption staat in de beschrijving. Fixture nagebouwd uit Filmpjes van 31-10 (13:00 NL).
const P = (_: string, h: number, m: number) => Date.UTC(2025, 9, 31, h - 1, m);
const f429: any[] = [
  { bron: "YouTube", _kanaal: "NU.nl", titel: "Nieuw 'huisdier' in China: baksteen met mos", ai: "Een steen als 'huisdier'? Het is een trend op de socials in China.", href: "https://www.youtube.com/shorts/ZfTXBuD7OMs", embed: "https://www.youtube-nocookie.com/embed/ZfTXBuD7OMs", tijd: "09:05", _pub: P("", 9, 5) },
  { bron: "Instagram", _k: "NU.nl", titel: "Een steen als 'huisdier'?", ai: "Het is een trend op de socials in China.", href: "https://www.instagram.com/reel/DfJsBJUv__8/", embed: "https://x.cdninstagram.com/v.mp4?oe=1", tijd: "09:07", _pub: P("", 9, 7) },
  { bron: "YouTube", _kanaal: "NU.nl", titel: "Luke Littler wint niet van 20 'amateurs'", ai: "Darter Luke Littler verloor een exhibition van twintig amateurs.", href: "https://www.youtube.com/shorts/aaaaaaaaaaa", tijd: "08:00", _pub: P("", 8, 0) },
  { bron: "Instagram", _k: "NU.nl", titel: "Luke Littler wint niet van 20 amateurs", ai: "", href: "https://www.instagram.com/reel/LLL111/", tijd: "08:05", _pub: P("", 8, 5) },
  { bron: "YouTube", _kanaal: "NOS Stories", titel: "Waarom iedereen ineens kleine plantjes koopt", ai: "NOS Stories over de plantenhype.", href: "https://www.youtube.com/shorts/bbbbbbbbbbb", tijd: "07:00", _pub: P("", 7, 0) },
  { bron: "YouTube", _kanaal: "NOS Stories", titel: "Zo werkt een wachtlijst voor een huurwoning", ai: "NOS Stories over woningzoekenden.", href: "https://www.youtube.com/shorts/ccccccccccc", tijd: "07:30", _pub: P("", 7, 30) },
  { bron: "YouTube", _kanaal: "ESPN NL", titel: "Vanhoutte over de topper van zondag", ai: "Korte analyse.", href: "https://www.youtube.com/shorts/ddddddddddd", tijd: "10:00", _pub: P("", 10, 0), duur: 45 },
  { bron: "YouTube", _kanaal: "ESPN NL", titel: "ESPN Journaal: kampioenschapsstrijd en blessureleed", ai: "Met Vanhoutte over de topper van zondag en meer.", href: "https://www.youtube.com/watch?v=eeeeeeeeeee", tijd: "10:30", _pub: P("", 10, 30), duur: 900 },
  { bron: "Instagram", _k: "RTL Nieuws", titel: "Baksteen als huisdier gaat viraal", ai: "Trend in China.", href: "https://www.instagram.com/reel/RTL222/", embed: "https://x.cdninstagram.com/r.mp4?oe=1", tijd: "09:10", _pub: P("", 9, 10) },
];
t("platformdubbel per uitgever: NU.nl YouTube + Instagram wordt één kaart, YouTube met Instagram in ook", () => {
  const r = dedupVideos([f429[0], f429[1]]);
  assert.equal(r.list.length, 1);
  assert.equal(r.list[0].bron, "YouTube");
  assert.deepEqual((r.list[0] as any).ook, [{ bron: "Instagram", href: f429[1].href }]);
  assert.equal(dedupVideos([f429[1], f429[0]]).list[0].bron, "YouTube");
});
t("platformdubbel: andere filmpjes, andere uitgever, ander tijdvenster of onbekende uitgever blijven staan", () => {
  assert.equal(dedupVideos([f429[0], f429[2]]).list.length, 2); // NU.nl: huisdier vs Littler
  assert.equal(dedupVideos([f429[4], f429[5]]).list.length, 2); // twee NOS Stories
  assert.equal(dedupVideos([f429[6], f429[7]]).list.length, 2); // ESPN NL: short vs journaal
  assert.equal(dedupVideos([f429[6], { ...f429[7], bron: "Instagram", href: "https://www.instagram.com/reel/ESPN77/", _k: "ESPN NL", duur: 900 }]).list.length, 2); // IG-journaal: duur 900 vs 45
  assert.equal(dedupVideos([f429[6], { ...f429[7], bron: "Instagram", href: "https://www.instagram.com/reel/ESPN77/", _k: "ESPN NL", duur: 44 }]).list.length, 1); // zelfde duur: wél hetzelfde (beschrijving bevat de titel)
  assert.equal(dedupVideos([f429[6], f429[7]]).list.length, 2); // zelfde platform: nooit via deze regel
  assert.equal(dedupVideos([f429[0], f429[8]]).list.length, 2); // andere uitgever (RTL Nieuws)
  assert.equal(dedupVideos([f429[0], { ...f429[1], _pub: f429[1]._pub + 7 * 3600000 }]).list.length, 2); // > 6 uur
  const zonder = { ...f429[1] }; delete zonder._k;
  assert.equal(dedupVideos([f429[0], zonder]).list.length, 2); // uitgever onbekend
  assert.equal(dedupVideos([{ ...f429[0], duur: 20 }, { ...f429[1], duur: 60 }]).list.length, 2); // duur wijkt sterk af
  assert.equal(dedupVideos([{ ...f429[0], duur: 20 }, { ...f429[1], duur: 21 }]).list.length, 1);
});
t("platformdubbel op de hele Filmpjes-fixture: alleen echte dubbelen vallen weg (9 → 7: huisdier-paar en het al bestaande Littler-paar)", () => {
  const r = dedupVideos(f429);
  assert.equal(r.list.length, 7);
  assert.equal(r.removed, 2);
  assert.deepEqual(f429.filter((v) => !r.list.some((x) => x.href === v.href)).map((v) => v.href), [f429[1].href, f429[3].href]);
  assert.equal(r.list.find((v) => v.href === f429[0].href)!.ook!.length, 1);
});

t("platformdubbel op de echte Filmpjes van 31-10 (29): alleen het NU.nl-Instagram-item valt weg (29 → 28)", () => {
  const live: any[] = JSON.parse(readFileSync("tests/fixtures/filmpjes-live-31-10.json", "utf8")).filmpjes;
  assert.equal(live.length, 29);
  // data.json bevat geen `_k` voor Instagram; in de Worker staat het account er bij het ontdubbelen wél (igVideo → `_k`).
  const metUitgever = live.map((v) => (v.href.includes("DfJsBJUv__8") ? { ...v, _k: "NU.nl" } : v));
  const r = dedupVideos(metUitgever);
  assert.equal(r.list.length, 28);
  assert.deepEqual(live.filter((v) => !r.list.some((x) => x.href === v.href)).map((v) => v.href), ["https://www.instagram.com/reel/DfJsBJUv__8/"]);
  const yt = r.list.find((v) => v.href.endsWith("ZfTXBuD7OMs"))!;
  assert.deepEqual(yt.ook, [{ bron: "Instagram", href: "https://www.instagram.com/reel/DfJsBJUv__8/" }]);
  // Zonder bekende uitgever blijft het zoals voorheen: niets valt weg.
  assert.equal(dedupVideos(live).list.length, 29);
  // Zelfs als alle Instagram-items aan NU.nl hangen, vallen er geen andere filmpjes weg.
  assert.equal(dedupVideos(live.map((v) => (v.bron === "Instagram" ? { ...v, _k: "NU.nl" } : v))).list.length, 28);
});

console.log(`\n${n} tests geslaagd`);

// ---- samengevoegd uit tests/regressie/1222-dedup-brugmatch.test.ts (eigen scope) ----
{
// #1222: een zwakke tekstmatch (titel/caption/uitgever) voegt nooit twee aantoonbaar verschillende video's samen via een brug.



let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log("✓", name); };
const TITEL = "Brand in Haarlemse binnenstad: brandweer rukt groots uit na melding van omwonenden";
const yt = (id: string, titel = TITEL) => ({ titel, href: `https://www.youtube.com/watch?v=${id}`, bron: "YouTube" });

t("A–B en B–C tekstmatch, A en C verschillende yt-id's: beide blijven", () => {
  const B = { titel: TITEL, href: "https://example.org/nieuws/brand", bron: "Web" };
  const r = dedupVideos([yt("aaaaaaaaaaa"), B, yt("ccccccccccc")]);
  assert.equal(r.list.filter((v) => v.href.includes("aaaaaaaaaaa") || v.href.includes("ccccccccccc")).length, 2);
});

t("kopieën met dezelfde id blijven samen en houden ook", () => {
  const r = dedupVideos([yt("aaaaaaaaaaa"), { ...yt("aaaaaaaaaaa"), href: "https://youtu.be/aaaaaaaaaaa", bron: "Kopie" }]);
  assert.equal(r.list.length, 1);
  assert.equal((r.list[0] as { ook?: unknown[] }).ook?.length, 1);
});

t("YouTube ↔ Instagram van dezelfde uitgever blijft samen", () => {
  const r = dedupVideos([
    { titel: "Een steen als huisdier in huis", href: "https://www.youtube.com/watch?v=aaaaaaaaaaa", embed: "https://www.youtube.com/embed/aaaaaaaaaaa", bron: "YouTube", _k: "NU.nl", tijd: "10:00", ai: "Een steen als huisdier in huis, vertelt een vrouw." },
    { titel: "Een steen als huisdier in huis", href: "https://www.instagram.com/reel/ABC12345/", bron: "Instagram", _k: "nu.nl", tijd: "10:05" },
  ]);
  assert.equal(r.list.length, 1);
});

t("against: andere dp-id met gelijke titel blokkeert niet, zelfde id wel en alleen titel niet", () => {
  const dp = (id: string) => ({ titel: TITEL, href: `https://www.dumpert.nl/item/${id}`, bron: "Dumpert" });
  assert.equal(dedupVideos([{ ...yt("aaaaaaaaaaa"), href: "https://www.dumpert.nl/item/1111-x" }], [dp("2222-y")]).list.length, 1);
  assert.equal(dedupVideos([{ ...yt("aaaaaaaaaaa"), href: "https://www.dumpert.nl/item/1111-x" }], [dp("1111-x")]).list.length, 0);
  assert.equal(dedupVideos([yt("aaaaaaaaaaa")], [dp("2222-y")]).list.length, 1);
});
console.log(`${n} tests`);
}

// ---- samengevoegd uit tests/regressie/845-gelijke-videotitel.test.ts (eigen scope) ----
{
// Terugkerende rubriek op twee verschillende videohosts; geen gedeelde identiteit of beschrijving.
const a = { titel: "Het laatste nieuws van vandaag", bron: "Een", href: "https://video-a.example/1", tijd: "08:00" };
const b = { titel: "Het laatste nieuws van vandaag", bron: "Twee", href: "https://video-b.example/2", tijd: "16:00" };
const c = { ...b, titel: "Het laatste nieuws van vandaag in beeld" };
assert.equal(dedupVideos([a, b]).list.length, 2);
assert.equal(dedupVideos([a, c]).list.length, 2);
assert.equal(dedupVideos([a], [b]).list.length, 1);
assert.equal(dedupVideos([a], [c]).list.length, 1);
const zelfde = { ...b, href: a.href };
assert.equal(dedupVideos([a, zelfde]).list.length, 1);
assert.equal(dedupVideos([a], [zelfde]).list.length, 0);
}
