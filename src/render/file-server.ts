/*
 * file-server.ts serves render.html, bundled fonts and absolute piece files to Chrome.
 * chrome.ts owns its lifetime. page.ts uses the token-prefixed bases to load render inputs.
 */

import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { posix, win32 } from "node:path";
import { TYPES } from "./content-types";

/** Windows drive paths need a leading slash. UNC paths retain both slashes before the share. */
export function pieceUrlPath(dir: string, platform = process.platform) {
  if (platform !== "win32") return dir;
  const slashes = dir.replace(/\\/g, "/");
  return slashes.startsWith("//") ? slashes : "/" + slashes;
}

/** Decode individual segments before checking for traversal. Do not let URL parsing hide dot segments. */
function decodedPath(raw: string) {
  try {
    const parts = raw.split("/").map(decodeURIComponent);
    if (parts.some((part) => part === "." || part === ".." || /[\/\\\0]/.test(part))) return undefined;
    return parts.join("/");
  } catch {
    return undefined;
  }
}

export function localFilePath(raw: string, platform = process.platform): string | undefined {
  const decoded = decodedPath(raw);
  if (!decoded?.startsWith("/")) return undefined;
  if (platform !== "win32") return posix.normalize(decoded);
  const drive = /^\/[a-z]:\//i.test(decoded);
  // Require a drive root or an ordinary UNC share. Reject device paths and alternate streams.
  if (!drive && !/^\/\/[^/]+\/[^/]+\//.test(decoded)) return undefined;
  const tail = drive ? decoded.slice(4) : decoded.slice(2);
  if (/[<>:"|?*]/.test(tail) || tail.split("/").some((part) => /[ .]$/.test(part))) return undefined;
  const normalized = win32.normalize(drive ? decoded.slice(1) : decoded);
  return win32.isAbsolute(normalized) ? normalized : undefined;
}

export async function startFileServer(dist: string, fonts: string) {
  const paths = process.platform === "win32" ? win32 : posix;
  const tokenPath = "/" + randomBytes(24).toString("hex");
  let host: string;
  const server = createServer(async (req, res) => {
    const notFound = () => { res.writeHead(404, { "cache-control": "no-store" }).end(); };
    const raw = req.url?.split("?", 1)[0];
    // The URL is a local capability. A foreign Host or a missing token exposes no files.
    if (req.method !== "GET" || req.headers.host !== host || !raw?.startsWith(tokenPath + "/")) return notFound();
    const route = raw.slice(tokenPath.length).replace(/^\/r[0-9a-z]+(?=\/files\/)/, "");
    let file: string | undefined;
    if (route === "/dist/render.html" || route === "/dist/render.js") {
      file = paths.join(dist, paths.basename(route));
    } else if (route.startsWith("/fonts/")) {
      const name = decodedPath(route.slice("/fonts/".length));
      if (name && !name.startsWith("/") && !name.includes(":")) file = paths.join(fonts, name);
    } else if (route.startsWith("/files/")) {
      file = localFilePath(route.slice("/files".length));
    }
    if (!file) return notFound();
    try {
      // Refuse directories and special files; in particular, opening a FIFO must not block the renderer.
      const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK);
      let data: Buffer;
      try {
        if (!(await handle.stat()).isFile()) return notFound();
        data = await handle.readFile();
      } finally {
        await handle.close();
      }
      res.writeHead(200, {
        "content-type": TYPES[paths.extname(file).toLowerCase()] ?? "application/octet-stream",
        "cache-control": "no-store",
      }).end(data);
    } catch {
      notFound();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  host = "127.0.0.1:" + (server.address() as AddressInfo).port;
  const base = "http://" + host + tokenPath;
  return {
    pageUrl: base + "/dist/render.html", fileBase: base + "/files", fontBase: base + "/fonts/",
    // Node 18 keeps idle HTTP connections open after close() unless they are closed explicitly.
    close: () => { server.close(); server.closeAllConnections(); },
  };
}
