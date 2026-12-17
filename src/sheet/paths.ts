/*
 * paths.ts — where the review sheet's processes find each other on the local computer.
 *
 * The app and a headless `graphic serve` each run a sheet server (server.ts) and say so in a small state file in
 * the shared folder /tmp/design-machine-<uid>/ (the same folder that holds the render queue and the app's heartbeat).
 * `graphic round` (cli.ts) reads these files to decide where a new round shows: on the app's stage, through a show
 * request the app picks up, or in a browser tab through a request to the standalone server. Used by cli.ts,
 * server.ts and src/main/app.ts.
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/**
 * The folder every local Design Machine process shares: render queue, heartbeat, sheet servers. GM_SHARED_DIR
 * moves it, so a test instance of the app (test/app.mjs, design/review/*-shots.mjs) and its agents keep to their own
 * and never overwrite the sheet-app.json of the person's running app.
 */
export function sharedDir(): string {
  // The desktop app discovers the existing Unix path. Windows uses the current user's temp directory.
  const temporary = process.platform === "win32" ? os.tmpdir() : "/tmp";
  return process.env.GM_SHARED_DIR || path.join(temporary, `design-machine-${process.getuid?.() ?? 0}`);
}

/** The app writes this when its sheet server starts: { url, token, port, pid }. */
export const appStateFile = () => path.join(sharedDir(), "sheet-app.json");
/** `graphic serve` writes this while it runs. */
export const serveStateFile = () => path.join(sharedDir(), "sheet-serve.json");
/** `graphic round` drops one file here per round meant for the app's stage; the app shows it and deletes it. */
export const showDir = () => path.join(sharedDir(), "show");
/** Standalone clients drop browser and renderer requests here for `graphic serve`. */
export const askDir = () => path.join(sharedDir(), "ask");

/** The default workspace, or the one GM_WORKSPACE names (the app sets it for the agents it starts). */
export function workspaceRoot(): string {
  return path.resolve(process.env.GM_WORKSPACE || path.join(os.homedir(), "DesignMachine"));
}

export interface ServerState {
  url: string; token: string; port: number; pid: number; root: string;
  // Only the standalone server publishes these. Older servers and the app omit them.
  version?: string; queue?: string;
}

/** Read a server state file, or null when it is missing, unreadable or its process has gone. */
export function readState(file: string): ServerState | null {
  try {
    const s: ServerState = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Number.isSafeInteger(s.pid) || s.pid <= 0 || typeof s.url !== "string") return null;
    // Signal 0 checks that the process exists without touching it. An agent's sandbox refuses the signal (EPERM),
    // which still means the process is there.
    try { process.kill(s.pid, 0); } catch (e: any) { if (e?.code !== "EPERM") throw e; }
    return s;
  } catch {
    return null;
  }
}

/**
 * Is the Design Machine app open and new enough to show rounds? Its heartbeat file is rewritten every 2 s (app.ts),
 * and only an app with a sheet server writes sheet-app.json. GM_RENDER_QUEUE set to a folder that does not exist
 * (the way to test engine changes from a checkout while the installed app is open, AGENTS.md) also means "no app",
 * and GM_NO_APP=1 says so outright.
 */
export function appState(): ServerState | null {
  if (process.env.GM_NO_APP === "1") return null;
  const q = process.env.GM_RENDER_QUEUE;
  if (q && !fs.existsSync(q)) return null;
  try {
    if (Date.now() - fs.statSync(path.join(sharedDir(), "app-alive")).mtimeMs > 6000) return null;
  } catch {
    return null;
  }
  return readState(appStateFile());
}
