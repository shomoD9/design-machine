#!/usr/bin/env node
/*
 * pixel-proof.mjs compares two graphic launchers on fresh copies of each program. Operators
 * run it against release 0.2.7 and the headless edition. daemon.test.mjs checks its comparison
 * with stand-in renders, including when the launchers report different render or queue timings.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const [graphicA, graphicB, ...programs] = process.argv.slice(2);
if (!graphicA || !graphicB || !programs.length) {
  console.error("usage: node scripts/pixel-proof.mjs <graphicA> <graphicB> <dir>...");
  process.exit(1);
}

const temp = mkdtempSync(join(tmpdir(), "dm-pixel-proof-"));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

// Wall, queue and piece timings can vary between launches even when the output matches.
function withoutTiming(json) {
  const value = JSON.parse(json);
  delete value.ms;
  delete value.seconds;
  delete value.waited;
  return JSON.stringify(value);
}

function outputHashes(dir, prefix = "") {
  const hashes = new Map();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const label = prefix + entry.name;
    const file = join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [name, digest] of outputHashes(file, label + "/")) hashes.set(name, digest);
    } else {
      const bytes = readFileSync(file);
      const isCheck = /^check(?:-.*)?\.json$/.test(entry.name);
      hashes.set(label, hash(isCheck ? withoutTiming(bytes) : bytes));
    }
  }
  return hashes;
}

function render(binary, side, source, index) {
  // Preserve the program's directory name and copy the inputs without any prior render artifacts.
  const parent = join(temp, String(index), side);
  const dir = join(parent, basename(source));
  mkdirSync(parent, { recursive: true });
  cpSync(source, dir, { recursive: true, verbatimSymlinks: true, filter: (file) => file !== join(source, "out") });
  const queue = process.env[`GM_PIXEL_PROOF_QUEUE_${side}`];
  // Release 0.2.7 falls back to one-shot for a missing queue. The current CLI uses GM_NO_DAEMON.
  const env = {
    ...process.env, GM_NO_DAEMON: queue ? "0" : "1",
    GM_RENDER_QUEUE: queue ? resolve(queue) : existsSync("/nonexistent") ? join(parent, "no-queue") : "/nonexistent",
  };
  // Two seeds exercise the individual variants and the contact sheet as well as the default outputs.
  const result = spawnSync(resolve(binary), ["render", dir, "--variants", "2"], {
    env, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 240_000,
  });
  if (result.status !== 0) {
    const message = result.error?.message || result.stderr.trim() || result.stdout.trim() || result.signal || result.status;
    throw new Error(`${side} render failed: ${message}`);
  }
  const summary = JSON.parse(result.stdout);
  if (!summary.ok) throw new Error(`${side} render failed: ${summary.error ?? "missing success summary"}`);
  const out = outputHashes(join(dir, "out"), "out/");
  if (!out.size) throw new Error(`${side} render wrote no files under out/`);
  out.set("stdout", hash(withoutTiming(result.stdout)));
  return out;
}

let failed = false;
try {
  console.log("| Program | File | Result | SHA-256 A | SHA-256 B |");
  console.log("| --- | --- | --- | --- | --- |");
  for (const [index, program] of programs.entries()) {
    try {
      const source = resolve(program);
      const a = render(graphicA, "A", source, index);
      const b = render(graphicB, "B", source, index);
      for (const name of [...new Set([...a.keys(), ...b.keys()])].sort()) {
        const left = a.get(name), right = b.get(name);
        const equal = left === right;
        failed ||= !equal;
        console.log(`| ${program} | ${name} | ${equal ? "MATCH" : "DIFF"} | ${left ?? "missing"} | ${right ?? "missing"} |`);
      }
    } catch (error) {
      failed = true;
      console.log(`| ${program} | render | ERROR | | |`);
      console.error(`${program}: ${error.message}`);
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
