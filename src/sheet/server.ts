/*
 * server.ts — the local sheet server: serves review sheets with the sheet runtime injected, and saves comments.
 *
 * One module, two hosts: the app's main process (src/main/app.ts) starts it for the stage's iframe, and
 * `graphic serve` (cli.ts) starts it for a browser tab when the app is closed. Plain Node `http`, 127.0.0.1 only,
 * with a token made per run as the first path segment, so only pages this process handed out can reach it.
 *
 * Routes under /<token>:
 *   GET  /<abs path>/rounds/<nn>/        the round's sheet.html, with the runtime and its settings injected
 *   GET  /<abs path>                     any file inside the workspace or inside a piece (a folder with rounds/):
 *                                        a round's img/ copies, and the latest programs and assets for Tweaks
 *   GET  /_/runtime.js, /_/engine.js     the sheet runtime (runtime.tsx) and the engine bundle for the page
 *   GET  /_/fonts/<file>                 the studio's fonts, so the engine and the runtime load them over HTTP
 *   POST /_/comment                      { round: <abs round dir>, id, patch } → comments.json (round.ts)
 *   GET  /_/ping                         a liveness check for cli.ts
 */

import * as http from "http";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { latestRound, writeComment } from "./round";
import { localFilePath, pieceUrlPath } from "../render/file-server";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
  ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".avif": "image/avif", ".ttf": "font/ttf", ".otf": "font/otf",
  ".woff": "font/woff", ".woff2": "font/woff2", ".mp4": "video/mp4", ".webm": "video/webm", ".txt": "text/plain",
};

export interface SheetServer { url: string; token: string; port: number; close: () => void }

export interface SheetServerOpts {
  /** The workspace (~/DesignMachine); files anywhere inside it may be served. */
  root: string;
  /** The studio folder (the checkout, or the app's Resources/app): dist/ and fonts/ come from here. */
  studio: string;
  port?: number;
  /** Called on every request; `graphic serve` uses it to stop after a long idle spell. */
  onRequest?: () => void;
}

/** A path is served when it lies in the workspace, or in a piece (any folder above it that holds rounds/). */
function allowed(abs: string, root: string): boolean {
  if (abs === root || abs.startsWith(root + path.sep)) return true;
  let dir = path.dirname(abs);
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, "rounds"))) return true;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return false;
}

/**
 * The base look under a sheet, so a page with no styles of its own sits on the app's ground in the viewer's theme.
 * Wrapped in :where() so any rule the agent writes wins.
 */
const BASE_STYLE = `<style data-dm>
:where(html){background:#ECE5D3;color:#1B1A17;font:15px/1.42 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
@media (prefers-color-scheme: dark){:where(html){background:#1B1A17;color:#ECE5D3}}
::-webkit-scrollbar{width:12px;height:12px}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
::-webkit-scrollbar-thumb{background:#B3AB97;border:3px solid transparent;border-radius:6px;background-clip:content-box}
@media (prefers-color-scheme: dark){::-webkit-scrollbar-thumb{background-color:#514C42}}
</style>`;

/** Insert the settings, base look and runtime into a sheet: settings and look in <head>, the runtime at the end of <body>. */
function inject(html: string, settings: object, token: string): string {
  const head = `${BASE_STYLE}\n<script>window.__DM=${JSON.stringify(settings).replace(/</g, "\\u003c")}</script>`;
  const tail = `<script type="module" src="/${token}/_/runtime.js"></script>`;
  html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + "\n" + head) : head + "\n" + html;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, tail + "\n</body>") : html + "\n" + tail;
}

export function startSheetServer(o: SheetServerOpts): Promise<SheetServer> {
  const token = crypto.randomBytes(9).toString("base64url");
  const root = path.resolve(o.root);
  const dist = path.join(o.studio, "dist"), fonts = path.join(o.studio, "fonts");

  const send = (res: http.ServerResponse, code: number, body: string | Buffer, type = "text/plain; charset=utf-8") => {
    res.writeHead(code, { "content-type": type, "cache-control": "no-store", "access-control-allow-origin": "*" });
    res.end(body);
  };
  const sendFile = (res: http.ServerResponse, file: string) => {
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, "Not found");
      send(res, 200, buf, TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream");
    });
  };

  const server = http.createServer((req, res) => {
    o.onRequest?.();
    const u = new URL(req.url ?? "/", "http://127.0.0.1");
    const parts = u.pathname.split("/");
    if (parts[1] !== token) return send(res, 403, "Forbidden");
    const rest = "/" + parts.slice(2).join("/");

    // ----- harness routes -----
    if (rest === "/_/ping") return send(res, 200, "ok");
    if (rest === "/_/runtime.js") return sendFile(res, path.join(dist, "sheet-runtime.js"));
    if (rest === "/_/engine.js") return sendFile(res, path.join(dist, "sheet-engine.js"));
    if (rest.startsWith("/_/fonts/")) {
      const f = path.join(fonts, path.basename(decodeURIComponent(rest.slice(9))));
      return sendFile(res, f);
    }
    if (rest === "/_/comment" && req.method === "POST") {
      let body = "";
      req.on("data", (d) => { body += d; if (body.length > 1e6) req.destroy(); });
      req.on("end", () => {
        try {
          const { round, id, patch } = JSON.parse(body);
          const dir = path.resolve(String(round));
          if (!allowed(path.join(dir, "comments.json"), root)) return send(res, 403, "Forbidden");
          send(res, 200, JSON.stringify(writeComment(dir, String(id), patch ?? {})), "application/json");
        } catch (e: any) {
          send(res, 409, JSON.stringify({ error: String(e?.message ?? e) }), "application/json");
        }
      });
      return;
    }

    // Use native paths for disk and a slash-separated path for the round URL and runtime.
    let abs: string;
    try {
      const file = process.platform === "win32" ? localFilePath(rest) : path.resolve(decodeURIComponent(rest));
      if (!file) return send(res, 400, "Bad path");
      abs = path.resolve(file);
    } catch { return send(res, 400, "Bad path"); }
    const m = pieceUrlPath(abs).match(/^(.*)\/rounds\/(\d+)(\/sheet\.html)?$/);
    if (m && (rest.endsWith("/") || m[3])) {
      // A round's folder: its sheet, with the runtime. `latest` decides whether comments and Tweaks are live.
      const roundPath = m[3] ? path.dirname(abs) : abs;
      const pieceDir = path.dirname(path.dirname(roundPath));
      const n = parseInt(m[2], 10);
      if (!allowed(path.join(roundPath, "sheet.html"), root)) return send(res, 403, "Forbidden");
      return fs.readFile(path.join(roundPath, "sheet.html"), "utf8", (err, html) => {
        if (err) return send(res, 404, "No sheet in this round");
        const latest = latestRound(pieceDir);
        const settings = { base: "/" + token, piece: pieceUrlPath(pieceDir), round: roundPath, n, latest: latest === n, newest: latest };
        send(res, 200, inject(html, settings, token), TYPES[".html"]);
      });
    }
    if (m && !rest.endsWith("/")) {
      // ".../rounds/02" without the slash: redirect, so the sheet's relative links (img/...) resolve inside the round.
      res.writeHead(302, { location: u.pathname + "/" + u.search });
      return res.end();
    }
    if (!allowed(abs, root)) return send(res, 403, "Forbidden");
    sendFile(res, abs);
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(o.port ?? 0, "127.0.0.1", () => {
      const port = (server.address() as any).port as number;
      resolve({ url: `http://127.0.0.1:${port}/${token}`, token, port, close: () => server.close() });
    });
  });
}

/** The address of a round's sheet on a running server: <url>/<abs piece path>/rounds/<nn>/. */
export function sheetUrl(serverUrl: string, roundPath: string): string {
  return serverUrl + pieceUrlPath(path.resolve(roundPath)).split("/").map(encodeURIComponent).join("/") + "/";
}
