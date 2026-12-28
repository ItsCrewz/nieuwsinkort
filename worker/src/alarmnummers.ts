// Koppelt in zinnen met zowel 112 als een 0900-nummer elke spoedvoorwaarde aan het bijbehorende telefoonnummer.
const NUMMER = /\b(?:112|0900[-\s]?\d{4})\b/g;
const VOORWAARDE = /\b(?:(?<geen>geen\s+spoed|niet[-\s]?spoed(?:eisend(?:e)?)?|zonder\s+spoed)|(?<spoed>(?:bij|voor)\s+spoed|als\s+er\s+(?:wel\s+)?spoed\s+is|levensbedreigend(?:e)?|acuut\s+gevaar|noodgevallen?))\b/gi;
const GRENS = /[;:]|\b(?:en|maar|terwijl|alsmede)\b/gi;

type Pos = { start: number; eind: number; tekst: string };

function kosten(zin: string, a: Pos, b: Pos): number {
  const tussen = a.eind <= b.start ? zin.slice(a.eind, b.start) : zin.slice(b.eind, a.start);
  const grenzen = [...tussen.matchAll(GRENS)].length;
  const kommas = (tussen.match(/,/g) || []).length;
  const woorden = (tussen.match(/[\p{L}\p{N}]+/gu) || []).length;
  return woorden + grenzen * 20 + kommas * 3;
}

function ontkend(zin: string, n: Pos): boolean {
  const voor = zin.slice(0, n.start), na = zin.slice(n.eind);
  return /(?:\b(?:niet|geen|nooit)|in plaats van|\bbehalve)\s+(?:(?:het|nummer|alarmnummer|noodnummer)\s+)*$/i.test(voor)
    || /^\s+(?:is\s+)?(?:niet|nooit)\b/i.test(na);
}

export function gemengdeAlarmnummersFout(zin: string): boolean {
  const nummers: Pos[] = [...zin.matchAll(NUMMER)].map((m) => ({ start: m.index!, eind: m.index! + m[0].length, tekst: m[0] }));
  for (const m of zin.matchAll(VOORWAARDE)) {
    const v: Pos = { start: m.index!, eind: m.index! + m[0].length, tekst: m[0] };
    const links = nummers.filter((n) => n.eind <= v.start).pop();
    const rechts = nummers.find((n) => n.start >= v.eind);
    const kandidaten = [rechts, links].filter((n): n is Pos => !!n);
    if (!kandidaten.length) continue;
    kandidaten.sort((a, b) => kosten(zin, v, a) - kosten(zin, v, b));
    const n = kandidaten[0];
    if (kosten(zin, v, n) >= 20) continue;
    if (ontkend(zin, n)) continue;
    if (m.groups?.geen && n.tekst === "112") return true;
    if (m.groups?.spoed && n.tekst.startsWith("0900")) return true;
  }
  return false;
}
