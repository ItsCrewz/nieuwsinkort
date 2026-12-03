import { readFile } from "node:fs/promises";
import { meetBronlinkReeks } from "./bronlink-reeks.mjs";

if (process.argv.length !== 3) throw new Error("Gebruik: node scripts/meet-bronlink-reeks.mjs <bestand.json>");
const reeks = JSON.parse(await readFile(process.argv[2], "utf8"));
console.log(JSON.stringify(meetBronlinkReeks(reeks), null, 2));
