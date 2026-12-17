/*
 * smoke.mjs — renders every piece in studio/examples/ (copies of them, in a temp folder, so the committed example
 * renders stay as they are) and a copy of the app icon when present through bin/graphic. It fails if a render errors or reports
 * a FAIL rule. When Chrome is unavailable, the render checks skip and the review sheet still
 * runs end to end on a copy of the ridge example:
 * `graphic round` writes round.json and the img/ copies, the sheet server returns the sheet with the runtime, a
 * posted comment lands in comments.json, `graphic comments` prints it, and an older round refuses comments; and the
 * Claude place: under Claude Code `graphic round` writes an artifact folder (src/sheet/artifact.ts) and leaves the
 * piece's rounds/ alone, and an agent the app started still goes to rounds/. Run with `npm test`. Used before committing engine or sheet changes. Nothing here touches ~/DesignMachine or opens
 * a browser (GM_NO_APP, GM_NO_OPEN).
 */
import { execFileSync } from "child_process";
import { readdirSync, mkdirSync, mkdtempSync, cpSync, writeFileSync, appendFileSync, existsSync, readFileSync, rmSync } from "fs";
import { join, dirname } from "path";
import { tmpdir } from "os";
import { fileURLToPath } from "url";
import renderer from "../dist/renderer.js";

const studio = join(dirname(fileURLToPath(import.meta.url)), "..");
// Give the renderer its own queue and copies of every example program.
const exTmp = mkdtempSync(join(tmpdir(), "dm-examples-"));
const pieces = readdirSync(join(studio, "examples")).map((d) => { cpSync(join(studio, "examples", d), join(exTmp, d), { recursive: true }); return join(exTmp, d); });
// Some distributions omit the icon program.
const iconSource = join(studio, "assets", "icon");
if (existsSync(join(iconSource, "piece.json"))) {
  const icon = join(exTmp, "icon");
  cpSync(iconSource, icon, { recursive: true });
  pieces.push(icon);
}
let failed = 0;
// Keep even a real Chrome launch and its CLI in this test's home, queue and shared folder.
const home = join(exTmp, "home");
mkdirSync(home);
const renderEnv = {
  ...process.env, HOME: home, TMPDIR: exTmp, GM_SHARED_DIR: join(exTmp, "shared"), GM_RENDER_QUEUE: join(exTmp, "queue"),
  GM_NO_APP: "1", GM_NO_OPEN: "1", GM_NO_DAEMON: "0", GM_DAEMON_IDLE_S: "600", GM_NO_PING: "1", GM_RENDERER: "",
};
const renderCLI = (...args) => execFileSync(join(studio, "bin", "graphic"), args, {
  env: renderEnv, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
});
let rendererReady = false;
try {
  renderCLI("daemon", "--start");
  rendererReady = true;
  for (const dir of pieces) {
    let out;
    try {
      out = JSON.parse(renderCLI("render", dir));
    } catch (e) {
      out = { ok: false, error: String(e.stdout || e.message).slice(0, 400) };
    }
    const fails = (out.problems ?? []).filter((p) => p.startsWith("FAIL"));
    const ok = out.ok && !fails.length;
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${dir.split("/").slice(-2).join("/")} ${out.ms ?? "-"} ms ${out.error ?? fails.join("; ")}`);
  }
} catch (error) {
  if (/Chrome exited with (SIGABRT|134)\./.test(error.stdout ?? "")) {
    console.log("SKIP Chrome smoke renders: installed Chrome aborted in the local sandbox");
  } else if ((error.stdout ?? "").includes(renderer.NO_BROWSER)) {
    console.log("SKIP Chrome smoke renders: " + renderer.NO_BROWSER);
  } else {
    failed++;
    console.error("FAIL render daemon:", error.stdout || error.message);
  }
} finally {
  if (rendererReady) renderCLI("daemon", "--stop");
}

// ---------- the review sheet ----------
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} sheet: ${what}`); if (!ok) failed++; };
const tmp = mkdtempSync(join(tmpdir(), "dm-sheet-"));
const piece = join(tmp, "Unsorted", "ridge-test");
cpSync(join(studio, "examples", "ridge"), join(piece, "ridge"), { recursive: true });
// The export strips generated renders. A fixture PNG keeps the sheet and artifact checks independent of Chrome.
const ridgeOut = join(piece, "ridge", "out");
const ridgeImage = join(ridgeOut, "image.png");
if (!existsSync(ridgeImage)) {
  mkdirSync(ridgeOut, { recursive: true });
  cpSync(new URL("./fixtures/sample.png", import.meta.url), ridgeImage);
}
writeFileSync(join(piece, "sheet.html"), '<!doctype html><html><head><title>t</title></head><body><img src="ridge/out/image.png"></body></html>');
// CLAUDECODE is cleared so a run from inside Claude Code tests the browser place; the Claude place is tested below.
const env = { ...renderEnv, GM_SHARED_DIR: join(tmp, "shared"), GM_RENDER_QUEUE: join(tmp, "queue"), GM_WORKSPACE: tmp, CLAUDECODE: "" };
const graphic = (...a) => JSON.parse(execFileSync(join(studio, "bin", "graphic"), a, { encoding: "utf8", env }));
const graphicIn = (extra, ...a) => JSON.parse(execFileSync(join(studio, "bin", "graphic"), a, { encoding: "utf8", env: { ...env, ...extra } }));
const statePath = join(env.GM_SHARED_DIR, "sheet-serve.json");
const servedBefore = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")).pid : null;
try {
  const r1 = graphic("round", piece);
  const dir = join(piece, "rounds", "01");
  const round = JSON.parse(readFileSync(join(dir, "round.json"), "utf8"));
  check(r1.round === 1 && round.artefacts.length === 1 && existsSync(join(dir, round.artefacts[0].src)), "round 1 has its artefact and img/ copy");
  check(round.artefacts[0].params.length > 0 && round.artefacts[0].values.height !== undefined, "the artefact carries params and values");
  const html = await (await fetch(r1.url)).text();
  check(html.includes("/_/runtime.js") && html.includes("window.__DM") && html.includes('src="img/'), "the server returns the sheet with the runtime");
  const base = r1.url.split("/").slice(0, 4).join("/");
  const post = (round) => fetch(base + "/_/comment", { method: "POST", body: JSON.stringify({ round, id: round.endsWith("01") ? "ridge" : "x", patch: { mark: "yes", text: "Lower the sun", tweaks: { sun: 0.4 } } }) });
  check((await post(dir)).ok, "a comment posts");
  const c = graphic("comments", piece);
  const e = c.comments[0];
  check(e && e.mark === "yes" && e.text === "Lower the sun" && e.tweaks[0].to === 0.4, "graphic comments prints the mark, text and tweak");
  check(graphic("round", piece, "sheet.html").ok, "a sheet may be named from the piece's folder");
  check((await post(dir)).status === 409, "round 1 refuses comments once round 2 exists");
  check((await fetch(base.replace(/\/[^/]+$/, "/nottoken") + "/_/ping")).status === 403, "a wrong token is refused");

  // The Claude place. GM_WORKSPACE is unset so the agent is not taken for one the app started.
  const outDir = join(tmp, "claude-out");
  // The entry point is fixed because this test also runs from the Claude desktop app, which gets the connector's form.
  const claudeEnv = { CLAUDECODE: "1", GM_WORKSPACE: "", CLAUDE_CODE_ENTRYPOINT: "cli" };
  // A photo search left four files; the program names one of them (here in a comment, which is enough).
  const assets = join(piece, "ridge", "assets");
  mkdirSync(assets, { recursive: true });
  for (const f of ["img-1.jpg", "img-12.jpg", "candidates.jpg"]) writeFileSync(join(assets, f), "x");
  writeFileSync(join(assets, "credits.json"), JSON.stringify([{ file: "img-1.jpg" }, { file: "img-12.jpg" }]));
  appendFileSync(join(piece, "ridge", "piece.js"), "\n// photo: assets/img-12.jpg\n");
  const a1 = graphicIn(claudeEnv, "round", piece, "--out", outDir);
  const bundle = a1.publish?.root ?? "";
  const page = existsSync(join(bundle, "index.html")) ? readFileSync(join(bundle, "index.html"), "utf8") : "";
  const files = (a1.publish?.files ?? []).map((f) => f.path);
  check(a1.where === "claude" && a1.round === 1 && page.includes('"mode":"artifact"') && page.includes('src="r01/ridge.png"'), "under Claude Code a round is an artifact page");
  check(["dm/runtime.js", "dm/engine.js", "p/ridge/piece.js", "dm/fonts/fonts.json", "r01/ridge.png"].every((f) => files.includes(f)) && !files.includes("index.html") && !files.some((f) => f.startsWith("_")), "the artifact carries the runtime, engine, program and fonts");
  check(files.includes("p/ridge/assets/img-12.jpg") && !files.includes("p/ridge/assets/img-1.jpg") && !files.includes("p/ridge/assets/candidates.jpg"), "the artifact leaves out the photos a search found but no program uses");
  const fontList = JSON.parse(readFileSync(join(bundle, "dm", "fonts", "fonts.json"), "utf8"));
  check(fontList.length > 0 && fontList.length < 10, "the artifact takes only the fonts its programs name");
  check(!existsSync(join(piece, "rounds", "03")), "an artifact round leaves the piece's rounds/ alone");
  const a2 = graphicIn(claudeEnv, "round", piece, "--out", outDir);
  check(a2.round === 2 && a2.publish.root === bundle && !existsSync(join(bundle, "r01")), "the next artifact round reuses the folder and drops round 1");
  const a3 = graphicIn({ ...claudeEnv, CLAUDE_CODE_ENTRYPOINT: "claude-desktop" }, "round", piece, "--out", outDir);
  check(a3.publish.files.some((f) => f.as === "index.html" && existsSync(f.path)) && a3.next.includes("publish_files") && a3.next.includes("rounds/03/comments"), "the Claude desktop app gets its connector's steps");
  const first = graphicIn({ ...claudeEnv, CLAUDE_CODE_ENTRYPOINT: "claude-desktop" }, "round", piece, "--out", join(tmp, "claude-out-2"));
  check(a3.publish.title === "t" && a3.publish.mode === "replace" && first.round === 1 && !("mode" in first.publish), "the connector's publish carries the sheet's title, and a mode only after round 1");
  const appAgent = graphicIn({ CLAUDECODE: "1", GM_APP_AGENT: "1" }, "round", piece);
  check(appAgent.where !== "claude" && existsSync(join(piece, "rounds", "03")), "an agent the app started still gets a round on disk");
} catch (err) {
  check(false, String(err.stack || err).slice(0, 400));
} finally {
  // Stop a server this test started; one that was already running stays.
  try { const pid = JSON.parse(readFileSync(statePath, "utf8")).pid; if (pid !== servedBefore) process.kill(pid); } catch {}
  rmSync(tmp, { recursive: true, force: true });
  rmSync(exTmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
