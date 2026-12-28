// #2712 runtime-performance: Thumb laadt pas dichtbij, kleinere miniatuurbron, geen forced layout bij één foto.
// Echte React-render met minimale DOM-stubs (zoals thumb-index.test.ts), zonder DOM-bibliotheek.
import assert from "node:assert/strict";
import { act, createElement } from "react";
import { Beelden, Thumb } from "../src/beelden";
import { THUMB_BREEDTE, beeldProxyPad, beeldViaProxy } from "../src/beeldhost";

const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.requestAnimationFrame = (f: () => void) => setTimeout(f, 0) as unknown as number;
g.cancelAnimationFrame = (h: number) => clearTimeout(h);
g.MessageChannel = class {
  port1 = { onmessage: null as null | ((e: { data: unknown }) => void) };
  port2 = { postMessage: (data: unknown) => setImmediate(() => this.port1.onmessage?.({ data })) };
};
let scrollSchrijfs = 0;
class NodeMock {
  nodeType: number; nodeName: string; tagName: string; namespaceURI = "http://www.w3.org/1999/xhtml"; ownerDocument: any;
  parentNode: NodeMock | null = null; children: NodeMock[] = []; textContent = ""; style = {}; attrs: Record<string, string> = {};
  classList = { add() {} };
  _sl = 0;
  get scrollLeft() { return this._sl; }
  set scrollLeft(v: number) { scrollSchrijfs++; this._sl = v; }
  clientWidth = 300;
  constructor(naam: string, document: any, type = 1) { this.nodeName = naam.toUpperCase(); this.tagName = this.nodeName; this.ownerDocument = document; this.nodeType = type; }
  appendChild(n: NodeMock) { n.parentNode = this; this.children.push(n); return n; }
  removeChild(n: NodeMock) { this.children.splice(this.children.indexOf(n), 1); n.parentNode = null; return n; }
  insertBefore(n: NodeMock, voor: NodeMock) { n.parentNode = this; this.children.splice(this.children.indexOf(voor), 0, n); return n; }
  setAttribute(k: string, v: string) { this.attrs[k] = String(v); }
  getAttribute(k: string) { return this.attrs[k] ?? null; }
  removeAttribute(k: string) { delete this.attrs[k]; }
  addEventListener() {}
  removeEventListener() {}
}
const doc: any = { addEventListener() {}, removeEventListener() {}, createElement: (naam: string) => new NodeMock(naam, doc), createTextNode: (tekst: string) => { const n = new NodeMock("#text", doc, 3); n.textContent = tekst; return n; } };
g.window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {}, document: doc });
g.document = doc;
const { createRoot } = await import("react-dom/client");

const ios: FakeIO[] = [];
class FakeIO {
  waarnemend = new Set<unknown>();
  constructor(public cb: (es: { target: unknown; isIntersecting: boolean }[]) => void, public opties: any) { ios.push(this); }
  observe(el: unknown) { this.waarnemend.add(el); }
  unobserve(el: unknown) { this.waarnemend.delete(el); }
  disconnect() { this.waarnemend.clear(); }
}
let ros = 0, roCb: ((e: any[]) => void) | null = null;
class FakeRO { constructor(cb: (e: any[]) => void) { ros++; roCb = cb; } observe() {} disconnect() {} }

const alle = (n: NodeMock, f: (x: NodeMock) => boolean, uit: NodeMock[] = []): NodeMock[] => { if (f(n)) uit.push(n); n.children.forEach((c) => alle(c, f, uit)); return uit; };
const imgs = (c: NodeMock) => alle(c, (x) => x.tagName === "IMG");
let n = 0;
const t = async (naam: string, fn: () => Promise<void>) => { await fn(); n++; console.log("✓", naam); };
const mount = async (el: any) => { const c = new NodeMock("div", doc); const root = createRoot(c as unknown as Element); await act(async () => root.render(el)); return { c, root }; };

await t("Thumb zonder IntersectionObserver: miniatuur laadt zoals voorheen", async () => {
  delete g.window.IntersectionObserver; delete g.IntersectionObserver;
  const { c, root } = await mount(createElement(Thumb, { urls: ["https://a/1.jpg"] }));
  assert.equal(imgs(c).length, 1);
  await act(async () => root.unmount());
});

await t("Thumb met observer: offscreen geen <img>, bij naderen wel, en blijft daarna staan", async () => {
  g.window.IntersectionObserver = g.IntersectionObserver = FakeIO;
  ios.length = 0;
  const { c, root } = await mount(createElement("div", null, createElement(Thumb, { urls: ["https://a/1.jpg"] }), createElement(Thumb, { urls: ["https://a/2.jpg"] })));
  assert.equal(imgs(c).length, 0);
  assert.equal(ios.length, 1, "één gedeelde observer voor alle miniaturen");
  assert.equal(ios[0].opties.rootMargin, "300px 0px");
  const [a, b] = [...ios[0].waarnemend];
  assert.equal(ios[0].waarnemend.size, 2);
  await act(async () => ios[0].cb([{ target: a, isIntersecting: false }]));
  assert.equal(imgs(c).length, 0);
  await act(async () => ios[0].cb([{ target: a, isIntersecting: true }]));
  assert.equal(imgs(c).length, 1);
  assert.equal(ios[0].waarnemend.size, 1, "al geladen miniatuur wordt niet meer geobserveerd (blijft near)");
  await act(async () => ios[0].cb([{ target: b, isIntersecting: true }]));
  assert.equal(imgs(c).length, 2);
  await act(async () => root.unmount());
  delete g.window.IntersectionObserver; delete g.IntersectionObserver;
});

await t("Thumb met databesparing: eigen in-beeld-observer, near-observer niet erbij", async () => {
  g.window.IntersectionObserver = g.IntersectionObserver = FakeIO;
  Object.defineProperty(g.navigator ?? (g.navigator = {}), "connection", { value: Object.assign(new EventTarget(), { saveData: true }), configurable: true });
  ios.length = 0;
  const { c, root } = await mount(createElement(Thumb, { urls: ["https://a/1.jpg"] }));
  assert.equal(ios.length, 1);
  assert.equal(ios[0].opties?.rootMargin, undefined);
  assert.equal(imgs(c).length, 0);
  await act(async () => ios[0].cb([{ target: [...ios[0].waarnemend][0], isIntersecting: true }]));
  assert.equal(imgs(c).length, 1);
  await act(async () => root.unmount());
  delete g.navigator.connection;
  delete g.window.IntersectionObserver; delete g.IntersectionObserver;
});

await t("Beelden met één foto: geen ResizeObserver en geen scrollLeft-write", async () => {
  g.ResizeObserver = FakeRO;
  ros = 0; scrollSchrijfs = 0;
  const { c, root } = await mount(createElement(Beelden, { urls: ["https://a/1.jpg"], eager: true }));
  assert.equal(imgs(c).length, 1);
  assert.equal(ros, 0);
  assert.equal(scrollSchrijfs, 0);
  await act(async () => root.render(createElement(Beelden, { urls: ["https://a/9.jpg"], eager: true }))); // ververst bericht
  assert.equal(ros, 0);
  assert.equal(scrollSchrijfs, 0);
  await act(async () => root.unmount());
});

await t("Beelden met meerdere foto's: observer met contentRect; eerste melding schrijft niet, resize wel", async () => {
  ros = 0; scrollSchrijfs = 0;
  const { c, root } = await mount(createElement(Beelden, { urls: ["https://a/1.jpg", "https://a/2.jpg"], eager: true }));
  assert.equal(ros, 1);
  assert.equal(scrollSchrijfs, 0, "geen write bij mount");
  await act(async () => roCb!([{ contentRect: { width: 300.4 } }]));
  assert.equal(scrollSchrijfs, 0);
  await act(async () => roCb!([{ contentRect: { width: 300.4 } }]));
  assert.equal(scrollSchrijfs, 0, "zelfde breedte: niets");
  await act(async () => roCb!([{ contentRect: { width: 400 } }]));
  assert.equal(scrollSchrijfs, 1);
  void c;
  await act(async () => root.unmount());
});

await t("miniatuur-URL's vragen een kleinere bron waar dat veilig is", async () => {
  assert.equal(beeldProxyPad("https://images.pubble.cloud/worker/jpg/quick/1920/12345/648e3015/content/2024/05/abc-def", true, THUMB_BREEDTE), "/media/beeld/images.pubble.cloud/worker/jpg/quick/400/12345/648e3015/content/2024/05/abc-def");
  assert.equal(beeldProxyPad("https://images.pubble.cloud/worker/jpg/quick/300/12345/648e3015/content/2024/05/abc-def", true, THUMB_BREEDTE), "/media/beeld/images.pubble.cloud/worker/jpg/quick/300/12345/648e3015/content/2024/05/abc-def", "kleinere bron blijft staan");
  assert.equal(beeldViaProxy("https://webp.vi.cdn.pxr.nl/a.webp?width=1200", THUMB_BREEDTE), "/media/beeld/webp.vi.cdn.pxr.nl/a.webp?width=1200&nik_f=basis", "pxr.nl accepteert alleen de oorspronkelijke breedte (#2812)");
  assert.equal(beeldViaProxy("https://redactie.rtl.nl/x.jpg?itok=a&width=1024", THUMB_BREEDTE), "/media/beeld/redactie.rtl.nl/x.jpg?itok=a&width=1024&nik_f=basis", "andere parameters (crop): ongemoeid");
  assert.equal(beeldViaProxy("https://images.nu.nl/m/yevxzeda0kby_wd1280.jpg", THUMB_BREEDTE), "/media/beeld/images.nu.nl/m/yevxzeda0kby_wd1280.jpg?nik_f=basis", "onbekende padmaten blijven");
  assert.equal(beeldViaProxy("https://images.pubble.cloud/worker/jpg/quick/1920/1/648e3015/content/2024/05/a"), "/media/beeld/images.pubble.cloud/worker/jpg/quick/840/1/648e3015/content/2024/05/a?nik_f=basis", "zonder breedte: bestaand gedrag");
  assert.equal(beeldViaProxy("https://evil.example/x.jpg", THUMB_BREEDTE), "https://evil.example/x.jpg");
  assert.ok(THUMB_BREEDTE >= 160 * 2, "ruim boven de kwaliteitsgrens (naturalWidth >= 160) en 3x van 116 css-px");
});

await t("Thumb gebruikt de miniatuurbreedte in de <img src>", async () => {
  const { c, root } = await mount(createElement(Thumb, { urls: ["https://images.pubble.cloud/worker/jpg/quick/1920/1/648e3015/content/2024/05/a"] }));
  assert.match(String(imgs(c)[0].attrs.src), /\/quick\/400\/1\//);
  await act(async () => root.unmount());
});
await t("proxy-beeld rendert <picture> met avif, webp en basis als <img src>; niet-proxy en rechtstreeks blijven een kale <img>", async () => {
  const { c, root } = await mount(createElement(Thumb, { urls: ["https://images.nu.nl/a.jpg?width=2400", ] }));
  const pic = alle(c, (x) => x.tagName === "PICTURE");
  assert.equal(pic.length, 1);
  assert.equal((pic[0].style as any).display, "contents");
  const bronnen = pic[0].children.filter((x) => x.tagName === "SOURCE");
  assert.deepEqual(bronnen.map((b) => [b.attrs.type, b.attrs.srcSet]), [
    ["image/avif", "/media/beeld/images.nu.nl/a.jpg?width=400&nik_f=avif"], ["image/webp", "/media/beeld/images.nu.nl/a.jpg?width=400&nik_f=webp"]]);
  assert.equal(pic[0].children[2].tagName, "IMG"); // avif en webp vóór de img, anders kiest de browser de terugval
  assert.equal(imgs(c)[0].attrs.src, "/media/beeld/images.nu.nl/a.jpg?width=400&nik_f=basis");
  await act(async () => root.unmount());
  const kaal = await mount(createElement(Thumb, { urls: ["https://a/9.jpg"] }));
  assert.equal(alle(kaal.c, (x) => x.tagName === "PICTURE").length, 0);
  await act(async () => kaal.root.unmount());
});
console.log(`${n} tests`);
process.exit(0);
