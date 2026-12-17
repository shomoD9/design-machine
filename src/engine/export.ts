/*
 * export.ts — turns rendered canvases into PNG and GIF bytes (base64 strings).
 *
 * Used by src/render/page.ts for headless renders and by the app's stage when the user exports
 * an edited piece. `renderAll` renders one piece fully (all frames for a GIF) and returns the
 * encoded file plus the render result of the cover frame.
 */

import { GIFEncoder, quantize, applyPalette } from "gifenc";
import { renderPiece, RenderJob } from "./runtime";
import type { RenderResult } from "./types";

export function pngB64(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL("image/png").split(",")[1];
}

function bytesB64(bytes: Uint8Array): string {
  let s = "";
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CH)));
  return btoa(s);
}

export interface Encoded { png: string; gif?: string; result: RenderResult }

/**
 * Render a piece; for GIF pieces render every frame and encode them. The PNG, the checks and the stats come
 * from the cover frame (piece.json "cover", default 0). `frame` renders that one frame only, with no GIF
 * (graphic render --frame N). The canvas is left showing the still, so the caller's preview and stats match it.
 */
export async function renderAll(job: RenderJob, opts: { frame?: number } = {}): Promise<Encoded> {
  const isGif = job.meta.format === "gif";
  const frames = isGif ? job.meta.frames ?? 48 : 1;
  const c = opts.frame ?? job.meta.cover ?? 0;
  const cover = Math.max(0, Math.min(frames - 1, Math.round(c > 0 && c < 1 ? c * frames : c)));
  const result = await renderPiece({ ...job, frame: cover });
  const png = pngB64(job.canvas);
  if (!isGif || result.error || opts.frame !== undefined) return { png, result };
  const delay = Math.round(1000 / (job.meta.fps ?? 24));
  const colors = Math.max(2, Math.min(256, Math.round(job.meta.colors ?? 256)));
  const [w, h] = job.meta.size;
  const gif = GIFEncoder();
  const ctx = job.canvas.getContext("2d", { willReadFrequently: true })!;
  // Keep the cover frame's pixels: it is not rendered twice, and the canvas ends on it.
  const stillData = ctx.getImageData(0, 0, w, h);
  for (let f = 0; f < frames; f++) {
    if (f !== cover) await renderPiece({ ...job, frame: f });
    else ctx.putImageData(stillData, 0, 0);
    const { data } = ctx.getImageData(0, 0, w, h);
    // One palette per frame keeps colour accurate; piece.json "colors" caps it for smaller files.
    const palette = quantize(data, colors);
    const index = applyPalette(data, palette);
    gif.writeFrame(index, w, h, { palette, delay });
  }
  // Leave the still on the canvas for the preview, the JPEG and the image stats.
  ctx.putImageData(stillData, 0, 0);
  gif.finish();
  return { png, gif: bytesB64(gif.bytes()), result };
}
