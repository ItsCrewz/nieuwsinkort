// og:image per bericht (#1611): een eigen rustige kaart van 1200×630 in de huisstijl (Inter, logo, titel, rubriek),
// zonder foto van de uitgever. Alleen gebruikt door de Pages Function /bericht/<dag>/<id>-<slug>/og.png.
import satori, { init as initSatori } from "satori/standalone";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import yoga from "satori/layout.wasm";
import resvg from "@resvg/resvg-wasm/index_bg.wasm";
import { INTER_500 } from "./inter-500";
import { INTER_700 } from "./inter-700";

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
// Wasm als gecompileerde modules: Workers staan WebAssembly.instantiate() op bytes niet toe.
let klaar: Promise<unknown> | null = null;
const start = () => (klaar ??= Promise.all([initWasm(resvg), initSatori(yoga)]).catch((e) => { klaar = null; throw e; }));

type Knoop = { type: string; props: Record<string, unknown> };
const el = (type: string, style: Record<string, unknown>, children?: unknown): Knoop => ({ type, props: { style, ...(children === undefined ? {} : { children }) } });

export function kaartBoom(titel: string, rubriek: string): Knoop {
  const t = titel.replace(/\s+/g, " ").trim();
  const grootte = t.length > 110 ? 46 : t.length > 70 ? 54 : 64;
  const streep = (breedte: number) => el("div", { height: "9px", width: `${breedte}px`, borderRadius: "5px", background: "#fff" });
  return el("div", { display: "flex", flexDirection: "column", boxSizing: "border-box", width: "1200px", height: "630px", background: "#ffffff", padding: "64px 80px 0", fontFamily: "Inter" }, [
    el("div", { display: "flex", alignItems: "center" }, [
      el("div", { display: "flex", flexDirection: "column", justifyContent: "center", gap: "9px", width: "84px", height: "84px", borderRadius: "22px", background: "#e8453c", padding: "0 18px" }, [streep(48), streep(48), streep(30)]),
      el("div", { marginLeft: "24px", fontSize: "46px", fontWeight: 700, color: "#14161a", letterSpacing: "-1px" }, "Nieuws in Kort"),
    ]),
    el("div", { display: "flex", flex: 1, alignItems: "center" }, [
      el("div", { fontSize: `${grootte}px`, fontWeight: 700, color: "#14161a", lineHeight: 1.15, letterSpacing: "-1.5px", lineClamp: 4 }, t),
    ]),
    el("div", { display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "2px solid #e6e8eb", height: "96px" }, [
      rubriek
        ? el("div", { display: "flex", alignItems: "center", background: "#f3f4f6", borderRadius: "999px", padding: "10px 24px", fontSize: "28px", fontWeight: 500, color: "#14161a" }, [
          el("div", { width: "12px", height: "12px", borderRadius: "6px", background: "#e8453c", marginRight: "14px" }), rubriek])
        : el("div", {}),
      el("div", { fontSize: "30px", fontWeight: 700, color: "#14161a" }, "nieuwsinkort.nl"),
    ]),
  ]);
}

export async function maakOgPng(titel: string, rubriek: string): Promise<Uint8Array> {
  await start();
  const svg = await satori(kaartBoom(titel, rubriek) as never, {
    width: 1200, height: 630,
    fonts: [
      { name: "Inter", data: bytes(INTER_500).buffer, weight: 500, style: "normal" },
      { name: "Inter", data: bytes(INTER_700).buffer, weight: 700, style: "normal" },
    ],
  });
  return new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render().asPng();
}
