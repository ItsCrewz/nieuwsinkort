// Bearer-sleutel vergelijken in constante tijd (via SHA-256), gedeeld door Pages Functions; zonder ingestelde sleutel altijd false.
export async function bearerGeldig(req: Request, sleutel?: string): Promise<boolean> {
  const bearer = /^Bearer ([^\s]+)$/i.exec(req.headers.get("Authorization") || "");
  if (!sleutel || !bearer) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([sleutel, bearer[1]].map(async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))));
  let verschil = 0;
  for (let i = 0; i < a.length; i++) verschil |= a[i] ^ b[i];
  return verschil === 0;
}
