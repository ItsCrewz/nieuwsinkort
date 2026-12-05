// Beweging (#536): de enige reduced-motion-check, animeer/metOvergang en de CSS-tokens. Draai: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHash } from "../src/route";
import { DUUR, animeer, kanOvergang, metOvergang, rustig, scrollGedrag } from "../src/beweging";

let n = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log("✓", name); };

type G = Record<string, unknown>;
const g = globalThis as unknown as G;
const zetWindow = (matchMedia: unknown) => { g.window = { matchMedia }; };
const mq = (reduce: boolean) => (q: string) => ({ matches: reduce && q.includes("prefers-reduced-motion") });
const css = readFileSync("src/index.css", "utf8");
// Transities/animaties/keyframes staan in het uitgestelde bestand (css-kritiek); layout, intro (kaart-in) en reduced motion in index.css.
const uitgesteld = readFileSync("src/uitgesteld.css", "utf8");
const alles = css + "\n" + uitgesteld;

await t("rustig/scrollGedrag volgen prefers-reduced-motion", () => {
  zetWindow(mq(true));
  assert.equal(rustig(), true);
  assert.equal(scrollGedrag(), "auto");
  zetWindow(mq(false));
  assert.equal(rustig(), false);
  assert.equal(scrollGedrag(), "smooth");
});

await t("rustig zonder window.matchMedia (en zonder window) is false", () => {
  zetWindow(undefined);
  assert.equal(rustig(), false);
  delete g.window;
  assert.equal(rustig(), false);
});

await t("animeer: no-op bij reduced motion, zonder el.animate en in een verborgen tab", () => {
  let aanroepen = 0;
  const el = { animate: () => { aanroepen++; return { cancel() {}, addEventListener() {} }; } } as unknown as Element;
  g.document = { hidden: false };
  zetWindow(mq(true));
  assert.equal(animeer(el, [{ opacity: 0 }, { opacity: 1 }]), null);
  zetWindow(mq(false));
  assert.equal(animeer({} as Element, [{ opacity: 0 }]), null);
  g.document = { hidden: true };
  assert.equal(animeer(el, [{ opacity: 0 }]), null);
  assert.equal(aanroepen, 0);
});

await t("animeer: annuleert een lopende animatie op hetzelfde element en gebruikt DUUR[3]", () => {
  zetWindow(mq(false));
  g.document = { hidden: false };
  const gemaakt: { cancelled: boolean; opt: KeyframeAnimationOptions }[] = [];
  const el = { animate: (_f: unknown, opt: KeyframeAnimationOptions) => { const a = { cancelled: false, opt, cancel() { this.cancelled = true; }, addEventListener() {} }; gemaakt.push(a); return a; } } as unknown as Element;
  animeer(el, [{ opacity: 0 }, { opacity: 1 }]);
  animeer(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 99 });
  assert.equal(gemaakt[0].cancelled, true);
  assert.equal(gemaakt[1].cancelled, false);
  assert.equal(gemaakt[0].opt.duration, DUUR[3]);
  assert.equal(gemaakt[1].opt.duration, 99);
});

await t("animeer: een geweigerde el.animate gooit niet en geeft null; een gewone wissel erna werkt (#1454)", () => {
  zetWindow(mq(false));
  g.document = { hidden: false };
  let pogingen = 0;
  let opt: KeyframeAnimationOptions | undefined;
  const el = { animate: () => { pogingen++; throw new DOMException("geweigerd", "NotSupportedError"); } } as unknown as { animate: unknown };
  assert.doesNotThrow(() => assert.equal(animeer(el as unknown as Element, [{ opacity: 0 }, { opacity: 1 }]), null));
  assert.equal(pogingen, 1);
  // Hetzelfde element, nu met werkende animate: er blijft geen restant van de mislukte poging hangen.
  el.animate = (_f: unknown, o: KeyframeAnimationOptions) => { opt = o; return { cancel() {}, addEventListener() {} }; };
  const a = animeer(el as unknown as Element, [{ opacity: 0 }, { opacity: 1 }]);
  assert.notEqual(a, null);
  assert.equal(opt?.duration, DUUR[3]);
});

await t("animeer: een weigerende cancel of addEventListener onderbreekt de wissel niet (#1454)", () => {
  zetWindow(mq(false));
  g.document = { hidden: false };
  let tweede = 0;
  const el = { animate: () => ({ cancel() { throw new Error("cancel geweigerd"); }, addEventListener() {} }) } as unknown as Element;
  assert.notEqual(animeer(el, [{ opacity: 0 }]), null);
  assert.doesNotThrow(() => animeer(el, [{ opacity: 0 }])); // lopende cancel gooit
  const luistert = { animate: () => ({ cancel() { tweede++; }, addEventListener() { throw new Error("geen events"); } }) } as unknown as Element;
  assert.doesNotThrow(() => assert.equal(animeer(luistert, [{ opacity: 0 }]), null));
  assert.equal(tweede, 1); // half gestarte animatie wordt opgeruimd zodat de inhoud zichtbaar blijft
});

await t("animeer: reduced motion blijft zonder animate-aanroep, ook als animate zou gooien (#1454)", () => {
  zetWindow(mq(true));
  g.document = { hidden: false };
  let pogingen = 0;
  const el = { animate: () => { pogingen++; throw new Error("nee"); } } as unknown as Element;
  assert.equal(animeer(el, [{ opacity: 0 }]), null);
  assert.equal(pogingen, 0);
});

await t("kanOvergang: alleen artikel openen en sluiten met beschikbare API", () => {
  const lijst = parseHash("#/");
  const artikel = parseHash("#/bericht/test");
  const doc: G = { hidden: false, startViewTransition() {} };
  g.document = doc;
  zetWindow(mq(false));
  assert.equal(kanOvergang(lijst, artikel), true);
  assert.equal(kanOvergang(artikel, lijst), true);
  assert.equal(kanOvergang(null, artikel), false);
  assert.equal(kanOvergang(lijst, parseHash("#/tech")), false);
  for (const hash of ["#/filmpjes", "#/filmpjes/video", "#/dumpert", "#/dumpert/video"]) {
    assert.equal(kanOvergang(parseHash(hash), artikel), false);
    assert.equal(kanOvergang(artikel, parseHash(hash)), false);
  }
  assert.equal(kanOvergang(artikel, lijst, true), false);
  zetWindow(mq(true));
  assert.equal(kanOvergang(lijst, artikel), false);
  zetWindow(mq(false));
  delete doc.startViewTransition;
  assert.equal(kanOvergang(lijst, artikel), false);
});

await t("metOvergang: met startViewTransition, zonder, en bij reduced motion", async () => {
  const log: string[] = [];
  const dataset: Record<string, string> = {};
  const doc: G = { hidden: false, documentElement: { dataset } };
  g.document = doc;
  zetWindow(mq(false));
  doc.startViewTransition = (cb: () => void) => { log.push("vt:" + dataset.overgang); cb(); return { finished: Promise.resolve() }; };
  await metOvergang(() => { log.push("update"); }, "open");
  assert.deepEqual(log, ["vt:open", "update"]);
  assert.equal(dataset.overgang, undefined);
  log.length = 0;
  await metOvergang(() => { log.push("update"); }, "thema");
  assert.deepEqual(log, ["vt:thema", "update"]);
  assert.equal(dataset.overgang, undefined);
  log.length = 0;
  delete doc.startViewTransition;
  await metOvergang(() => { log.push("update"); });
  assert.deepEqual(log, ["update"]);
  log.length = 0;
  doc.startViewTransition = () => { log.push("vt"); return { finished: Promise.resolve() }; };
  zetWindow(mq(true));
  await metOvergang(() => { log.push("update"); });
  assert.deepEqual(log, ["update"]);
});

await t("micro-interacties (#539): geen width-transitie in dots, hover alleen binnen (hover:hover), één :active-schaal", () => {
  assert.ok(!/\.bl-dots[^{]*\{[^}]*transition:[^}]*width/.test(alles));
  assert.ok(/\.bl-dots span\{[^}]*width:16px[^}]*scaleX\(\.375\)/.test(css));
  for (const k of [".btn", ".iconbtn", ".srcbtn", ".chip", ".textbtn", ".f-btn", ".nf-btn", ".back"]) assert.ok(!new RegExp(`(^|\\n)\\${k}:hover`).test(css), `${k}:hover moet binnen (hover:hover)`);
  assert.ok(/\.btn:active,[^{]*\{transform:scale\(\.97\)/.test(uitgesteld));
  assert.ok(!/:active\{transform:scale\(\.(98|96|94|92)\)/.test(alles));
});

await t("CSS-tokens --dur-1..4 zijn gelijk aan DUUR", () => {
  for (const k of [1, 2, 3, 4] as const) {
    const m = css.match(new RegExp(`--dur-${k}:(\\d+)ms`));
    assert.ok(m, `--dur-${k} ontbreekt`);
    assert.equal(Number(m![1]), DUUR[k]);
  }
});

await t("reduced motion is één centraal blok voor het hele document", () => {
  const blokken = css.match(/@media \(prefers-reduced-motion:reduce\)/g) ?? [];
  assert.equal(blokken.length, 1);
  const blok = css.slice(css.indexOf("@media (prefers-reduced-motion:reduce)"));
  const einde = blok.slice(0, blok.indexOf("\n}\n"));
  assert.match(einde, /\*,\*::before,\*::after\{[^}]*animation-duration:\.01ms !important/);
  assert.match(einde, /transition-duration:\.01ms !important/);
  assert.match(einde, /animation-iteration-count:1 !important/);
  assert.match(einde, /scroll-behavior:auto !important/);
  assert.doesNotMatch(einde, /\.app/);
  // View-transition-pseudo's bestaan alleen in het uitgestelde bestand; daar ook de uitzetting bij reduced motion
  assert.match(uitgesteld.slice(uitgesteld.indexOf("@media (prefers-reduced-motion:reduce)")), /::view-transition-old\(\*\)[^}]*animation:none !important/);
});

await t("kaart-entree: alleen opacity/transform, nooit op .nc-head of de kaart zelf", () => {
  const kf = css.match(/@keyframes kaart-in\{([^\n]*)\}\n/)![1];
  assert.doesNotMatch(kf, /(height|width|top|left|margin|padding)/);
  assert.match(css, /\.nc\.wacht \.nc-body > \*\{opacity:0\}/);
  assert.doesNotMatch(css, /nc-head[^{]*\{[^}]*kaart-in/);
  assert.doesNotMatch(css, /\.nc:not\(\.seen\)/);
});

await t("er is maar één prefers-reduced-motion-check in de JS-bronnen", () => {
  const bronnen = ["App.tsx", "feed.tsx", "sheet.tsx", "terugvegen.ts", "beelden.tsx", "filters-blad.tsx", "beweging.ts"];
  const treffers = bronnen.filter((f) => readFileSync(`src/${f}`, "utf8").includes("prefers-reduced-motion"));
  assert.deepEqual(treffers, ["beweging.ts"]);
});

console.log(`\n${n} tests OK`);

await t("rubriekwissel/shimmer (#538): richting, keyframes alleen transform, 300ms vertraging, reduced motion statisch", async () => {
  const { wisselRichting } = await import("../src/tabs");
  assert.equal(wisselRichting("alles", "nl"), 1);
  assert.equal(wisselRichting("dumpert", "filmpjes"), -1);
  assert.equal(wisselRichting("nl", "nl"), 0);
  const kf = /@keyframes glans\{([^@]*?\}?)\}\n/.exec(uitgesteld)![1];
  assert.match(kf, /transform/);
  assert.doesNotMatch(kf, /opacity|left|width|margin/);
  assert.match(alles, /\.skel::after[^{]*\{[^}]*animation:glans 1\.4s var\(--ease-standaard\) 300ms infinite/);
  assert.match(alles, /\.skel::after,\.d-meer-laden span::after\{display:none\}/);
  assert.doesNotMatch(alles, /animation:pulse|animation:ml /);
  assert.match(alles, /\.seg-ind\{[^}]*transition:transform var\(--dur-3\) var\(--ease-in\)/);
});

// Bewaking (#535): geen animatie of scroll omzeilt de centrale helper. Bronscan, geen browser nodig.
const { readdirSync } = await import("node:fs");
const brontekst = readdirSync("src").filter((f) => /\.(ts|tsx)$/.test(f)).map((f) => [f, readFileSync(`src/${f}`, "utf8")] as const);
const zonderBeweging = brontekst.filter(([f]) => f !== "beweging.ts");

const zonderCommentaar = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const tel = (s: string, re: RegExp) => (zonderCommentaar(s).match(re) ?? []).length;

await t("bewaking: rechtstreekse .animate( alleen in de voortgangsbalk feed-bar.ts, daar precies één (aantal per bestand)", () => {
  // Enige benoemde plek: de voortgangsbalk. Die animeert alleen als reduced motion uit staat (rustig(), besluit Dev Lead);
  // bij reduced motion is de balk statisch (gedrag getest in tests/feed-bar.test.ts). Begrensd: één aanroep, lineair, alleen transform.
  const aantallen: Record<string, number> = {};
  for (const [f, s] of zonderBeweging) { const n = tel(s, /\.animate\(/g); if (n) aantallen[f] = n; }
  assert.deepEqual(aantallen, { "feed-bar.ts": 1 }, "nieuwe of extra WAAPI-aanroepen horen via animeer() uit src/beweging.ts te lopen");
  const bar = zonderCommentaar(readFileSync("src/feed-bar.ts", "utf8"));
  const aanroep = bar.slice(bar.indexOf(".animate(")).match(/\.animate\(\[([^\]]*)\],\s*\{([^}]*)\}/);
  assert.ok(aanroep, "vorm van de voortgangsbalk-animatie gewijzigd");
  const [, frames, opties] = aanroep!;
  const eigenschappen = [...frames.matchAll(/(\w+)\s*:/g)].map((m) => m[1]);
  assert.ok(eigenschappen.length > 0 && eigenschappen.every((e) => e === "transform"), `alleen transform in de frames, gevonden: ${eigenschappen}`);
  assert.match(opties, /easing:\s*"linear"/);
  // De animatie staat achter rustig(): bij reduced motion mag de balk niet animeren.
  assert.match(bar, /import \{[^}]*\brustig\b[^}]*\} from "\.\/beweging"/, "feed-bar.ts importeert rustig niet");
  assert.match(bar.slice(0, bar.indexOf(".animate(")), /\brustig\(\)/, "rustig() hoort vóór de animate-aanroep te staan");
});

await t("bewaking: JS-gestuurde CSS-beweging (inline transition/animation) loopt via rustig() of valt onder het CSS reduced-motion-blok", () => {
  // Toegestaan per bestand, met het aantal toekenningen; nieuwe plekken moeten hier bewust bij.
  const toegestaan: Record<string, number> = { "app-tabs.tsx": 2, "terugvegen.ts": 2 }; // FLIP van de tabindicator, veeggebaar
  const re = /\.style\.(?:transition|animation\w*)\s*=|setProperty\(\s*["'`](?:transition|animation)|style\.cssText[^;\n]*(?:transition|animation)/g;
  const aantallen: Record<string, number> = {};
  for (const [f, s] of zonderBeweging) { const n = tel(s, re); if (n) aantallen[f] = n; }
  assert.deepEqual(aantallen, toegestaan, "nieuwe inline transition/animation: gebruik animeer()/metOvergang() of een CSS-klasse");
  // Elk toegestaan bestand importeert rustig uit beweging en gebruikt het ook (FLIP/veeg slaat dan de beweging over) ...
  for (const f of Object.keys(toegestaan)) {
    const s = readFileSync(`src/${f}`, "utf8");
    assert.match(s, /import \{[^}]*\brustig\b[^}]*\} from "\.\/beweging"/, `${f} importeert rustig niet`);
    assert.ok(tel(s, /\brustig\(\)/g) >= 1, `${f} gebruikt rustig() niet`);
  }
  // ... en het centrale blok dwingt inline transities toch naar .01ms (!important wint van inline stijl).
  const blok = css.slice(css.indexOf("@media (prefers-reduced-motion:reduce)"));
  assert.match(blok.slice(0, blok.indexOf("\n}\n")), /transition-duration:\.01ms !important/);
  // Geen inline animation-eigenschappen en geen setProperty op beweging in de bronnen: de lijst hierboven telt alleen transition.
  assert.equal(Object.keys(aantallen).filter((f) => tel(readFileSync(`src/${f}`, "utf8"), /\.style\.animation\w*\s*=/g) > 0).length, 0);
});

await t("bewaking: reduced-motion-tokens in :root blijven bestaan en minimaal (alleen duur/afstand naar nul)", () => {
  const blok = css.slice(css.indexOf("@media (prefers-reduced-motion:reduce)"));
  const root = /:root\{([^}]*)\}/.exec(blok.slice(0, blok.indexOf("\n}\n")));
  assert.ok(root, ":root-override in het reduced-motion-blok ontbreekt");
  const tokens = Object.fromEntries([...root![1].matchAll(/(--[\w-]+):([^;]+)/g)].map((m) => [m[1], m[2].trim()]));
  assert.deepEqual(tokens, {
    "--dur-1": ".01ms", "--dur-2": ".01ms", "--dur-3": ".01ms", "--dur-4": ".01ms",
    "--stap": "0ms", "--schuif": "0px", "--f": ".01ms", "--bs": ".01ms", "--pg": ".01ms",
  });
});

await t("bewaking: startViewTransition wordt alleen in beweging.ts aangeroepen", () => {
  const treffers = zonderBeweging.filter(([, s]) => /startViewTransition/.test(s)).map(([f]) => f);
  assert.deepEqual(treffers, []);
});

await t("bewaking: scrolls met behavior gebruiken scrollGedrag(), nergens een letterlijke smooth", () => {
  for (const [f, s] of brontekst) {
    assert.doesNotMatch(s.replace(/\/\/.*$/gm, ""), /behavior:\s*["'`]smooth/, `${f}: letterlijke smooth-scroll`);
    for (const m of s.matchAll(/(?:scrollTo|scrollBy|scrollIntoView)\(\{[^}]*behavior:\s*([^,}]+)/g)) {
      assert.equal(m[1].trim(), "scrollGedrag()", `${f}: behavior moet scrollGedrag() zijn`);
    }
    if (f !== "beweging.ts" && /scrollGedrag\(\)/.test(s)) assert.match(s, /import \{[^}]*scrollGedrag[^}]*\} from "\.\/beweging"/, `${f} importeert scrollGedrag niet uit beweging`);
  }
});

await t("bewaking: geen JS-bron buiten beweging.ts leest prefers-reduced-motion zelf", () => {
  const treffers = zonderBeweging.filter(([, s]) => /reduced-motion/.test(s)).map(([f]) => f);
  assert.deepEqual(treffers, []);
  assert.doesNotMatch(readFileSync("index.html", "utf8"), /prefers-reduced-motion/);
});

await t("bewaking: CSS zet nergens smooth scroll aan en kent geen no-preference-uitzondering", () => {
  assert.doesNotMatch(alles, /scroll-behavior:\s*smooth/);
  assert.equal((uitgesteld.match(/@media \(prefers-reduced-motion:reduce\)/g) ?? []).length, 1);
  assert.doesNotMatch(alles, /prefers-reduced-motion:\s*no-preference/);
});

await t("bewaking: !important op animatie/transitie zet beweging alleen uit (reduced motion, print), nooit aan", () => {
  assert.ok((alles.match(/@keyframes /g) ?? []).length > 0);
  const treffers = [...alles.matchAll(/(?:animation|transition)(?:-duration|-delay|-iteration-count)?:\s*([^;}]*?)\s*!important/g)].map((m) => m[1]);
  assert.ok(treffers.length > 0);
  for (const w of treffers) assert.match(w, /^(none|\.01ms|0s|1)$/, `!important animatie die beweging aanzet: ${w}`);
});
