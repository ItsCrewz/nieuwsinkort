import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { feitGroepen, type MeetKaart } from "../../src/feitdubbelmeting";

const opnamen: Record<string, MeetKaart[]> = JSON.parse(readFileSync("tests/fixtures/1616/bankkaarten-1607.json", "utf8"));
const uitval = ["0jkcp39h", "2jxi8osr", "47rnyg36", "4emnoqdw", "alun5j1l"];

for (const [tijd, kaarten] of Object.entries(opnamen)) {
  for (const invoer of [kaarten, [...kaarten].reverse()]) {
    const groepen = feitGroepen(invoer);
    assert.deepEqual(groepen.map((groep) => [groep.soort, [...groep.ids].sort()]), [["bankuitval", uitval]], tijd);
  }
}
