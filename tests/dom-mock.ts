// Minimale DOM-dubbel voor react-dom/client in Node-tests (geen jsdom nodig); geen echte klok of netwerk.
const g = globalThis as any;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.MessageChannel = class {
  port1 = { onmessage: null as null | ((e: { data: unknown }) => void) };
  port2 = { postMessage: (data: unknown) => setImmediate(() => this.port1.onmessage?.({ data })) };
};
export class NodeMock {
  nodeType: number;
  nodeName: string;
  tagName: string;
  namespaceURI = "http://www.w3.org/1999/xhtml";
  ownerDocument: any;
  parentNode: NodeMock | null = null;
  children: NodeMock[] = [];
  textContent = "";
  style = {};
  constructor(naam: string, document: any, type = 1) { this.nodeName = naam.toUpperCase(); this.tagName = this.nodeName; this.ownerDocument = document; this.nodeType = type; }
  appendChild(n: NodeMock) { n.parentNode = this; this.children.push(n); return n; }
  removeChild(n: NodeMock) { this.children.splice(this.children.indexOf(n), 1); n.parentNode = null; return n; }
  insertBefore(n: NodeMock, voor: NodeMock) { n.parentNode = this; this.children.splice(this.children.indexOf(voor), 0, n); return n; }
  attrs: Record<string, string> = {};
  setAttribute(naam: string, waarde: unknown) { this.attrs[naam] = String(waarde); }
  setAttributeNS(_ns: string | null, naam: string, waarde: unknown) { this.attrs[naam] = String(waarde); }
  removeAttribute() {}
  closest(): any { return null; }
  querySelector(): any { return null; }
  addEventListener() {}
  removeEventListener() {}
}
export const doc: any = { addEventListener() {}, removeEventListener() {}, createElement: (naam: string) => new NodeMock(naam, doc), createElementNS: (_ns: string, naam: string) => new NodeMock(naam, doc), createTextNode: (tekst: string) => { const n = new NodeMock("#text", doc, 3); n.textContent = tekst; return n; } };
g.window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {}, document: doc });
g.document = doc;
export const tekstVan = (n: NodeMock): string => n.nodeType === 3 ? n.textContent : n.children.map(tekstVan).join("");
