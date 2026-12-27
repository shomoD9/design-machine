/* Weighs the built app against the limits below, because Desma has to stay light: its size, how soon the server answers, what the server
   keeps in memory when nobody uses it, how long a command takes, and how much text an agent reads. One line for each, and exit
   code 1 when one is over. Everything runs on a private state folder, so the installed app and its designs are not touched.
     node scripts/weight.mjs [APP]     APP starts as target/release/Desma.app, which scripts/make-app.sh builds */
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const app = resolve(process.argv[2] ?? "target/release/Desma.app"), desma = join(app, "Contents/MacOS/desma");
if (!existsSync(desma)) { console.error(`There is no app at ${app}. Run scripts/make-app.sh first.`); process.exit(2); }

const scratch = mkdtempSync(join(tmpdir(), "desma-weight-"));
const middle = list => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
const size = path => lstatSync(path).isDirectory() ? readdirSync(path).reduce((sum, name) => sum + size(join(path, name)), 0) : lstatSync(path).size;
const servers = new Set();

function surroundings(name) {
  const env = { ...process.env, DESMA_STATE: join(scratch, name) };
  for (const key of ["DESMA_WEB", "DESMA_HOST", "DESMA_KITHOST", "DESMA_DRAW", "DESMA_WORK", "DESMA_AGENT", "CLAUDE_CODE_SESSION_ID"]) delete env[key];
  return env;
}

// Start a server on a state folder of its own, and time it until it answers its first request.
async function serve(name) {
  const env = surroundings(name), from = performance.now(), child = spawn(desma, ["serve", "--stay", "--port", "0"], { env, stdio: "ignore" });
  servers.add(child);
  for (;;) {
    let marker = null;
    try { marker = JSON.parse(readFileSync(join(env.DESMA_STATE, "server.json"), "utf8")); } catch { /* It is not written yet. */ }
    if (marker && await fetch(`${marker.url}/api/hello`).then(reply => reply.ok, () => false)) return { child, env, ms: performance.now() - from };
    if (performance.now() - from > 10000 || child.exitCode !== null) throw new Error("The server did not start.");
    await sleep(1);
  }
}

async function stop(child) { const gone = once(child, "exit"); child.kill(); await gone; servers.delete(child); }

let over = false;
function line(name, value, limit, unit, digits = 0) {
  if (value > limit) over = true;
  const said = number => number.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  console.log(`${value > limit ? "OVER" : "ok  "}  ${name.padEnd(26)} ${said(value)} ${unit}, limit ${limit.toLocaleString("en-GB")}`);
}

try {
  line("Size of the app", size(app) / 1e6, 8, "MB", 1);
  // The first start reads the program from the disk, so it does not count.
  const starts = [];
  await stop((await serve("first")).child);
  for (let i = 0; i < 5; i++) { const one = await serve(`start-${i}`); starts.push(one.ms); await stop(one.child); }
  line("The server answers in", middle(starts), 60, "ms");
  const idle = await serve("idle");
  await sleep(10000);
  // What macOS counts against the process, which is what Activity Monitor shows as Memory.
  const said = execFileSync("/usr/bin/footprint", ["-p", String(idle.child.pid), "-f", "bytes"], { encoding: "utf8" });
  line("Memory when idle", Number(/Footprint: ([\d,]+) B/.exec(said)[1].replaceAll(",", "")) / 1e6, 10, "MB", 1);
  const takes = [];
  for (let i = 0; i < 21; i++) { const from = performance.now(); execFileSync(desma, ["list"], { env: idle.env }); takes.push(performance.now() - from); }
  line("desma list", middle(takes), 10, "ms");
  line("The guide", execFileSync(desma, ["guide"], { env: idle.env, encoding: "utf8" }).trim().length, 17000, "characters");
  // Ask for the tools as an agent does.
  const asked = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n';
  const answer = execFileSync(desma, ["mcp"], { env: idle.env, input: asked, encoding: "utf8" });
  const { tools } = JSON.parse(answer.split("\n").find(one => one.includes('"id":1'))).result;
  line("Tools", tools.length, 20, "tools");
  line("What the tools say", JSON.stringify(tools).length, 10000, "characters");
} finally {
  for (const child of servers) child.kill();
  rmSync(scratch, { recursive: true, force: true });
}
process.exitCode = over ? 1 : 0;
