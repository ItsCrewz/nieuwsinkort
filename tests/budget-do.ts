import { Budget } from "../worker/src/budget";

// Budget-DO met in-memory opslag en KV-spiegel, geen Cloudflare
export function budget(kv: Map<string, string> = new Map(), opties: { putFout?: () => boolean } = {}, data: Map<string, unknown> = new Map()) {
  const telling = { list: 0 };
  const storage = {
    get: async (k: string) => data.get(k),
    put: async (k: string | Record<string, unknown>, v?: unknown) => { if (typeof k === "string") data.set(k, v); else for (const [x, w] of Object.entries(k)) data.set(x, w); }, // object = atomaire multi-put
    delete: async (k: string | string[]) => { for (const x of [k].flat()) data.delete(x); },
    list: async ({ prefix, limit }: { prefix: string; limit?: number }) => { telling.list++; return new Map([...data].filter(([k]) => k.startsWith(prefix)).slice(0, limit)); },
  };
  const nvKv = { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => { if (opties.putFout?.()) throw new Error("KV-fout"); await Promise.resolve(); kv.set(k, v); } };
  const b = new Budget({ storage } as any, { NIEUWS: nvKv } as any);
  const call = async (actie: string, body: unknown): Promise<any> => (await b.fetch(new Request(`https://do/${actie}`, { method: "POST", body: JSON.stringify(body) }))).json();
  return { b, data, kv, call, telling };
}

export function dagcacheBinding(bijAanvraag?: () => void) {
  const instanties = new Map<string, Budget>();
  return {
    getByName(naam: string) {
      let instantie = instanties.get(naam);
      if (!instantie) {
        instantie = budget().b;
        instanties.set(naam, instantie);
      }
      const b = instantie;
      return { schrijfDagcache(schrijf: () => Promise<void>) { bijAanvraag?.(); return b.schrijfDagcache(schrijf); } };
    },
  };
}
