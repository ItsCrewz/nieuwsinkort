// #564 punt 6: soortVan/JOURNAAL_RE staan op één plek (src/soort.ts); frontend en Worker geven op dezelfde fixtures hetzelfde antwoord.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JOURNAAL_RE, soortVan as gedeeld } from "../src/soort";
import { soortVan as frontend } from "../src/videosoort";
import { soortVan as worker } from "../worker/src/videos";

type F = { titel?: string; href?: string; embed?: string; bron?: string; soort?: string };
const fixtures: [string, F, "short" | "journaal"][] = [
  ["expliciete soort short wint van titel", { soort: "short", titel: "NOS Journaal" }, "short"],
  ["expliciete soort journaal wint van shorts-link", { soort: "journaal", href: "https://youtube.com/shorts/abcdefghijk" }, "journaal"],
  ["onbekende soort wordt genegeerd", { soort: "anders", titel: "Kort clipje" }, "short"],
  ["titel journaal", { titel: "NOS Journaal 20:00" }, "journaal"],
  ["titel hoofdletterongevoelig", { titel: "RTL NIEUWS 19.30" }, "journaal"],
  ["titel nieuwsuitzending", { titel: "Nieuwsuitzending van vanavond" }, "journaal"],
  ["titel 'uitzending' als los woord", { titel: "Hele uitzending terugkijken" }, "journaal"],
  ["titel 'uitzendingen' is geen los woord", { titel: "Uitzendingen vallen uit" }, "short"],
  ["titel 20:00 uur", { titel: "Het nieuws van 20:00 uur" }, "journaal"],
  ["titel 12:00 uur is geen journaaltijd", { titel: "Om 12:00 uur klaar" }, "short"],
  ["titel nieuws van vandaag", { titel: "Nieuws van vandaag" }, "journaal"],
  ["titelregel wint van shorts-link", { titel: "Journaal", href: "https://youtube.com/shorts/abcdefghijk" }, "journaal"],
  ["youtube shorts-link", { titel: "Clip", href: "https://youtube.com/shorts/abcdefghijk" }, "short"],
  ["youtube watch-link", { titel: "Clip", href: "https://www.youtube.com/watch?v=abcdefghijk" }, "journaal"],
  ["youtube embed in embed-veld", { titel: "Clip", embed: "https://www.youtube-nocookie.com/embed/abcdefghijk" }, "journaal"],
  ["youtu.be-link", { titel: "Clip", href: "https://youtu.be/abcdefghijk" }, "journaal"],
  ["youtube live-link", { titel: "Clip", href: "https://youtube.com/live/abcdefghijk" }, "journaal"],
  ["dumpert via youtube-link blijft short", { titel: "Clip", href: "https://youtube.com/watch?v=abcdefghijk", bron: "Dumpert" }, "short"],
  ["dumpert-bron hoofdletterongevoelig", { titel: "Clip", href: "https://youtu.be/abcdefghijk", bron: "DUMPERT.nl" }, "short"],
  ["instagram", { titel: "Reel", href: "https://instagram.com/reel/ABC", bron: "Instagram" }, "short"],
  ["x", { titel: "Post", href: "https://x.com/a/status/1", bron: "X" }, "short"],
  ["leeg object", {}, "short"],
];
let n = 0;
for (const [naam, f, verwacht] of fixtures) {
  assert.equal(gedeeld(f), verwacht, `gedeeld: ${naam}`);
  assert.equal(worker(f), verwacht, `worker: ${naam}`);
  assert.equal(frontend(f as never), verwacht, `frontend: ${naam}`);
  n++;
}
console.log(`✓ soort: ${n} fixtures, frontend, Worker en gedeelde module gelijk`);

// Zelfde functie, niet drie kopieën.
assert.equal(frontend, gedeeld);
assert.equal(worker, gedeeld);
console.log("✓ soort: frontend en Worker gebruiken dezelfde soortVan");

// Het patroon zelf blijft letterlijk gelijk aan het patroon in de Python-pipeline (filmpjes.py).
assert.equal(JOURNAAL_RE.flags, "i");
const py = readFileSync("scripts/pipeline/filmpjes.py", "utf8");
assert.match(py, /src\/soort\.ts/, "filmpjes.py verwijst naar src/soort.ts");
for (const stuk of ["journaal", "nieuwsuitzending", "\\buitzending\\b", "bulletin", "nieuwsoverzicht", "het nieuws van", "nieuws van (de dag|vandaag)", "\\b(nos|rtl) nieuws (om )?\\d{1,2}[:.]\\d{2}", "\\b(8|20|18|19)[:.]00 ?uur"]) {
  assert.ok(JOURNAAL_RE.source.includes(stuk.replace(/\\/g, "\\")) || JOURNAAL_RE.source.includes(stuk.replace(/\//g, "\\/")), `patroondeel ${stuk}`);
  assert.ok(py.includes(stuk), `python-patroondeel ${stuk}`);
}
console.log("✓ soort: patroon gelijk aan filmpjes.py");

// Geen tweede definitie van JOURNAAL_RE in de TypeScript-bronnen.
for (const bestand of ["src/videosoort.ts", "worker/src/videos.ts"]) {
  assert.ok(!/const JOURNAAL_RE\b/.test(readFileSync(bestand, "utf8")), `${bestand} definieert JOURNAAL_RE niet zelf`);
}
console.log("✓ soort: één definitie van JOURNAAL_RE");
