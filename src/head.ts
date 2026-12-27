// HEAD (H4, #2712): dezelfde status en headers als GET, zonder body. Gedeeld door de Pages Functions die alleen onRequestGet hadden.
export async function alsHead<C extends { request: Request }>(get: (c: C) => Promise<Response> | Response, c: C): Promise<Response> {
  const r = await get(c);
  const h = new Headers(r.headers);
  return new Response(null, { status: r.status, statusText: r.statusText, headers: h });
}
