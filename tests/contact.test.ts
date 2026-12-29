import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import ContactPagina from "../src/contact";
import OverPagina from "../src/over";
import { Footer } from "../src/app-frame";
import { sitemap } from "../functions/sitemap.xml";

const t = (naam: string, f: () => void) => { f(); console.log(`✓ ${naam}`); };
const LINK = "https://docs.google.com/forms/d/e/1FAIpQLScp5dQwn8jcWi-K7hHf-Nh53JWNoMmz71sa6x97FXykHiO1MQ/viewform";

t("/contact: één h1, lazy iframe met title en een altijd aanwezige link", () => {
  const h = renderToStaticMarkup(createElement(ContactPagina));
  assert.equal(h.match(/<h1[ >]/g)?.length, 1);
  const iframe = h.match(/<iframe[^>]*>/)![0];
  assert.ok(iframe.includes(`src="${LINK}?embedded=true"`));
  assert.match(iframe, /loading="lazy"/);
  assert.match(iframe, /title="Contactformulier van Nieuws in het kort"/);
  assert.ok(h.includes(`<a href="${LINK}" target="_blank" rel="noopener noreferrer">Open het formulier</a>`));
});
t("statische /contact: canonical, één h1, link zonder JavaScript en geen e-mailadres", () => {
  const h = readFileSync("public/contact.html", "utf8");
  assert.match(h, /<link rel="canonical" href="https:\/\/nieuwsinkort\.nl\/contact">/);
  assert.equal(h.match(/<h1>/g)?.length, 1);
  assert.ok(h.includes(`<a href="${LINK}">Open het formulier</a>`));
  assert.ok(!h.includes("<script") && !h.includes("@") && !h.includes("mailto"));
});
t("links naar /contact in de voettekst en op /over", () => {
  for (const h of [renderToStaticMarkup(createElement(Footer)), renderToStaticMarkup(createElement(OverPagina)), readFileSync("public/over.html", "utf8")])
    assert.ok(h.includes('href="/contact"'));
});
t("sitemap bevat /contact", () => {
  assert.match(sitemap([], "2026-12-29", "2026-12-29T10:00:00.000Z"), /<loc>https:\/\/nieuwsinkort\.nl\/contact<\/loc>/);
});
