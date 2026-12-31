// Een statische build kan na middernacht niet meer garanderen dat nieuws actueel is.
export function noscriptHtml() {
  return `<main><h1>Nieuws in Kort</h1><p>Bekijk het actuele nieuws zonder JavaScript op de pagina van vandaag.</p><p><a href="/vandaag">Nieuws van vandaag</a> · <a href="/over">Over Nieuws in Kort</a></p></main>`;
}

/** Vervangt de inhoud van de eerste <noscript>. */
export const metNoscript = (html, binnen) => html.replace(/<noscript>[\s\S]*?<\/noscript>/, () => `<noscript>${binnen}</noscript>`);
