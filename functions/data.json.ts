import { alsHead } from "../src/head";
import { dagdataEdge } from "../src/dagdata";
export { merge, slim, etag, berekenBody, voorafTekst } from "../src/dagdata";
export const onRequestGet = dagdataEdge;
export const onRequestHead = (c: Parameters<typeof dagdataEdge>[0]) => alsHead((x) => dagdataEdge(x), c);
