/*
 * images.ts searches Commons and Openverse, downloads credited images and requests their contact sheet.
 * build.mjs bundles it for bin/graphic.js. test/images.test.mjs drives the command and
 * its ranking and filtering with offline fixtures.
 */
import { execFile } from "node:child_process";
import { link, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";
import { writeCandidateSheet, type RenderSheet } from "./image-sheet";

// Expose the generated piece to the offline layout tests through the existing CLI bundle.
export { candidateSheetPiece } from "./image-sheet";

type Source = "wikimedia" | "openverse";
type NativeFormat = "jpg" | "png" | "webp" | "gif";
type ImageFormat = NativeFormat | "tiff";
export interface ImageCandidate {
  source: Source;
  url: string;
  filename: string;
  format: ImageFormat | undefined;
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  page: string;
  width: number;
  height: number;
}
interface ImageOptions { min?: number; aspect?: number }
interface ImageSize { format: NativeFormat; width: number; height: number }
interface SearchLog { tried: string[]; archiveErrors: Set<string>; allSourcesOffline: boolean }
interface ImageCredit {
  file: string;
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  source: Source;
  page: string;
  width: number;
  height: number;
}

// Wikimedia asks automated clients to name themselves with a way to reach the project.
const USER_AGENT = "DesignMachine/0.4 (https://github.com/shomoD9/design-machine; graphic image)";
const TIMEOUT = 12_000;
const ATTEMPTS = 3;
// An agent waits on this command, so it must not stall. On 5 Dec two climb runs waited over five minutes
// because Wikimedia answered 429 with a long Retry-After. A request that is asked to wait longer than MAX_WAIT
// gives up, and once BUDGET has passed the command stops looking and returns the images it already has.
const MAX_WAIT = 5_000;
const BUDGET = 45_000;
let deadline = Infinity;
const exec = promisify(execFile);
const blockedWords = /\b(?:map|logo|diagram|chart|flag|coat[\s_-]+of[\s_-]+arms|icon|seal|signature|plan|scheme|graph|screenshot|svg|text|document|page)\b/i;

/** Give Commons labels and Openverse slugs a common rank and Creative Commons deed URL. */
function licenseInfo(label: string) {
  const license = label.trim().toLowerCase();
  if (/^(?:cc\s*)?0(?:\s+1\.0)?$/.test(license)) {
    return { rank: 0, url: "https://creativecommons.org/publicdomain/zero/1.0/" };
  }
  if (/^(?:public domain(?: mark)?|pdm)(?:\s+1\.0)?$/.test(license)) {
    return { rank: 0, url: "https://creativecommons.org/publicdomain/mark/1.0/" };
  }
  const match = /^(?:cc\s+)?(by(?:-sa)?)(?:\s+(\d+\.\d+)(?:\s+([a-z]{2,3}))?)?$/.exec(license);
  if (!match) return undefined;
  const [, kind, version, jurisdiction] = match;
  const base = "https://creativecommons.org/licenses/";
  return { rank: kind === "by" ? 1 : 2, url: version ? base + [kind, version, jurisdiction].filter(Boolean).join("/") + "/" : base };
}

export function filterImages(results: ImageCandidate[], { min = 1000 }: ImageOptions = {}) {
  return results.filter((image) =>
    image.format !== undefined &&
    Number.isFinite(image.width) && Number.isFinite(image.height) && Math.min(image.width, image.height) >= min &&
    licenseInfo(image.license) && !blockedWords.test((image.title + " " + image.filename).replace(/_/g, " ")),
  );
}

function titleKey(title: string) {
  return title.normalize("NFKC").replace(/\.(?:jpe?g|png|webp|gif|tiff?)$/i, "").trim().toLowerCase().replace(/[\s_]+/g, " ");
}

// A duplicate consumes no slot, so the same photo from both archives cannot displace a unique choice.
function uniqueImages() {
  const urls = new Set<string>();
  const titles = new Set<string>();
  return (image: ImageCandidate) => {
    const url = image.url.split("#")[0];
    const title = titleKey(image.title);
    if (urls.has(url) || (title && titles.has(title))) return false;
    urls.add(url);
    if (title) titles.add(title);
    return true;
  };
}

export function rankImages(results: ImageCandidate[], { aspect }: ImageOptions = {}) {
  // Archive position is the relevance signal. Keep each archive's order so an aspect match
  // cannot replace a harbour view with a lower-ranked close-up of crane gearing.
  const distance = (image: ImageCandidate) => aspect === undefined ? 0 : Math.abs(Math.log((image.width / image.height) / aspect));
  const shortSide = (image: ImageCandidate) => Math.min(image.width, image.height);
  const cost = (image: ImageCandidate) => distance(image) * 2 +
    (licenseInfo(image.license)?.rank ?? Infinity) * 0.3 - 0.3 * Math.min(1, shortSide(image) / 3000);
  const commons = results.filter((image) => image.source === "wikimedia");
  const openverse = results.filter((image) => image.source === "openverse");
  // Use aspect, licence and size to pick between the two top results, then alternate archives.
  const lanes = commons[0] && (!openverse[0] || cost(commons[0]) <= cost(openverse[0])) ?
    [commons, openverse] : [openverse, commons];
  const unique = uniqueImages();
  const ranked: ImageCandidate[] = [];
  while (commons.length || openverse.length) {
    for (const lane of lanes) {
      let image = lane.shift();
      while (image && !unique(image)) image = lane.shift();
      if (image) ranked.push(image);
    }
  }
  return ranked;
}

/** Retry-After can be a delay in seconds or an HTTP date. */
function retryAfter(value: string | null) {
  if (!value) return 0;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isSafeInteger(ms) ? Math.max(0, ms) : 0;
}

/** Use the same identifying header and retry policy for searches and downloads. */
async function request(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    if (Date.now() > deadline) throw new Error("time budget spent");
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT), headers: { "User-Agent": USER_AGENT },
    });
    const { status } = response;
    if (response.ok) return response;
    await response.body?.cancel();
    if (attempt === ATTEMPTS || (status !== 429 && (status < 500 || status >= 600))) {
      throw new Error(`HTTP ${status}`);
    }
    // Each retry gets a fresh request timeout. Long Retry-After values need multiple Node timers.
    let wait = Math.max(250 * 2 ** (attempt - 1), retryAfter(response.headers.get("Retry-After")));
    // A long wait would stall the agent: give up on this request and let the caller try the next one.
    if (wait > MAX_WAIT || Date.now() + wait > deadline) {
      throw new Error(`HTTP ${status} (asked to wait ${Math.round(wait / 1000)} s)`);
    }
    while (wait > 0) {
      const chunk = Math.min(wait, 2 ** 31 - 1);
      await delay(chunk);
      wait -= chunk;
    }
  }
}

function imageFormat(value: string | null | undefined): ImageFormat | undefined {
  const ext = value?.toLowerCase().replace(/^image\//, "").replace(/^\./, "");
  if (ext === "jpeg" || ext === "jpg" || ext === "pjpeg") return "jpg";
  if (ext === "tif" || ext === "tiff" || ext === "x-tiff") return "tiff";
  if (ext === "png" || ext === "webp" || ext === "gif") return ext;
  return undefined;
}

function filenameFromUrl(url: string) {
  let name = "";
  try {
    name = new URL(url).pathname.split("/").pop() ?? "";
    return decodeURIComponent(name);
  } catch { return name; }
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Commons returns HTML in many Artist fields. Keep the attribution text and decode common entities. */
function plainText(value: string) {
  return value.replace(/<[^>]*>/g, "").replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, key: string) => {
    if (key[0] !== "#") return Object.hasOwn(entities, key) ? entities[key] : entity;
    const code = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  }).replace(/\s+/g, " ").trim();
}

interface CommonsPage {
  index: number;
  title: string;
  imageinfo?: {
    thumburl?: string;
    thumbwidth?: number;
    thumbheight?: number;
    thumbmime?: string;
    url?: string;
    width?: number;
    height?: number;
    mime: string;
    descriptionurl: string;
    extmetadata?: Record<string, { value: string }>;
  }[];
}

/** Ask Commons for a standard thumbnail. A large minimum may require the original. */
async function searchCommons(query: string, { min = 1000 }: ImageOptions): Promise<ImageCandidate[]> {
  const params = new URLSearchParams({
    action: "query", format: "json", generator: "search", gsrsearch: query + " filetype:bitmap",
    gsrnamespace: "6", gsrlimit: "30", prop: "imageinfo", iiprop: "url|size|mime|thumbmime|extmetadata",
    iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl", iiurlwidth: String(min > 1920 ? 3840 : 1920),
  });
  const response = await request("https://commons.wikimedia.org/w/api.php?" + params);
  const data: { query?: { pages?: Record<string, CommonsPage> }; error?: { code: string } } = await response.json();
  if (data.error) throw new Error(`API error: ${data.error.code}`);
  return Object.values(data.query?.pages ?? {}).sort((a, b) => a.index - b.index).flatMap((page) => {
    const info = page.imageinfo?.[0];
    if (!info || !imageFormat(info.mime)) return [];
    const useThumbnail = info.thumburl && info.thumbwidth && info.thumbheight &&
      Math.min(info.thumbwidth, info.thumbheight) >= min;
    const url = useThumbnail ? info.thumburl : info.url;
    const width = useThumbnail ? info.thumbwidth : info.width;
    const height = useThumbnail ? info.thumbheight : info.height;
    if (!url || !/^https?:\/\//i.test(url) || !width || !height || !info.descriptionurl) return [];
    const filename = page.title.replace(/^File:/i, "");
    const license = info.extmetadata?.LicenseShortName?.value ?? "";
    return [{
      source: "wikimedia", url, filename, format: imageFormat(useThumbnail ? info.thumbmime ?? info.mime : info.mime),
      title: filename.slice(0, filename.length - extname(filename).length),
      author: plainText(info.extmetadata?.Artist?.value ?? ""), license,
      licenseUrl: info.extmetadata?.LicenseUrl?.value || licenseInfo(license)?.url || "",
      page: info.descriptionurl, width, height,
    }];
  });
}

interface OpenverseImage {
  url: string;
  filetype?: string;
  title: string | null;
  creator: string | null;
  license: string;
  license_version: string | null;
  license_url: string | null;
  foreign_landing_url: string;
  width: number | null;
  height: number | null;
}

/** Use the anonymous page size and request only the licences this command accepts. */
async function searchOpenverse(query: string): Promise<ImageCandidate[]> {
  const response = await request("https://api.openverse.org/v1/images/?" +
    new URLSearchParams({ q: query, page_size: "20", license: "cc0,pdm,by,by-sa" }));
  const data: { results?: OpenverseImage[] } = await response.json();
  return (data.results ?? []).flatMap((image) => {
    if (!image.width || !image.height || !image.foreign_landing_url || !/^https?:\/\//i.test(image.url)) return [];
    const filename = filenameFromUrl(image.url);
    const label = image.license?.toLowerCase();
    if (!["cc0", "pdm", "by", "by-sa"].includes(label)) return [];
    const name = label === "cc0" ? "CC0" : label === "pdm" ? "Public domain" : "CC " + label.toUpperCase();
    const license = [name, image.license_version].filter(Boolean).join(" ");
    return [{
      source: "openverse", url: image.url, filename, format: imageFormat(image.filetype) ?? imageFormat(extname(filename)),
      title: plainText(image.title || filename), author: plainText(image.creator ?? ""), license,
      licenseUrl: image.license_url || licenseInfo(license)?.url || "",
      page: image.foreign_landing_url, width: image.width, height: image.height,
    }];
  });
}

function errorMessage(error: unknown): string {
  if (error instanceof SyntaxError) return "Invalid JSON";
  if (!(error instanceof Error)) return String(error);
  const code = (error.cause as NodeJS.ErrnoException | undefined)?.code;
  return code ? `${error.message} (${code})` : error.message;
}

/** Fetch wraps socket errors in a cause and may report several failed address attempts together. */
function offlineError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error instanceof AggregateError) return error.errors.length > 0 && error.errors.every(offlineError);
  const code = (error as NodeJS.ErrnoException).code;
  return ["ENOTFOUND", "EPERM", "ENETUNREACH", "ECONNREFUSED"].includes(code ?? "") || offlineError(error.cause);
}

/** Let downloads exhaust each query's candidates before dropping any terms. */
async function* searchImages(query: string, opts: ImageOptions, log: SearchLog) {
  const unique = uniqueImages();
  const words = query.split(/\s+/);
  const archives = ["Wikimedia Commons", "Openverse"];
  // Preserve the sibling's search limit of two trailing words with at least two words retained.
  for (let omitted = 0; omitted <= Math.max(0, Math.min(2, words.length - 2)); omitted++) {
    const terms = omitted === 0 ? query : words.slice(0, -omitted).join(" ");
    log.tried.push(terms);
    const sources = await Promise.allSettled([searchCommons(terms, opts), searchOpenverse(terms)]);
    const candidates = sources.flatMap((result, index) => {
      // An answer from either archive is enough to keep the ordinary search failure message.
      if (result.status === "fulfilled") {
        log.allSourcesOffline = false;
        return result.value;
      }
      if (!offlineError(result.reason)) log.allSourcesOffline = false;
      log.archiveErrors.add(`${archives[index]}: ${errorMessage(result.reason)}`);
      return [];
    });
    yield* rankImages(filterImages(candidates, opts), opts).filter(unique);
  }
}

/** Decode the raster headers so file extensions and credits describe the downloaded bytes. */
function imageSize(data: Buffer): ImageSize | undefined {
  if (data.length >= 24 && data.readBigUInt64BE(0) === 0x89504e470d0a1a0an &&
      data.toString("latin1", 12, 16) === "IHDR") {
    return { format: "png", width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  // GIF's logical screen gives the full size even when a frame updates only part of it.
  if (data.length >= 13 && ["GIF87a", "GIF89a"].includes(data.toString("latin1", 0, 6))) {
    return { format: "gif", width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
  }
  // JPEG stores dimensions in its first Start of Frame segment, after variable-length metadata.
  if (data.length >= 2 && data.readUInt16BE(0) === 0xffd8) {
    let offset = 2;
    while (offset + 3 < data.length && data[offset++] === 0xff) {
      while (data[offset] === 0xff) offset++;
      const marker = data[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > data.length) break;
      const length = data.readUInt16BE(offset);
      if (length < 2 || offset + length > data.length) break;
      if ((marker >= 0xc0 && marker <= 0xcf) && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 7) {
        return { format: "jpg", width: data.readUInt16BE(offset + 5), height: data.readUInt16BE(offset + 3) };
      }
      offset += length;
    }
  }
  // WebP has different canvas headers for extended, lossless and lossy files.
  if (data.length >= 25 && data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP") {
    const type = data.toString("latin1", 12, 16);
    if (type === "VP8X" && data.length >= 30) {
      return { format: "webp", width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
    }
    if (type === "VP8L" && data[20] === 0x2f) {
      const bits = data.readUInt32LE(21);
      return { format: "webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (type === "VP8 " && data.length >= 30 && data.readUIntLE(23, 3) === 0x2a019d) {
      return { format: "webp", width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
    }
  }
  return undefined;
}

function isTiff(data: Buffer) {
  if (data.length < 8) return false;
  // Classic TIFF and BigTIFF each have a magic number in either byte order.
  return [0x49492a00, 0x4d4d002a, 0x49492b00, 0x4d4d002b].includes(data.readUInt32BE(0));
}

const TIFF_SKIPPED = "Skipped a TIFF candidate because TIFF conversion is available only on macOS.";

/** Chromium loads WebP and GIF directly. Only macOS supplies the converter used for TIFFs. */
async function convertTiff(data: Buffer) {
  if (process.platform !== "darwin") throw new Error(TIFF_SKIPPED);
  const work = await mkdtemp(join(tmpdir(), "dm-tiff-"));
  try {
    const input = join(work, "input.tiff");
    const output = join(work, "output.png");
    await writeFile(input, data);
    try {
      await exec("/usr/bin/sips", ["-s", "format", "png", input, "--out", output], { timeout: TIMEOUT });
      return await readFile(output);
    } catch {
      throw new Error("Could not convert TIFF to PNG with sips");
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Trust the raster header over the URL and Content-Type. Keep rejected bytes out of the asset folder. */
async function fetchImage(url: string, min: number) {
  const response = await request(url);
  let data = Buffer.from(await response.arrayBuffer());
  if (isTiff(data)) data = await convertTiff(data);
  const size = imageSize(data);
  if (!size) throw new Error("Response has no supported raster image header");
  if (Math.min(size.width, size.height) < min) throw new Error(`Image is smaller than ${min}px on its short side`);
  return { data, size };
}

/** Serialize credit updates across callers. Only the local file publication holds this lock. */
async function lockCredits(lock: string) {
  const deadline = Date.now() + 12_000;
  for (;;) {
    try {
      await mkdir(lock);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    // Recover the lock directory if a process exited during the short publication step.
    try {
      if (Date.now() - (await stat(lock)).mtimeMs > 10_000) await rmdir(lock);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (Date.now() >= deadline) throw new Error("Timed out waiting to update credits.json");
    await delay(50);
  }
}

async function readCredits(path: string): Promise<ImageCredit[]> {
  const prior = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "[]";
    throw error;
  });
  try {
    const credits = JSON.parse(prior);
    if (Array.isArray(credits) && credits.every((entry) => typeof entry?.file === "string")) return credits;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  throw new Error("credits.json must be a JSON array of entries with file names");
}

/** Stage the bytes, merge with the latest credits, and publish the new file without overwriting any asset. */
async function saveImage(dir: string, candidate: ImageCandidate, { data, size }: Awaited<ReturnType<typeof fetchImage>>) {
  await mkdir(dir, { recursive: true });
  const staged = await mkdtemp(join(dir, ".image-"));
  const lock = join(dir, ".credits.lock");
  try {
    const stagedFile = join(staged, "image");
    await writeFile(stagedFile, data);
    await lockCredits(lock);
    try {
      const path = join(dir, "credits.json");
      const credits = await readCredits(path);
      const occupied = new Set([...await readdir(dir), ...credits.map(({ file }) => file)]
        .map((file) => file.toLowerCase().split(".")[0]));
      let number = 1;
      while (occupied.has(`img-${number}`)) number++;
      const file = `img-${number}.${size.format}`;
      const { title, author, license, licenseUrl, source, page } = candidate;
      const credit: ImageCredit = { file, title, author, license, licenseUrl, source, page, width: size.width, height: size.height };
      // Publish complete files. The link refuses a name another writer claimed, and a failed
      // credits rename rolls back just the image from this update.
      const stagedCredits = join(staged, "credits.json");
      await writeFile(stagedCredits, JSON.stringify([...credits, credit], null, 2) + "\n");
      await link(stagedFile, join(dir, file));
      try {
        await rename(stagedCredits, path);
      } catch (error) {
        await rm(join(dir, file));
        throw error;
      }
      return credit;
    } finally {
      await rmdir(lock);
    }
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}

export const IMAGE_USAGE = 'graphic image "<query>" [--into DIR] [--n 4] [--aspect WxH] [--min 1000] [--no-sheet]';

function parseImageArgs(args: string[]) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, options: {
      into: { type: "string", default: "assets" }, n: { type: "string", default: "4" },
      min: { type: "string", default: "1000" }, aspect: { type: "string" },
      "no-sheet": { type: "boolean", default: false },
    },
  });
  const query = positionals[0]?.trim();
  const into = values.into;
  const n = Number(values.n), min = Number(values.min);
  const aspectParts = values.aspect === undefined ? undefined : /^([1-9]\d*)x([1-9]\d*)$/i.exec(values.aspect);
  const aspect = aspectParts ? Number(aspectParts[1]) / Number(aspectParts[2]) : undefined;
  if (positionals.length !== 1 || !query || !into?.trim() || !Number.isSafeInteger(n) || n < 1 ||
      !Number.isSafeInteger(min) || min < 1 || (values.aspect !== undefined && (!aspect || !Number.isFinite(aspect)))) {
    throw new Error(`Usage: ${IMAGE_USAGE}`);
  }
  return { query, into, n, min, aspect, noSheet: values["no-sheet"] };
}

/** Give the launcher one structured reply for successful, exhausted and invalid commands. */
export async function image(args: string[], renderSheet?: RenderSheet) {
  const log: SearchLog = { tried: [], archiveErrors: new Set(), allSourcesOffline: true };
  // Start the time budget for this command (see BUDGET).
  const commandDeadline = Date.now() + BUDGET;
  deadline = commandDeadline;
  try {
    const { query, into, n, min, aspect, noSheet } = parseImageArgs(args);
    const credits: ImageCredit[] = [];
    const rejected = new Map<string, number>();
    for await (const candidate of searchImages(query, { min, aspect }, log)) {
      let download;
      try {
        download = await fetchImage(candidate.url, min);
      } catch (error) {
        const reason = errorMessage(error);
        rejected.set(reason, (rejected.get(reason) ?? 0) + 1);
        if (Date.now() > deadline) break;
        continue;
      }
      credits.push(await saveImage(into, candidate, download));
      if (credits.length >= n) break;
      // Past the budget, return what we have rather than keep the agent waiting.
      if (Date.now() > deadline) break;
    }
    if (!credits.length) {
      if (log.allSourcesOffline) throw new Error("No network here. Run the same command again with permission to use the network.");
      const reasons = [...log.archiveErrors, ...Array.from(rejected, ([reason, count]) => `${count} download(s): ${reason}`)];
      const details = reasons.length ? ` (${reasons.join("; ")})` : "";
      throw new Error(`No usable open images found for ${JSON.stringify(query)}${details}`);
    }
    // Paths in the summary are relative to the caller. The credits file uses local names so it
    // can travel with the images. Keep the attribution fields as well as the readable line.
    const images = credits.map(({ file, width, height, license, licenseUrl, author, title, page }) => ({
      file: join(into, file), w: width, h: height, license, author, title, licenseUrl, page,
      credit: [title, author && `by ${author}`, `(${license})`].filter(Boolean).join(" "),
    }));
    // The photos and credits are already published. A preview failure still leaves them usable.
    const summary = { ok: true, query, images, sheet: null,
      ...(rejected.has(TIFF_SKIPPED) ? { note: TIFF_SKIPPED } : {}),
    };
    if (noSheet) return summary;
    try {
      return { ...summary, sheet: await writeCandidateSheet(into, credits, commandDeadline, renderSheet) };
    } catch (error) {
      return { ...summary, sheetError: error instanceof Error ? error.message : String(error) };
    }
  } catch (error) {
    return { ok: false, error: errorMessage(error), tried: log.tried };
  }
}
