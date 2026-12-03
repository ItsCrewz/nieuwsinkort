import assert from "node:assert/strict";
import { uniekeBeelden } from "../src/beeld";

const foto = "https://example.nl/nieuws/google-pixel-9.jpg";
const metQuery = `${foto}?width=1200&bron=nieuws`;
const ander = "https://example.nl/nieuws/andere-foto.jpg";
const uitgesloten = [
  "https://example.nl/pixel.png?event=1",
  "https://example.nl/track/1x1.png",
  "https://example.nl/nieuws/foto.jpg?width=120",
  "https://example.nl/placeholder.jpg",
  "https://example.nl/fallback.jpg",
  "https://example.nl/logo.png",
];
assert.deepEqual(uniekeBeelden([foto]), [foto]);
assert.deepEqual(uniekeBeelden([metQuery]), [metQuery]);
assert.deepEqual(uniekeBeelden(uitgesloten), []);
assert.deepEqual(uniekeBeelden([ander, metQuery, foto, ...uitgesloten, ander]), [ander, metQuery]);
console.log("✓ Pixel-nieuwsfoto, tracking en ontdubbeling (#971)");
