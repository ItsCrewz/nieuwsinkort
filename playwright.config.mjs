import { defineConfig, devices } from "@playwright/test";

// Poort 4173 is de standaard; PW_PORT is alleen een lokale uitwijk als die poort bezet is.
const poort = Number(process.env.PW_PORT) || 4173;
const basis = `http://127.0.0.1:${poort}`;
// PW_CHROME is een optionele lokale Chromium-binary; Firefox en WebKit gebruiken hun eigen browser.
const chrome = process.env.PW_CHROME ? { launchOptions: { executablePath: process.env.PW_CHROME } } : {};

// Chromium draait de hele suite. Firefox en Pixel 7 draaien alleen wat browser- of apparaatspecifiek is:
// een korte rookset (kernroutes, zonder JavaScript, server-pagina's) en op Pixel de aanraak- en pinchtests.
// Elke spec staat dus in minstens één project; specs die zichzelf buiten Chromium of buiten mobiel overslaan
// (pinch, trekken om te verversen) zijn hier alleen aan het Pixel-project gekoppeld, zodat ze niet overslaan.
const ROOKSET = ["rookproef.spec.mjs", "home-zonder-javascript.spec.mjs", "ongeldige-hash.spec.mjs", "a11y-serverpaginas.spec.mjs", "zoeksuggesties-1285.spec.mjs"];
const AANRAKING = ["pinch-zoom-1462.spec.mjs", "trekken-verversen.spec.mjs", "terugvegen.spec.mjs", "bericht.spec.mjs"];
const WEBKIT = [...ROOKSET, "filmreis-1672.spec.mjs"];

export default defineConfig({
  testDir: "./e2e",
  timeout: 30000,
  // Elke test is onafhankelijk (eigen pagina en routes), dus ook binnen een bestand parallel. Geen retries: flaky tests moeten zichtbaar blijven.
  fullyParallel: true,
  retries: 0,
  use: { baseURL: basis },
  webServer: { command: `npm run dev -- --host 127.0.0.1 --port ${poort} --strictPort`, url: basis, reuseExistingServer: false },
  projects: [
    { name: "chromium", testIgnore: ["pinch-zoom-1462.spec.mjs", "trekken-verversen.spec.mjs"], use: { ...devices["Desktop Chrome"], ...chrome } },
    { name: "firefox", testMatch: ROOKSET, use: { ...devices["Desktop Firefox"] } },
    ...(process.env.PW_WEBKIT === "1" ? [
      { name: "webkit", testMatch: WEBKIT, use: { ...devices["Desktop Safari"] } },
      // iphone-15: geen CDP-tests (WebKit kent newCDPSession niet); alleen bericht.spec uit de aanrakingsset.
      { name: "iphone-15", testMatch: [...WEBKIT, "bericht.spec.mjs"], use: { ...devices["iPhone 15"] } },
    ] : []),
    { name: "pixel", testMatch: [...ROOKSET, ...AANRAKING], use: { ...devices["Pixel 7"], ...chrome } },
  ],
});
