/*
 * content-types.ts lists the types Chrome and Electron need for local render files.
 * src/render/file-server.ts and src/main/files.ts use it for their respective transports.
 */
export const TYPES: Record<string, string> = {
  ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".html": "text/html",
  ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".ttf": "font/ttf", ".otf": "font/otf", ".woff2": "font/woff2",
  ".woff": "font/woff", ".avif": "image/avif",
};
