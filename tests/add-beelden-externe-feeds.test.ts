import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const dir = mkdtempSync(join(tmpdir(), "beelden-feeds-"));
try {
  const feeds = join(dir, "feeds.json"), data = join(dir, "data.json"), preload = join(dir, "fetch.mjs"), calls = join(dir, "calls.json");
  writeFileSync(feeds, JSON.stringify([
    { naam: "oud", werkt: true, cat: "nl", url: "https://kg.meowing.de/account/atom.xml" },
    { naam: "nieuws", werkt: true, cat: "nl", url: "https://example.test/feed" },
  ]));
  writeFileSync(data, JSON.stringify({ items: [] }));
  writeFileSync(preload, `import { appendFileSync } from "node:fs";\nglobalThis.fetch = async (url) => { appendFileSync(${JSON.stringify(calls)}, String(url) + "\\n"); return new Response("<rss><channel></channel></rss>"); };\n`);
  const resultaat = spawnSync(process.execPath, ["--import", preload, "scripts/add-beelden.mts", data], {
    env: { ...process.env, FEEDS_JSON: feeds }, encoding: "utf8",
  });
  assert.equal(resultaat.status, 0, resultaat.stderr);
  assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"), ["https://example.test/feed"]);
  assert.match(resultaat.stdout, /feeds 1 gelezen/);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
