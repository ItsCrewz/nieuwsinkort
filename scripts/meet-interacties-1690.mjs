// Meet een productiebuild met Chrome DevTools-traces en vaste lokale beelden en nieuwsdata.
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const [build, fixture, uitvoer] = process.argv.slice(2);
if (!build || !fixture || !uitvoer) throw new Error("Gebruik: node scripts/meet-interacties-1690.mjs <buildmap> <data.json> <uitvoermap>");
await mkdir(uitvoer, { recursive: true });

const basis = "http://localhost:4179";
const foto = "https://redactie.rtl.nl/test.jpg";
const beeld = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="576"><rect width="1024" height="576" fill="#456"/></svg>';
const data = JSON.parse(await readFile(fixture));
for (const item of data.items) {
  delete item.beeld;
  item.beelden = [foto];
}
const mime = { js: "text/javascript", css: "text/css", json: "application/json", woff2: "font/woff2", svg: "image/svg+xml" };
// PW_120HZ=1 draait Chrome zichtbaar op een vooraf op 120 Hz ingesteld scherm.
const toets120Hz = process.env.PW_120HZ === "1";
const browser = await chromium.launch({ executablePath: process.env.PW_CHROME || undefined, headless: !toets120Hz });
const opstellingen = [
  [1440, 900, "light", 1], [1440, 900, "light", 4], [1440, 900, "dark", 4],
  [390, 844, "light", 4], [390, 844, "dark", 4],
];

async function meetVerversing(page) {
  const tijden = await page.evaluate(() => new Promise((klaar, fout) => {
    const timer = setTimeout(() => fout(new Error("Geen 90 rAF-intervallen binnen 5 seconden")), 5000);
    const intervallen = [];
    let vorige;
    const frame = (tijd) => {
      if (vorige !== undefined) intervallen.push(tijd - vorige);
      vorige = tijd;
      if (intervallen.length < 90) requestAnimationFrame(frame);
      else { clearTimeout(timer); klaar(intervallen); }
    };
    requestAnimationFrame(frame);
  }));
  tijden.sort((a, b) => a - b);
  const mediaan = (tijden[44] + tijden[45]) / 2;
  const op120Hz = tijden.filter((ms) => Math.abs(ms - 1000 / 120) <= 0.5).length;
  return { rafHz: +(1000 / mediaan).toFixed(1), intervallen: tijden.length, intervallenRond120Hz: op120Hz };
}

try {
  for (const [width, height, colorScheme, cpu] of opstellingen) {
    const mobiel = width === 390;
    const page = await browser.newPage({ viewport: { width, height }, colorScheme, hasTouch: mobiel });
    await page.route("**/*", async (r) => {
      const url = new URL(r.request().url());
      if (url.pathname === "/data.json") return r.fulfill({ json: data });
      if (url.pathname.startsWith("/media/beeld/") || url.href === foto) return r.fulfill({ contentType: "image/svg+xml", body: beeld });
      if (url.origin !== basis) return r.abort();
      const bestand = url.pathname === "/" || url.pathname.startsWith("/bericht/") ? "/index.html" : url.pathname;
      try {
        await r.fulfill({ contentType: mime[bestand.split(".").at(-1)] ?? "text/html", body: await readFile(resolve(build, "." + bestand)) });
      } catch {
        await r.fulfill({ status: 404, body: "" });
      }
    });
    const cdp = await page.context().newCDPSession(page);
    await page.addInitScript((thema) => localStorage.setItem("nieuwsinkort-thema", thema), colorScheme);
    await page.goto(basis + "/#/");
    if (await page.locator("html").getAttribute("data-theme") !== colorScheme) throw new Error("Verkeerd thema");
    await page.locator(".held .verhaal-link").waitFor();
    await page.evaluate(() => document.fonts.ready);
    const wacht = (ms) => page.evaluate((duur) => new Promise((klaar) => setTimeout(klaar, duur)), ms);
    await wacht(500);
    const verversing = await meetVerversing(page);
    const stabiel120Hz = Math.abs(verversing.rafHz - 120) <= 2
      && verversing.intervallenRond120Hz >= 0.9 * verversing.intervallen;
    if (toets120Hz && !mobiel && !stabiel120Hz) {
      throw new Error(`Desktopmeting vereist stabiele 120 Hz. Gemeten: ${verversing.rafHz} Hz (${verversing.intervallenRond120Hz}/${verversing.intervallen} intervallen rond 8,33 ms).`);
    }
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });

    const events = [];
    cdp.on("Tracing.dataCollected", (e) => events.push(...e.value));
    await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing,toplevel" });
    const metingen = {};
    async function meet(naam, actie) {
      await page.evaluate((n) => {
        performance.mark(n + "-start");
        const meting = { frames: [], taken: 0, cls: 0, actief: true };
        window.meting1690 = meting;
        const taken = new PerformanceObserver((lijst) => { meting.taken += lijst.getEntries().length; });
        const layout = new PerformanceObserver((lijst) => {
          for (const e of lijst.getEntries()) if (!e.hadRecentInput) meting.cls += e.value;
        });
        taken.observe({ type: "longtask" });
        layout.observe({ type: "layout-shift" });
        meting.stop = () => { taken.disconnect(); layout.disconnect(); };
        const frame = (t) => {
          if (!meting.actief) return;
          meting.frames.push(t);
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }, naam);
      await actie();
      metingen[naam] = await page.evaluate((n) => {
        const m = window.meting1690;
        m.actief = false;
        m.stop();
        performance.mark(n + "-stop");
        const tijden = m.frames.slice(1).map((t, i) => t - m.frames[i]);
        if (!tijden.length) throw new Error(`Geen frame-intervallen tijdens ${n}`);
        return {
          fps: +(1000 * tijden.length / (m.frames.at(-1) - m.frames[0])).toFixed(1),
          maxMs: +Math.max(...tijden).toFixed(1), langeTaken: m.taken, cls: +m.cls.toFixed(5),
        };
      }, naam);
    }
    await meet("scroll", async () => {
      await cdp.send("Input.synthesizeScrollGesture", { x: width / 2, y: height / 2, yDistance: -1550, speed: 1300, gestureSourceType: mobiel ? "touch" : "mouse" });
      await wacht(150);
    });
    await page.evaluate(() => scrollTo(0, 0));
    await wacht(300);
    await meet("tabs", async () => {
      const tabs = page.getByRole("tab");
      await tabs.nth(1).click();
      await tabs.first().click();
      await wacht(350);
    });
    let bladSlepen = { status: "Niet van toepassing op het zijpaneel zonder sleepgreep" };
    if (mobiel) {
      await page.locator(".leesinstellingen summary").click();
      await page.getByRole("button", { name: "Bronnen", exact: true }).click();
      const blad = page.locator(".sheet");
      const greep = blad.locator(".grab");
      await greep.waitFor({ state: "visible" });
      await blad.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      // Op de merge-base is de greep decoratief en blijft verticale paninvoer bij de browser.
      if (await greep.evaluate((el) => getComputedStyle(el).touchAction) !== "none") {
        bladSlepen = { status: "Niet van toepassing op de decoratieve sleepgreep" };
      } else {
        const begin = await blad.evaluate((el) => el.getBoundingClientRect().top);
        const { x, y, width: grw, height: grh } = await greep.boundingBox();
        const raakX = Math.round(x + grw / 2), raakY = Math.round(y + grh / 2);
        const afstand = 64;
        const raak = (type, d) => cdp.send("Input.dispatchTouchEvent", {
          type, touchPoints: d === undefined ? [] : [{ x: raakX, y: raakY + d }],
        });
        await meet("bladSlepen", async () => {
          await raak("touchStart", 0);
          for (let d = 8; d <= afstand; d += 8) await raak("touchMove", d);
          const verplaatsing = await page.waitForFunction(({ begin, afstand }) => {
            const verschil = document.querySelector(".sheet").getBoundingClientRect().top - begin;
            return Math.abs(verschil - afstand) < 1 && verschil;
          }, { begin, afstand }, { timeout: 2000 });
          bladSlepen = { status: "Gemeten", verplaatsingPx: await verplaatsing.jsonValue() };
        });
        await raak("touchEnd");
        await blad.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      }
      await page.keyboard.press("Escape");
      await blad.waitFor({ state: "detached" });
    }
    const link = page.locator(".rij:not(.besproken-herhaal) .verhaal-link").first();
    await link.scrollIntoViewIfNeeded();
    await wacht(300);
    await meet("kaartreis", async () => {
      await link.click();
      await page.locator(".detail").waitFor();
      await wacht(620);
      await page.goBack();
      await link.waitFor();
      await wacht(620);
    });
    const klaar = new Promise((eind) => cdp.once("Tracing.tracingComplete", eind));
    await cdp.send("Tracing.end");
    await klaar;
    for (const [naam, resultaat] of Object.entries(metingen)) {
      const van = events.find((e) => e.name === naam + "-start").ts;
      const tot = events.find((e) => e.name === naam + "-stop").ts;
      resultaat.gedropt = events.filter((e) => e.name === "DroppedFrame" && e.ts >= van && e.ts <= tot).length;
    }
    const desktopFrametijdDoel = toets120Hz && !mobiel && cpu === 1
      ? Object.values(metingen).every((m) => m.maxMs <= 8.3) : null;
    console.log(JSON.stringify({ chrome: browser.version(), width, colorScheme, cpu, verversing, desktopFrametijdDoel, bladSlepen, metingen }));
    await writeFile(resolve(uitvoer, `${width}-${colorScheme}-${cpu}.json`), JSON.stringify({ traceEvents: events }));
    await page.close();
  }
} finally {
  await browser.close();
}
