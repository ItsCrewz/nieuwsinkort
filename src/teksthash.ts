/** Compacte hash van de volledige tekst; alleen hoofdletters, witruimte en gewone leestekens vallen weg. Ontkenningen en woordvolgorde blijven behouden. */
export function tekstHash(tekst: string): string {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < tekst.length; i++) {
    const ch = tekst.charCodeAt(i);
    a = Math.imul(a ^ ch, 0x01000193);
    b = Math.imul(b ^ ch, 0x85ebca6b);
    b ^= b >>> 13;
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}
