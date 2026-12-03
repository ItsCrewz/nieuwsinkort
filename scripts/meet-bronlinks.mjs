import { readFile } from "node:fs/promises";
import { meetBronlinks } from "./bronlink-meting.mjs";

if (process.argv.length !== 3) throw new Error("Gebruik: node scripts/meet-bronlinks.mjs <bestand.json>");
const invoer = JSON.parse(await readFile(process.argv[2], "utf8"));
console.log(JSON.stringify(meetBronlinks(invoer.items, invoer.resultaten), null, 2));
