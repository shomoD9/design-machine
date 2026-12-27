/* Builds the files a person downloads: a PDF with one picture per page, and a zip of several files. Both are written byte by
   byte here, because the editor has no packages and no build step. Pure functions from bytes to bytes. The editor's interface
   calls them after exportPage in engine.js has drawn the pages. test/files.test.js tests them. */
const encoder = new TextEncoder();

function join(chunks) {
  const whole = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) { whole.set(chunk, at); at += chunk.length; }
  return whole;
}

/* ---- PDF ---- */

// A PDF measures in points, 72 to the inch, and 150 design pixels are one inch.
const points = px => Number((px * 72 / 150).toFixed(4));

// Text outside a page's content is stored as UTF-16 with a mark in front. In hexadecimal it needs no escaping.
const utf16 = text => `<FEFF${Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, "0")).join("").toUpperCase()}>`;

// Each page is { w, h, jpeg, pw, ph }: its design size in pixels, the JPEG's bytes as a Uint8Array, and the JPEG's own size in
// pixels. A canvas always makes a JPEG of three colours, which is what the picture object says.
export function pdf(pages, title = "") {
  const chunks = [], offsets = [];
  let length = 0;
  const write = part => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  // Objects are numbered in the order they are written, and the table at the end says at which byte each one starts.
  const object = (...parts) => {
    offsets.push(length);
    write(`${offsets.length} 0 obj\n`);
    parts.forEach(write);
    write("\nendobj\n");
  };

  // The four high bytes in the second line tell other programs that this is not a text file.
  write("%PDF-1.4\n%");
  write(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3]));
  write("\n");

  // The catalogue, the list of pages and the title come first. Each page then takes three objects, starting at number 4.
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(" ")}] >>`);
  object(`<< /Title ${utf16(String(title))} >>`);
  pages.forEach(({ w, h, jpeg, pw, ph }, i) => {
    const number = 4 + i * 3, width = points(w), height = points(h);
    object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${number + 1} 0 R /Resources << /XObject << /Picture ${number + 2} 0 R >> >> >>`);
    // A picture is one unit wide and high until the page scales it, here to the whole page.
    const content = `q ${width} 0 0 ${height} 0 0 cm /Picture Do Q`;
    object(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    object(`<< /Type /XObject /Subtype /Image /Width ${pw} /Height ${ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, "\nendstream");
  });

  // Every line of the table is 20 bytes, which is how a reader finds an object without reading the ones before it.
  const table = length;
  write(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`);
  write(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  return join(chunks);
}

/* ---- Zip ---- */

// The checksum a zip keeps for each file, one byte at a time through a table of 256.
const checks = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(bytes) {
  let sum = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) sum = checks[(sum ^ bytes[i]) & 255] ^ (sum >>> 8);
  return (sum ^ 0xffffffff) >>> 0;
}

// The second "Page 1.png" becomes "Page 1 2.png". The Mac takes "page 1" and "Page 1" for one name, and also two ways of
// writing the same accent, so names are compared without those differences.
function unique(names) {
  const taken = new Set(), key = name => name.normalize("NFC").toLowerCase();
  return names.map(name => {
    const [, stem, ending] = /^(.*?)(\.[a-z0-9]{1,8})?$/is.exec(name);
    let next = name;
    for (let n = 2; taken.has(key(next)); n++) next = `${stem} ${n}${ending ?? ""}`;
    taken.add(key(next));
    return next;
  });
}

// Little-endian numbers of two or four bytes, in the order given.
function numbers(...fields) {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(view.buffer);
}

// Files are [{ name, data }] with their bytes as a Uint8Array. PNG, JPEG and PDF are compressed already, so they are stored as they are.
// `when` is the date the unpacked files show.
export function zip(files, when = new Date()) {
  const names = unique(files.map(file => String(file.name))), body = [], directory = [];
  const time = when.getHours() << 11 | when.getMinutes() << 5 | when.getSeconds() >> 1;
  const date = Math.max(0, when.getFullYear() - 1980) << 9 | when.getMonth() + 1 << 5 | when.getDate();
  let at = 0;
  files.forEach(({ data }, i) => {
    const name = encoder.encode(names[i]);
    // Version 2.0, names in UTF-8, stored. Both headers of a file hold these fields.
    const shared = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, date], [4, crc32(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    const header = numbers([4, 0x04034b50], ...shared);
    body.push(header, name, data);
    directory.push(numbers([4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), name);
    at += header.length + name.length + data.length;
  });
  // The directory at the end lists every file and where it starts. The last record says where the directory is.
  const list = join(directory);
  return join([...body, list, numbers([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, list.length], [4, at], [2, 0])]);
}
