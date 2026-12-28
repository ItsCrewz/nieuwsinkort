import { readFileSync, writeFileSync } from "node:fs";

const indexHtml = readFileSync("dist/index.html", "utf8");
const overSrc = readFileSync("public/over.html", "utf8");
const mainMatch = overSrc.match(/<main>[\s\S]*?<\/main>/);
if (!mainMatch) throw new Error("Geen <main> gevonden in public/over.html");

const overHtml = indexHtml
  .replace(/<title>[^<]*<\/title>/, "<title>Over Nieuws in het kort</title>")
  .replace(
    /<meta name="description" content="[^"]*"\s*\/?>/,
    '<meta name="description" content="Wat Nieuws in het kort is, hoe de samenvattingen met AI worden gemaakt, welke bronnen we gebruiken en wat je doet als je een fout ziet." />'
  )
  .replace(
    /<link rel="canonical" href="[^"]*"\s*\/?>/,
    '<link rel="canonical" href="https://nieuwsinkort.nl/over" />'
  )
  .replace(/<noscript>[\s\S]*?<\/noscript>/, `<noscript>${mainMatch[0]}</noscript>`);

writeFileSync("dist/over.html", overHtml);
