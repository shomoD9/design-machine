/* Tests the PDF and zip writers in web/files.js by reading their bytes back. test/index.js loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { crc32 } from "node:zlib";
import { pdf, zip } from "../web/files.js";

const text = bytes => Buffer.from(bytes).toString("latin1");
// Stand-ins for JPEGs. The bytes include words a careless reader or writer would trip over.
const jpeg = (size, seed) => Uint8Array.from({ length: size }, (_, i) => (i * 31 + seed * 17) % 256);
const page = (w, h, seed, size = 500) => ({ w, h, jpeg: jpeg(size, seed), pw: w * 2, ph: h * 2 });

// Find objects the way a PDF reader does: from the end of the file to the table, and from the table to each object.
function read(bytes) {
  const file = text(bytes), start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(file)[1]);
  const [, count] = /^xref\n0 (\d+)\n/.exec(file.slice(start));
  const first = start + `xref\n0 ${count}\n`.length, objects = [null];
  assert.equal(file.slice(first, first + 20), "0000000000 65535 f \n");
  for (let i = 1; i < count; i++) {
    const row = file.slice(first + i * 20, first + i * 20 + 20);
    assert.match(row, /^\d{10} 00000 n \n$/);
    const at = Number(row.slice(0, 10)), head = `${i} 0 obj\n`;
    assert.equal(file.slice(at, at + head.length), head, `object ${i} is not where the table says`);
    objects.push(at + head.length);
  }
  assert.equal(file.slice(first + count * 20, first + count * 20 + 8), "trailer\n");
  // A stream is as long as it says and ends right after.
  const stream = i => {
    const [head, length] = /^<<.*?\/Length (\d+) >>\nstream\n/s.exec(file.slice(objects[i])), from = objects[i] + head.length;
    assert.equal(file.slice(from + Number(length), from + Number(length) + 18), "\nendstream\nendobj\n");
    return bytes.slice(from, from + Number(length));
  };
  return { file, count: Number(count), stream, object: i => file.slice(objects[i], file.indexOf("\nendobj", objects[i])) };
}

test("a PDF has one full-page picture per page, at 150 pixels to the inch", () => {
  const pages = [page(1240, 1754, 1), page(1080, 1080, 2, 4001), page(333.3, 100, 3, 1)], { file, count, stream, object } = read(pdf(pages, "Tide"));
  assert.ok(file.startsWith("%PDF-1.4\n%"));
  assert.equal(count, 1 + 3 + 3 * 3);
  assert.match(file, /trailer\n<< \/Size 13 \/Root 1 0 R \/Info 3 0 R >>/);
  assert.equal(object(2), "<< /Type /Pages /Count 3 /Kids [4 0 R 7 0 R 10 0 R] >>");
  assert.match(object(4), /\/MediaBox \[0 0 595\.2 841\.92\] \/Contents 5 0 R .*\/Picture 6 0 R/);
  assert.match(object(7), /\/MediaBox \[0 0 518\.4 518\.4\]/);
  assert.match(object(10), /\/MediaBox \[0 0 159\.984 48\]/);
  assert.equal(text(stream(5)), "q 595.2 0 0 841.92 0 0 cm /Picture Do Q");
  pages.forEach((one, i) => {
    assert.deepEqual(stream(6 + i * 3), one.jpeg);
    assert.match(object(6 + i * 3), new RegExp(`/Width ${one.pw} /Height ${one.ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`));
  });
});

test("a PDF title survives accents, other scripts, brackets and emoji", () => {
  for (const title of ["Été à Kraków", "জোয়ার (draft) \\ 日本語", "Tide 🌊", ""]) {
    const [, hex] = /^<< \/Title <FEFF([0-9A-F]*)> >>$/.exec(read(pdf([page(10, 10, 1)], title)).object(3));
    assert.equal(Buffer.from(hex, "hex").swap16().toString("utf16le"), title);
  }
  assert.match(read(pdf([page(10, 10, 1)])).object(3), /<FEFF>/);
});

// Read a zip from its last record to the directory, and from there to each file.
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), end = bytes.length - 22, decoder = new TextDecoder("utf-8", { fatal: true });
  assert.equal(view.getUint32(end, true), 0x06054b50);
  const count = view.getUint16(end + 10, true), list = [];
  let at = view.getUint32(end + 16, true);
  assert.equal(at + view.getUint32(end + 12, true), end);
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const [flags, method] = [view.getUint16(at + 8, true), view.getUint16(at + 10, true)], [sum, packed, size] = [16, 20, 24].map(by => view.getUint32(at + by, true));
    const long = view.getUint16(at + 28, true), from = view.getUint32(at + 42, true), name = decoder.decode(bytes.slice(at + 46, at + 46 + long));
    assert.deepEqual([flags, method, packed], [0x0800, 0, size]);
    // The file's own header repeats what the directory says about it.
    assert.equal(view.getUint32(from, true), 0x04034b50);
    assert.deepEqual(bytes.slice(from + 4, from + 30), bytes.slice(at + 6, at + 32));
    assert.equal(decoder.decode(bytes.slice(from + 30, from + 30 + long)), name);
    const data = bytes.slice(from + 30 + long, from + 30 + long + size);
    assert.equal(sum, crc32(data));
    list.push({ name, data, time: view.getUint16(at + 12, true), date: view.getUint16(at + 14, true) });
    at += 46 + long;
  }
  assert.equal(at, end);
  return list;
}
const names = (...all) => unzip(zip(all.map(name => ({ name, data: new Uint8Array() })))).map(file => file.name);

test("a zip gives back every file with its checksum, name and date", () => {
  const files = [{ name: "Page 1.png", data: jpeg(70000, 1) }, { name: "Été/日本語 🌊.png", data: jpeg(3, 2) }, { name: "empty", data: new Uint8Array() }];
  const back = unzip(zip(files, new Date(2026, 11, 25, 22, 38, 41)));
  assert.deepEqual(back.map(({ name, data }) => ({ name, data })), files);
  assert.deepEqual(back.map(({ date, time }) => [(date >> 9) + 1980, date >> 5 & 15, date & 31, time >> 11, time >> 5 & 63, (time & 31) * 2])[0], [2026, 12, 25, 22, 38, 40]);
  assert.deepEqual(unzip(zip([])), []);
  // Bytes that sit in the middle of a larger buffer are read from where they start.
  assert.deepEqual(unzip(zip([{ name: "part", data: jpeg(100, 4).subarray(20, 30) }]))[0].data, jpeg(100, 4).slice(20, 30));
});

test("two files of the same name get different ones", () => {
  assert.deepEqual(names("Page 1.png", "Page 1.png", "Page 1.png"), ["Page 1.png", "Page 1 2.png", "Page 1 3.png"]);
  assert.deepEqual(names("Page 1.png", "Page 1.jpg", "Page 1", "Page 1"), ["Page 1.png", "Page 1.jpg", "Page 1", "Page 1 2"]);
  // A made-up name can itself be the next file's name.
  assert.deepEqual(names("A.png", "A.png", "A 2.png"), ["A.png", "A 2.png", "A 2 2.png"]);
  // The Mac's file system would put these on top of each other.
  assert.deepEqual(names("Tide.png", "tide.png", "\u00e9.png", "e\u0301.png"), ["Tide.png", "tide 2.png", "\u00e9.png", "e\u0301 2.png"]);
});
