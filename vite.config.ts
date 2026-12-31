import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Zet de gebouwde CSS inline in index.html: geen render-blokkerend stylesheet-verzoek meer (LCP, #403).
// Het .css-bestand blijft naast de inline CSS in dist/assets staan: lazy chunks (videofeed) hebben het als preload-dependency en zonder bestand faalt de import (#419).
// De CSS-url()'s zijn absoluut (/fonts/...), dus inline verandert niets aan de weergave; CSP staat style-src 'unsafe-inline' toe.
function cssInline(): Plugin {
  return {
    name: "css-inline",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const b = ctx.bundle;
        if (!b) return html;
        return html.replace(/<link rel="stylesheet"[^>]*href="\/([^"]+\.css)"[^>]*>/g, (m, f) => {
          const a = b[f];
          if (!a || a.type !== "asset") return m;
          // Bestand blijft in de output: Vite's __vitePreload van lazy chunks noemt het nog (#419).
          return `<style>${String(a.source).replace(/<\/style/gi, "<\\/style")}</style>`;
        });
      },
    },
  };
}

// Witruimte tussen tags weg uit de productie-HTML (#305); na cssInline, het inline script blijft intact voor de CSP-hash.
function htmlCompact(): Plugin {
  return {
    name: "html-compact",
    apply: "build",
    transformIndexHtml: { order: "post", handler: (html) => html.replace(/>\s+</g, "><").trim() },
  };
}

// Home laadt het redactie-overzicht als lazy chunk, pas nadat het hoofdbundel is uitgevoerd (#1644).
// Een modulepreload in de HTML laat die chunk parallel met het hoofdbundel downloaden: LCP op mobiel ~0,7 s eerder (Slow 4G).
function preloadRedactie(): Plugin {
  return {
    name: "preload-redactie",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const b = ctx.bundle;
        if (!b) return html;
        const chunk = Object.values(b).find((c) => c.type === "chunk" && c.name === "redactie" && c.isDynamicEntry);
        if (!chunk || html.includes(`href="/${chunk.fileName}"`)) return html;
        return html.replace("</head>", `<link rel="modulepreload" crossorigin href="/${chunk.fileName}"></head>`);
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), cssInline(), htmlCompact(), preloadRedactie()],
  build: {
    outDir: "dist",
    sourcemap: false,
    // Zonder polyfill blijft het hoofdbundel binnen budget; oudere browsers missen alleen de preload-hint.
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      // CSS krijgt een eigen naampatroon: de edge cachete de oude URL als HTML (immutable), een nieuwe URL omzeilt dat (#419).
      output: {
        manualChunks: (id) => (id.endsWith("/src/icons.tsx") ? "icons" : undefined),
        assetFileNames: (a) => (a.names?.some((n) => n.endsWith(".css")) ? "assets/[name]-[hash]-s419.css" : "assets/[name]-[hash][extname]"),
      },
    },
  },
});
