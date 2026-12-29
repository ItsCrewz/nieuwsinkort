// Bundelt src/dagrapport.tsx in het geheugen (de Home-component hoort bij de meting).
import { build } from "esbuild";

export async function laadDagrapport() {
  const bundel = await build({
    entryPoints: ["src/dagrapport.tsx"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent",
    jsx: "automatic", outdir: "uit", alias: { "react-dom/server": "react-dom/server.browser" }, loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env.DEV": "false" },
  });
  const js = bundel.outputFiles.find((f) => f.path.endsWith(".js"));
  return import("data:text/javascript;base64," + Buffer.from(js.text).toString("base64"));
}
