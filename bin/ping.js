/*
 * ping.js stores weekly-use consent and sends the optional ping for bin/graphic.js.
 * Only render, check and round call activity; ping on/off/status manage the local answer.
 */

const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const { homedir } = require("node:os");
const { join, dirname } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const DEFAULT_URL = "https://shomo.dev/api/ping";
const PROMPT = 'Ask the person once: "Design Machine counts anonymous weekly use to see whether people come back. Allow?" Then run graphic ping on or graphic ping off.';
const url = () => process.env.GM_PING_URL ?? DEFAULT_URL;
const disabled = () => process.env.DO_NOT_TRACK === "1" || process.env.GM_NO_PING === "1";
const stateFile = () => join(homedir(), ".design-machine", "ping.json");

/** The Thursday in a UTC week determines its ISO week-year, including across New Year's Day. */
function isoWeek(now = new Date()) {
  const thursday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / 604_800_000) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

function read(file) {
  try {
    // An unwritable state cannot record attempts or a changed answer.
    fs.accessSync(dirname(file), fs.constants.W_OK);
    fs.accessSync(file, fs.constants.W_OK);
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    if (data?.consent === "no" || (data?.consent === "yes" && typeof data.id === "string" && data.id)) return data;
  } catch {}
  return {};
}

/** Atomically claim the state while changing consent or recording an attempt. */
function update(file, change) {
  const lock = file + ".lock";
  try {
    fs.mkdirSync(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    // Recover an interrupted update. A live update holds the lock only for synchronous local I/O.
    const info = fs.statSync(lock, { throwIfNoEntry: false });
    if (info && Date.now() - info.mtimeMs > 30_000) fs.rmdirSync(lock);
    return false;
  }
  const staged = file + ".tmp";
  try {
    const updated = change(read(file));
    if (updated) {
      fs.writeFileSync(staged, JSON.stringify(updated) + "\n", { mode: 0o600 });
      fs.renameSync(staged, file);
    }
    return true;
  } finally {
    try { fs.rmSync(staged, { force: true }); }
    finally { fs.rmdirSync(lock); }
  }
}

async function answer(action) {
  const file = stateFile();
  let consent;
  try {
    if (action !== "status") {
      fs.mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const until = Date.now() + 500;
      // Only explicit consent commands wait for another writer. Render commands never wait on the lock.
      while (!update(file, (state) => ({
        ...state, consent: action === "on" ? "yes" : "no",
        ...(action === "on" && !state.id ? { id: randomUUID() } : {}),
      }))) {
        if (Date.now() >= until) break;
        await delay(20);
      }
    }
    consent = read(file).consent;
  } catch {}
  return { ok: true, consent: disabled() ? "no" : consent ?? "unasked", url: url() };
}

function activity(studioVersion) {
  if (disabled()) return {};
  try {
    const file = stateFile();
    const state = read(file);
    if (state.consent === "no") return {};
    if (!state.consent) return { ping: PROMPT };
    const week = isoWeek();
    if (state.lastWeek === week) return {};
    let id;
    update(file, (latest) => {
      if (latest.consent !== "yes" || latest.lastWeek === week) return;
      id = latest.id;
      return { ...latest, lastWeek: week };
    });
    // The attempted week is on disk before starting the request. Failures still count for that week.
    if (id) {
      void fetch(url(), {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, machine: "design-machine", version: studioVersion() }),
        signal: AbortSignal.timeout(1500), credentials: "omit", redirect: "error",
      }).then((response) => response.body?.cancel()).catch(() => {});
    }
    return {};
  } catch {
    return { ping: PROMPT };
  }
}

module.exports = { answer, activity, isoWeek };
