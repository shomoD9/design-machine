#!/usr/bin/env node
/* Stands in for WebKit in server-smoke.sh and make-extension_test.sh. The real renderer protocol still passes through desma. */
import { crc32, deflateSync } from "node:zlib";
import { setTimeout as sleep } from "node:timers/promises";

const address = new URL(process.argv[2]);
const enter = await fetch(address, { redirect: "manual" });
const cookie = enter.headers.get("set-cookie").split(";")[0];
// The current server sends the page with the cookie. Accept the older redirect for comparisons.
const moved = enter.headers.get("location");
const key = moved ? new URL(moved, address).searchParams.get("key") : new URLSearchParams(address.hash.slice(1)).get("key");
const request = (path, options = {}) => fetch(new URL(path, address), { ...options, headers: { ...options.headers, Cookie: cookie } });
await enter.text();
if (moved) await (await request(moved)).text();
const stream = await request("/api/draw?key=" + key);
// Produce a valid solid PNG with the requested dimensions. Pixel appearance is tested by the real renderer smoke check.
function pngOf(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  function chunk(type, data = Buffer.alloc(0)) {
    const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), crc = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, crc]);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.alloc((width + 1) * height))), chunk("IEND"),
  ]);
}

// Read the drawing that the server captured. A later apply must leave these facts unchanged.
let buffer = "";
for await (const chunk of stream.body.pipeThrough(new TextDecoderStream())) {
  buffer += chunk;
  let end;
  while ((end = buffer.indexOf("\n\n")) >= 0) {
    const frame = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    if (frame.startsWith("event: stop")) process.exit(0);
    if (!frame.startsWith("event: draw")) continue;
    const { id } = JSON.parse(frame.split("\n").find(line => line.startsWith("data: ")).slice(6));
    const job = await (await request("/api/draw/" + id)).json();
    const page = job.design.pages.find(page => page.id === job.page) ?? job.design.pages[0];
    await sleep(200);
    const width = Math.min(job.width || page.w, page.w);
    const png = pngOf(width, Math.max(1, Math.round(width * page.h / page.w)));
    const body = Buffer.concat([Buffer.from(JSON.stringify({ type: "image/png", facts: [`snapshot ${page.id} ${page.bg}`] }) + "\n"), png]);
    const answer = await request("/api/answers/" + id, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body });
    if (!answer.ok) process.exit(1);
  }
}
