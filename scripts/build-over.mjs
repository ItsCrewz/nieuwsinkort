import { readFileSync, writeFileSync } from "node:fs";

// /over en /contact: de app-shell met eigen titel, description, canonical en noscript-inhoud.
const indexHtml = readFileSync("dist/index.html", "utf8");
for (const naam of ["over", "contact"]) {
  const bron = readFileSync(`public/${naam}.html`, "utf8");
  const deel = (re) => {
    const gevonden = bron.match(re);
    if (!gevonden) throw new Error(`build-over: ${re} ontbreekt in public/${naam}.html`);
    return gevonden[0];
  };
  const main = deel(/<main>[\s\S]*?<\/main>/);
  const titel = deel(/<title>[^<]*<\/title>/);
  const description = deel(/<meta name="description" content="[^"]*">/);
  const canonical = deel(/<link rel="canonical" href="[^"]*">/);
  writeFileSync(`dist/${naam}.html`, indexHtml
    .replace(/<title>[^<]*<\/title>/, () => titel)
    .replace(/<meta name="description" content="[^"]*"\s*\/?>/, () => description)
    .replace(/<link rel="canonical" href="[^"]*"\s*\/?>/, () => canonical)
    .replace(/<noscript>[\s\S]*?<\/noscript>/, () => `<noscript>${main}</noscript>`));
}
