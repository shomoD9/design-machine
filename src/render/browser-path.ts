/*
 * browser-path.ts finds an installed Chromium browser for chrome.ts.
 * Renderer tests inject the platform and filesystem probes to exercise discovery on all three systems.
 */

import { accessSync, constants, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";

export const NO_BROWSER = "Design Machine draws in Google Chrome, Chromium or Microsoft Edge, and none was found. Install Google Chrome from https://www.google.com/chrome/ and run the command again, or set GM_CHROME to the browser's path.";

function executable(file: string) {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function list(dir: string) {
  try { return readdirSync(dir).sort().reverse(); }
  catch { return []; }
}

const macNames = ["Google Chrome", "Google Chrome Canary", "Chromium", "Microsoft Edge", "Brave Browser"];
const winNames = ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe", "Chromium/Application/chrome.exe"];
const linuxNames = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable", "brave-browser"];

export function findBrowser({
  platform = process.platform, env = process.env, home = homedir(), canRun = executable, readDir = list,
} = {}): string | undefined {
  const paths = platform === "win32" ? win32 : posix;
  // An override is an explicit choice, including when the specified file is missing.
  if (env.GM_CHROME !== undefined) {
    const file = paths.resolve(env.GM_CHROME);
    return env.GM_CHROME && canRun(file) ? file : undefined;
  }
  if (platform === "darwin") {
    return ["/Applications", posix.join(home, "Applications")]
      .flatMap((dir) => macNames.map((name) => posix.join(dir, name + ".app", "Contents", "MacOS", name))).find(canRun);
  }
  if (platform === "win32") {
    return [env.ProgramFiles, env["ProgramFiles(x86)"], env.LocalAppData ?? env.LOCALAPPDATA]
      .flatMap((dir) => dir ? winNames.map((name) => win32.join(dir, name)) : []).find(canRun);
  }
  if (platform !== "linux") return undefined;
  const fromPath = linuxNames.flatMap((name) => (env.PATH ?? "").split(posix.delimiter)
    .filter(Boolean).map((dir) => posix.resolve(dir, name))).find(canRun);
  if (fromPath) return fromPath;
  // Cloud containers sometimes mount an already-installed Playwright browser outside PATH.
  const root = "/opt/pw-browsers";
  return readDir(root).filter((entry) => entry.startsWith("chromium")).flatMap((entry) => {
    const dir = posix.join(root, entry);
    return readDir(dir).filter((name) => name.startsWith("chrome-linux")).map((name) => posix.join(dir, name, "chrome"));
  }).find(canRun);
}
