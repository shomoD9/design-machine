/* Draws the pictures that scripts/server-smoke.sh gives to "desma cut-out", so that the repository needs no photographs:
   node scripts/cut-pictures.mjs FOLDER. They show shaded balls on a ground under a sky, which Vision takes for subjects. */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const folder = process.argv[2];

// A PNG of `channels` numbers a pixel: 1 for grey, 3 for colour, 4 with transparency. at(x, y) gives them from 0 to 255.
function png(w, h, channels, depth, at) {
  const bytes = depth / 8, row = 1 + w * channels * bytes, raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    at(x, y).forEach((value, c) => {
      const place = y * row + 1 + (x * channels + c) * bytes;
      if (depth === 16) raw.writeUInt16BE(Math.round(value * 257), place); else raw[place] = Math.round(value);
    });
  }
  const part = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]), ends = Buffer.alloc(8);
    ends.writeUInt32BE(data.length, 0);
    ends.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = depth;
  head[9] = { 1: 0, 3: 2, 4: 6 }[channels];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", deflateSync(raw)), part("IEND", Buffer.alloc(0))]);
}

// The colour at a point of a scene. Places and sizes are parts of its width and height.
const scene = (w, h, balls) => (x, y) => {
  const down = y / h;
  let color = down < 0.62 ? [150 + 60 * down, 185 + 40 * down, 225] : [120 - 40 * (down - 0.62), 135 - 40 * (down - 0.62), 95];
  for (const { cx, cy, r, tint } of balls) {
    const dx = (x - cx * w) / (r * h), dy = (y - cy * h) / (r * h), far = dx * dx + dy * dy;
    if (far > 1) continue;
    // Light from the upper left.
    const light = 0.25 + 0.75 * Math.max(0, (-0.5 * dx - 0.6 * dy + 0.62 * Math.sqrt(1 - far)));
    color = tint.map(value => Math.min(255, value * light + 40 * light ** 8));
  }
  return color;
};
const red = { cx: 0.28, cy: 0.6, r: 0.24, tint: [225, 50, 40] }, blue = { cx: 0.74, cy: 0.62, r: 0.2, tint: [40, 80, 220] };
const middle = { cx: 0.5, cy: 0.55, r: 0.33, tint: [225, 50, 40] };
const save = (name, file) => writeFileSync(`${folder}/${name}`, file);
const two = scene(800, 600, [red, blue]), one = scene(400, 300, [middle]), small = scene(20, 20, [middle]);

save("two.png", png(800, 600, 3, 8, two));
save("sky.png", png(400, 300, 3, 8, scene(400, 300, [])));
save("grey.png", png(400, 300, 1, 8, (x, y) => [one(x, y).reduce((sum, value) => sum + value, 0) / 3]));
save("deep.png", png(400, 300, 3, 16, one));
save("tiny.png", png(20, 20, 3, 8, small));
// The left part of it is transparent already, a piece of the ball included.
save("clear.png", png(400, 300, 4, 8, (x, y) => [...one(x, y), x < 160 ? 0 : 255]));
save("broken.png", png(400, 300, 3, 8, one).subarray(0, 24));
save("drawing.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><circle r="4"/></svg>');

// sips is part of macOS. A phone stores a picture as its sensor saw it, with a note that says how to turn it.
const sips = (...args) => execFileSync("/usr/bin/sips", args, { stdio: "ignore" });
sips("-s", "format", "jpeg", "-s", "formatOptions", "95", `${folder}/two.png`, "--out", `${folder}/two.jpg`);
sips("-m", "/System/Library/ColorSync/Profiles/Generic CMYK Profile.icc", `${folder}/two.jpg`, "--out", `${folder}/ink.jpg`);
sips("-z", "5478", "7304", `${folder}/two.jpg`, "--out", `${folder}/large.jpg`);
const jpeg = readFileSync(`${folder}/two.jpg`);
// One entry of Exif: orientation 6, a quarter turn to the right.
const note = Buffer.from("457869660000" + "4d4d002a00000008" + "0001" + "011200030000000100060000" + "00000000", "hex"), size = Buffer.alloc(2);
size.writeUInt16BE(note.length + 2);
save("turned.jpg", Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), size, note, jpeg.subarray(2)]));
