/*
 * chrome.ts is the standalone renderer entry bundled as dist/renderer.js for bin/graphic.js.
 * It supplies Chrome targets and local file URLs to runner.ts, which also serves the Mac app.
 */

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { findBrowser, NO_BROWSER } from "./browser-path";
import { CdpPipe } from "./cdp-pipe";
import { pieceUrlPath, startFileServer } from "./file-server";
import { runHeadless, runQueueDaemon } from "./runner";
import type { RenderPage } from "./runner";

export { findBrowser, NO_BROWSER, pieceUrlPath, startFileServer };
export { localFilePath } from "./file-server";

/** Chrome reports primitives directly and provides descriptions for objects, errors and special numbers. */
function consoleValue(arg: any): string {
  if (typeof arg.value === "string") return arg.value;
  return arg.unserializableValue ?? arg.description ?? String(arg.value);
}

async function launchChrome(onDisconnect: (error: Error) => void) {
  const browserPath = findBrowser();
  if (!browserPath) throw new Error(NO_BROWSER);
  // The CLI's one-shot temp folder also lets its watchdog remove the profile if Node is killed.
  const profile = mkdtempSync(process.env.GM_HEADLESS_PROFILE
    ? process.env.GM_HEADLESS_PROFILE + "-chrome-" : join(tmpdir(), "gm-chrome-"));
  const removeProfile = () => {
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch {}
  };
  let server: Awaited<ReturnType<typeof startFileServer>> | undefined;
  try {
    const files = server = await startFileServer(__dirname, join(__dirname, "..", "fonts"));
    const flags = [
      "--remote-debugging-pipe", "--headless=new", "--user-data-dir=" + profile, "--no-first-run",
      "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", "--mute-audio",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows", "--disable-extensions",
      // This temporary profile has no need for browser component downloads or sync.
      "--disable-background-networking", "--disable-component-update", "--disable-sync",
    ];
    if (process.env.GM_CHROME_NO_SANDBOX === "1" || (process.platform === "linux" && process.getuid?.() === 0)) {
      flags.push("--no-sandbox");
    }

    // libuv passes the browser's input and output pipes as child descriptors 3 and 4.
    const child = spawn(browserPath, [...flags, "about:blank"], {
      stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], windowsHide: true,
    });
    let diagnostics = "";
    child.stderr!.setEncoding("utf8").on("data", (part) => { diagnostics = (diagnostics + part).slice(-4096); });
    const cdp = new CdpPipe(child.stdio[3] as Writable, child.stdio[4] as Readable, (error) => {
      if (!closing) onDisconnect(error);
    });
    const exited = new Promise<void>((resolve) => {
      child.once("close", (code, signal) => {
        cdp.close(new Error(`Chrome exited with ${signal || code}.`));
        resolve();
      });
    });
    child.once("error", (error) => cdp.close(error));

    let closing: Promise<void> | undefined;
    const close = () => closing ??= (async () => {
      // Give Chrome time to release its profile, then kill it if the browser itself is unresponsive.
      const fallback = setTimeout(() => child.kill("SIGKILL"), 1200);
      void cdp.send("Browser.close").catch(() => { child.kill(); });
      files.close();
      try { await exited; }
      finally {
        clearTimeout(fallback);
        removeProfile();
      }
    })();

    async function createPage(log?: string[]): Promise<RenderPage> {
      // A cold Chrome on a busy 8 GB Mac took 13 s to open the page while a second Chrome started (2026-12-17).
      const ready = AbortSignal.timeout(30_000);
      const command = (method: string, params = {}, session?: string) => cdp.send(method, params, session, ready);
      let target: string | undefined;
      let session: string | undefined;
      let destroyed = false;
      const listeners = new Set<(line: string) => void>();
      if (log) listeners.add((line) => log.push(line));
      const report = (line: string) => { for (const listener of listeners) listener(line); };
      const onConsole = ({ type, args }: any, id: string) => {
        if (id !== session) return;
        const level = ({ debug: "log", log: "log", info: "info", warning: "warn", error: "error", assert: "error" } as Record<string, string>)[type] ?? "log";
        report(`[${level}] ${args.map(consoleValue).join(" ")}`);
      };
      const onException = ({ exceptionDetails }: any, id: string) => {
        if (id === session) report("[error] " + exceptionMessage(exceptionDetails));
      };
      const detach = () => {
        destroyed = true;
        cdp.off("Runtime.consoleAPICalled", onConsole);
        cdp.off("Runtime.exceptionThrown", onException);
        cdp.off("Target.detachedFromTarget", onDetach);
        cdp.off("Inspector.targetCrashed", onCrash);
        if (session) cdp.cancelSession(session);
      };
      const finishTarget = () => {
        detach();
        // The browser-level close still works if the target's main thread is running a loop.
        if (target) void cdp.send("Target.closeTarget", { targetId: target }, undefined, AbortSignal.timeout(5000)).catch(() => {});
      };
      const onDetach = ({ sessionId }: any) => { if (sessionId === session) detach(); };
      const onCrash = (_params: any, id: string) => { if (id === session) finishTarget(); };
      const exceptionMessage = (details: any) => details.exception?.description ?? details.text;
      const evaluate = async (expression: string, signal?: AbortSignal) => {
        const reply = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session, signal);
        if (reply.exceptionDetails) throw new Error(exceptionMessage(reply.exceptionDetails));
        return reply.result.value;
      };
      const page: RenderPage = {
        evaluate: (expression) => evaluate(expression),
        reload: () => { finishTarget(); return createPage(); },
        destroy: () => {
          // Termination is best-effort and must not hold up the timeout reply.
          if (session) void cdp.send("Runtime.terminateExecution", {}, session).catch(() => {});
          finishTarget();
        },
        isDestroyed: () => destroyed,
        onConsole(listener) {
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        },
      };

      try {
        ({ targetId: target } = await command("Target.createTarget", { url: "about:blank" }));
        ({ sessionId: session } = await command("Target.attachToTarget", { targetId: target, flatten: true }));
        cdp.on("Runtime.consoleAPICalled", onConsole);
        cdp.on("Runtime.exceptionThrown", onException);
        cdp.on("Target.detachedFromTarget", onDetach);
        cdp.on("Inspector.targetCrashed", onCrash);
        await command("Runtime.enable", {}, session);
        await command("Inspector.enable", {}, session);
        await command("Emulation.setDeviceMetricsOverride", { width: 800, height: 600, deviceScaleFactor: 1, mobile: false }, session);
        await command("Page.enable", {}, session);
        await command("Page.setLifecycleEventsEnabled", { enabled: true }, session);
        // Match the navigation's loader because the initial about:blank can report a load of its own.
        const loaded = new Set<string>();
        const onLoad = ({ name, loaderId }: any, id: string) => {
          if (id === session && name === "load") loaded.add(loaderId);
        };
        cdp.on("Page.lifecycleEvent", onLoad);
        try {
          const { errorText, loaderId } = await command("Page.navigate", { url: files.pageUrl }, session);
          if (errorText) throw new Error(errorText);
          while (!loaded.has(loaderId)) {
            if (destroyed || closing || cdp.disconnected) throw new Error("Chrome closed the render page.");
            ready.throwIfAborted();
            await new Promise((resolve) => setTimeout(resolve, 15));
          }
          if (!await evaluate('typeof gmRender === "function"', ready)) throw new Error("Chrome did not load the render script.");
        } finally {
          cdp.off("Page.lifecycleEvent", onLoad);
        }
        return page;
      } catch (error) {
        finishTarget();
        // EOF can be delivered just before the exit event, which is where the host reports a crash signal.
        if (cdp.disconnected && child.exitCode === null && !child.signalCode) {
          await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 100))]);
        }
        const status = child.signalCode ?? child.exitCode;
        const reason = status === null ? (error as Error).message : `Chrome exited with ${status}.`;
        throw new Error(`Chrome could not open the render page: ${reason}${diagnostics.trim() ? "\n" + diagnostics.trim() : ""}`);
      }
    }
    return { ...files, urlPath: pieceUrlPath, createPage, close };
  } catch (error) {
    server?.close();
    removeProfile();
    throw error;
  }
}

async function main(args: string[]) {
  let chrome: Awaited<ReturnType<typeof launchChrome>> | undefined;
  let daemon: Awaited<ReturnType<typeof runQueueDaemon>> | undefined;
  let disconnect: Error | undefined;
  const onDisconnect = (error: Error) => {
    disconnect = error;
    if (daemon) {
      process.exitCode = 1;
      void daemon.shutdown();
    }
  };
  const open = async () => (chrome = await launchChrome(onDisconnect));
  // A one-shot or daemon still starting up owns its own cleanup. A warm daemon drains its queue first.
  const stopStartup = () => { void chrome?.close(); };
  process.once("SIGTERM", stopStartup);
  process.once("SIGINT", stopStartup);
  try {
    if (args[0] === "--headless") process.exitCode = await runHeadless(args[1], open);
    else if (args[0] === "--queue") {
      daemon = await runQueueDaemon(args[1], args[2], Number(args[3]) * 1000, await open(), () => chrome?.close());
      // A browser can quit between the warm-page check and publication of the heartbeat.
      if (disconnect) onDisconnect(disconnect);
    } else throw new Error("Usage: renderer --headless <jobfile> | --queue <queue> <heartbeat> <idle-seconds>");
  } finally {
    process.removeListener("SIGTERM", stopStartup);
    process.removeListener("SIGINT", stopStartup);
    if (!daemon) await chrome?.close();
  }
}

if (require.main === module) {
  void main(process.argv.slice(2)).catch((error) => {
    process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
    process.exitCode = 1;
  });
}
