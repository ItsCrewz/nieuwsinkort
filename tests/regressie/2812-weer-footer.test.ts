import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// #2812: "De dag in het kort" is weg en het weer staat één keer, in de header.
const lees = (p: string) => readFileSync(`src/${p}`, "utf8");
const alle = ["App.tsx", "redactie.tsx", "index.css", "uitgesteld.css"].map(lees).join("\n");
assert.doesNotMatch(alle, /dagbrief|De dag in het kort/, "dagbrief");
assert.doesNotMatch(lees("redactie.tsx"), /WeerKaart/, "redactie toont geen weer meer");
assert.doesNotMatch(alle, /\.wx-(stats|days|head|top|main|text|temp|cond|now|upd|empty)\b|\.day\b/, "oude weer-CSS");
const app = lees("App.tsx");
const frame = lees("app-frame.tsx");
assert.equal((app.match(/<WeerKaart\b/g) || []).length, 1, "één weerplek in App.tsx");
const foot = /<footer className="foot">([\s\S]*?)<\/footer>/.exec(frame)?.[1] ?? "";
assert.match(app, /<TopBar\s+weer=\{raw\?\.weer \? <WeerKaart W=\{raw\.weer\} gegenereerd=\{raw\.gegenereerd\}/, "het weer staat in de header");
assert.doesNotMatch(foot, /Weer|weer|Buienradar|Open-Meteo|KNMI/, "geen weer of weerbronnen in de footer");
assert.match(foot, /Het nieuws van vandaag, samengevat met AI\. AI kan fouten maken\. Check bij twijfel de bron\./, "AI-vermelding blijft");
assert.match(foot, /className="brand"[^>]*>Nieuws in Kort<span className="brand-punt"/, "zelfde logo als de header");
assert.doesNotMatch(foot, /className="mark"|Nieuws in het kort|nieuwsinkort\.nl/, "oude footermerk is weg");
assert.match(foot, /<a href="\/over">Over deze site<\/a>/, "link naar bestaande pagina");
assert.match(foot, /<a href="\/contact">Contact<\/a>/, "link naar de contactpagina");
assert.match(readFileSync("public/contact.html", "utf8"), /<h1>Contact<\/h1>/, "contactpagina bestaat");
assert.doesNotMatch(foot, />Meld een fout<|>Privacy<|>Bronnen</, "geen links naar ontbrekende pagina's");
assert.match(foot, /foot-bottom[\s\S]*Elk kwartier bijgewerkt tussen 06:00 en 23:00/, "bijwerktijd onder de lijn");
console.log("✓ #2812: dagbrief weg, weer één keer in de header");
