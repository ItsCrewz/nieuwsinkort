// Wasm-modules worden door Wrangler als WebAssembly.Module gebundeld (Pages Functions).
declare module "*.wasm" { const mod: WebAssembly.Module; export default mod; }
