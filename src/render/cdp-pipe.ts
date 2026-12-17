/*
 * cdp-pipe.ts exchanges NUL-delimited DevTools messages with the browser launched by chrome.ts.
 * It tracks requests independently of renderer sessions so a stuck target can be closed from the browser.
 */

import { EventEmitter } from "node:events";
import type { Readable, Writable } from "node:stream";

interface Pending {
  session?: string;
  resolve: (value: any) => void;
  reject: (reason: Error) => void;
}

export class CdpPipe extends EventEmitter {
  private nextId = 0;
  private pending = new Map<number, Pending>();
  private fragments: Buffer[] = [];
  private failure?: Error;

  constructor(private input: Writable, output: Readable, onClose: (error: Error) => void) {
    super();
    output.on("data", (chunk: Buffer) => this.receive(chunk));
    output.once("end", () => this.close(new Error("Chrome closed its debugging pipe.")));
    for (const pipe of [input, output]) pipe.on("error", (error) => this.close(error));
    this.once("disconnect", onClose);
  }

  get disconnected() { return this.failure !== undefined; }

  private receive(chunk: Buffer) {
    try {
      // A GIF or several PNGs can span thousands of reads. Keep slices and concatenate once per reply.
      let start = 0;
      for (let end = chunk.indexOf(0); end >= 0; end = chunk.indexOf(0, start)) {
        this.fragments.push(chunk.subarray(start, end));
        start = end + 1;
        const { id, method, params, sessionId, error, result } = JSON.parse(Buffer.concat(this.fragments).toString("utf8"));
        this.fragments = [];
        if (id === undefined) this.emit(method, params, sessionId);
        else {
          const request = this.pending.get(id);
          if (error) request?.reject(new Error(error.message));
          else request?.resolve(result);
        }
      }
      if (start < chunk.length) this.fragments.push(chunk.subarray(start));
    } catch (error) {
      this.close(new Error("Invalid Chrome DevTools message", { cause: error }));
    }
  }

  send(method: string, params = {}, session?: string, signal?: AbortSignal): Promise<any> {
    if (this.failure) return Promise.reject(this.failure);
    if (signal?.aborted) return Promise.reject(signal.reason);
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const abort = () => finish(reject, signal!.reason);
      const finish = (settle: (value: any) => void, value: any) => {
        this.pending.delete(id);
        signal?.removeEventListener("abort", abort);
        settle(value);
      };
      this.pending.set(id, { session, resolve: (value) => finish(resolve, value), reject: (error) => finish(reject, error) });
      signal?.addEventListener("abort", abort, { once: true });
      this.input.write(JSON.stringify({ id, method, params, sessionId: session }) + "\0");
    });
  }

  /** Drop pending page requests when a target is gone. Late responses have no waiting caller. */
  cancelSession(session: string) {
    for (const request of this.pending.values()) {
      if (request.session === session) request.reject(new Error("Chrome closed the render page."));
    }
  }

  close(error: Error) {
    if (this.failure) return;
    this.failure = error;
    this.fragments = [];
    for (const request of this.pending.values()) request.reject(error);
    this.emit("disconnect", error);
  }
}
