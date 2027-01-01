// Beweging van de kaartreis (zie kaartreis.ts). Als tekst in de artikelchunk: alleen nodig rond een artikel, dus buiten de CSS van de eerste weergave.
// De foto van de kaart wordt de foto van het artikel; zonder foto reist de kop. Daarna rolt "In het kort" uit langs de rode lijn.
export const REIS_CSS = `
@keyframes kr-op{from{opacity:0;transform:translateY(16px)}}
@keyframes kr-rol{from{clip-path:inset(0 0 100%)}to{clip-path:inset(0)}}
@keyframes kr-kop{from{transform:translate(var(--kx),var(--ky)) scale(var(--ks))}}
@keyframes kr-foto{from{transform:var(--fvan)}}
@keyframes kr-hoek{from{clip-path:inset(var(--ka,0) round var(--kr))}to{clip-path:inset(0 round var(--rad4))}}
@keyframes kr-blad{from{transform:var(--bt);clip-path:inset(var(--kb) round var(--br,0px))}to{transform:var(--et);clip-path:inset(var(--ke) round 20px)}}
@keyframes kr-bladschaal{to{transform:scale(var(--bs))}}
@keyframes kr-los{0%,32%{opacity:1}85%,to{opacity:0}}
@keyframes kr-leeg{0%,8%{opacity:1}42%,to{opacity:0}}
@keyframes kr-zak{to{opacity:0;transform:translateY(40px)}}
html[data-overgang]{--reis:440ms}
html[data-overgang="terug"]{--reis:420ms}
/* Terug: het artikel wordt een blad dat inklapt tot zijn kaart. De tekst is weg voor het landt, daarna lost het blad op in de kaart. */
html[data-overgang="terug"] .detail{view-transition-name:artikelblad}
::view-transition-old(artikelblad){animation:kr-zak var(--dur-3) var(--ease-uit) both;mix-blend-mode:normal}
html[data-vouw]::view-transition-group(artikelblad){width:max(var(--bb),var(--eb));height:var(--bh);overflow:clip;background:var(--bk,var(--p));animation:kr-blad var(--reis) var(--ease-standaard) both,kr-los var(--reis) linear both}
html[data-vouw]::view-transition-image-pair(artikelblad){width:var(--bb);transform-origin:0 0;animation:kr-bladschaal var(--reis) var(--ease-standaard) both}
html[data-vouw]::view-transition-old(artikelblad){left:var(--bi);width:calc(100% - 2*var(--bi));height:auto;margin-top:var(--bo);animation:kr-leeg var(--reis) linear both}
html[data-vouw]::view-transition-new(root){animation:vtn var(--reis) var(--ease-standaard) both}
/* Los blad zonder kaart om in te landen: met foto en al horizontaal weg, vanaf de vinger. */
@keyframes kr-weg{to{translate:100vw}}
html[data-weg]::view-transition-group(artikelblad),html[data-weg]::view-transition-group(kaartfoto){animation:kr-weg var(--reis) var(--ease-uit) both}
html[data-weg]::view-transition-old(artikelblad){animation:none}
/* Terugvegen: onder de vinger komt het artikel als blad los van de pagina; bij loslaten klapt het vanaf die plek in. */
.detail.blad{background:var(--card);box-shadow:0 0 0 var(--vs) var(--card);clip-path:inset(var(--vt) calc(-1*var(--vg)) var(--vb) calc(-1*var(--vg)) round 24px);will-change:transform}
.detail.blad::before{display:none}
.detail.blad ~ .foot{opacity:0}
.app{transition:background-color var(--dur-2) var(--ease-standaard)}
.app:has(.detail.blad){background:color-mix(in srgb,#000 14%,var(--p))}
/* De balken blijven boven de reizende foto. */
html:is([data-overgang="open"],[data-overgang="terug"]) .zweef{view-transition-name:ondernavigatie}
html:is([data-overgang="open"],[data-overgang="terug"]) .zoek-knop{view-transition-name:zoekknop}
::view-transition-group(topbalk),::view-transition-group(ondernavigatie){z-index:3}
::view-transition-group(zoekknop){z-index:4}
/* Foto */
html[data-overgang] [data-reis="foto"] :is(.row-img,.held-beeld,.nc-img,.d-head .d-img){view-transition-name:kaartfoto}
html[data-overgang="terug"] .detail :is(.bl-dots,.bl-nav){visibility:hidden}
::view-transition-group(kaartfoto){z-index:1}
/* Omgekeerd afspelen keert ook de versnelling om; de gespiegelde curve laat de foto bij terug gelijk oplopen met het blad. */
/* De artikelfoto houdt zijn maat; het kader wordt met de groep mee geschaald. */
html[data-reis-foto]::view-transition-group(kaartfoto){left:var(--fx);top:var(--fy);width:var(--fw);height:var(--fh);transform:none;transform-origin:0 0;animation:kr-foto var(--reis) var(--ease-standaard) both}
html[data-overgang="terug"][data-reis-foto]::view-transition-group(kaartfoto){animation-direction:reverse;animation-timing-function:cubic-bezier(1,0,.8,1)}
::view-transition-image-pair(kaartfoto){overflow:clip;animation:kr-hoek var(--reis) var(--ease-standaard) both}
html[data-overgang="terug"]::view-transition-image-pair(kaartfoto){animation-direction:reverse;animation-timing-function:cubic-bezier(1,0,.8,1)}
::view-transition-old(kaartfoto),::view-transition-new(kaartfoto){width:100%;height:100%;object-fit:cover;mix-blend-mode:normal;animation:none}
html[data-overgang="open"]::view-transition-old(kaartfoto),html[data-overgang="terug"]::view-transition-new(kaartfoto){opacity:0}
html[data-overgang]::view-transition-old(kaartfoto):only-child{opacity:1;animation:fadeout var(--dur-2) var(--ease-standaard) both}
html[data-weg]::view-transition-old(kaartfoto):only-child{animation:none}
/* Hoofdkaart: verloop, tekst en bladwijzer liggen boven de foto en vervagen op hun plek. */
html[data-overgang] .held[data-reis]{background:none}
html[data-overgang] .held[data-reis]::before{view-transition-name:kaartverloop}
html[data-overgang] .held[data-reis] .verhaal-tekst{view-transition-name:kaarttekst}
html[data-overgang] .held[data-reis] .bewaar{view-transition-name:kaartknop}
::view-transition-group(kaartverloop),::view-transition-group(kaarttekst),::view-transition-group(kaartknop){z-index:2}
::view-transition-image-pair(kaartverloop){overflow:clip;border-radius:var(--rad4)}
::view-transition-old(kaartverloop),::view-transition-old(kaarttekst),::view-transition-old(kaartknop){animation:fadeout var(--dur-1) var(--ease-standaard) both}
::view-transition-new(kaartverloop),::view-transition-new(kaarttekst),::view-transition-new(kaartknop){animation:von var(--dur-2) var(--ease-standaard) 180ms both}
/* Kop en "In het kort" */
html[data-overgang="open"] .d-title{view-transition-name:artikelkop}
html[data-overgang] [data-reis="kop"] :is(.kop,.nc-title){view-transition-name:kaartkop}
html[data-overgang="open"] .d-kort{view-transition-name:artikelkort}
html[data-overgang="open"] .detail > .d-body{view-transition-name:artikeltekst}
::view-transition-new(artikelkop){animation:kr-op var(--dur-4) var(--ease-in) 140ms both}
html[data-overgang]:has(.detail[data-reis="kop"])::view-transition-new(artikelkop){animation:kr-kop var(--reis) var(--ease-standaard) both;transform-origin:0 0}
::view-transition-old(kaartkop){animation:none;opacity:0}
::view-transition-new(artikelkort){animation:kr-rol var(--reis) var(--ease-standaard) 140ms both}
::view-transition-new(artikeltekst){animation:kr-op var(--dur-4) var(--ease-in) 220ms both}
`;
