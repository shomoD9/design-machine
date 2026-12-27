/* Connects editor.js and brandpage.js to the Mac server, keeping edits in server order and showing linked sessions. */
import { equal } from "./doc.js";
import { createReplica } from "./replica.js";
import { downloadBlob, measureImage } from "./store.js";

const json = value => JSON.parse(JSON.stringify(value));
const post = value => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });
const put = (body, type) => ({ method: "PUT", headers: { "Content-Type": type }, body });
const listen = (set, fn) => { set.add(fn); return () => set.delete(fn); };
const emit = (set, value) => { for (const fn of [...set]) fn(value); };

// Send only new replies and changed fields so concurrent additions can be replayed in order.
function* talkChanges(before, after) {
  const old = new Map(before.map(comment => [comment.id, comment]));
  for (const comment of after) {
    const { id, replies = [], ...fields } = comment;
    const prior = old.get(id);
    old.delete(id);
    if (!prior) { yield ["talk.add", { comment }]; continue; }
    const previous = prior.replies ?? [];
    // A save can carry an older thread plus a new reply. Match known replies beyond the common prefix.
    let prefix = 0;
    while (prefix < previous.length && prefix < replies.length && equal(previous[prefix], replies[prefix])) prefix++;
    const remaining = previous.slice(prefix);
    for (const reply of replies.slice(prefix)) {
      const index = remaining.findIndex(item => equal(item, reply));
      if (index < 0) yield ["talk.reply", { comment: id, reply }];
      else remaining.splice(index, 1);
    }
    const set = Object.fromEntries(Object.entries(fields).filter(([key, value]) => !equal(prior[key], value)));
    if (Object.keys(set).length) yield ["talk.set", { comment: id, set }];
  }
  for (const comment of old.keys()) yield ["talk.drop", { comment }];
}

// The server explains a refusal in a sentence meant for the person.
const refusal = response => response.json().then(({ error }) => typeof error === "string" ? error : undefined, () => undefined);

// The sheet of a search comes as base64 in its line of JSON.
function pictureBlob(text) {
  const binary = atob(text), bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: "image/png" });
}

export async function openLive({ design, client = crypto.randomUUID(), base = "", fetch = globalThis.fetch,
  Events = globalThis.EventSource, every = 40, measure = measureImage, signal }) {
  signal?.throwIfAborted();
  const path = `/api/designs/${encodeURIComponent(typeof design === "string" ? design : design.id)}`;
  const request = (url, options) => fetch(base + url, options);
  // Uploads use HTTP status directly. The run queue handles retryable failures.
  async function checked(url, options) {
    const response = await request(url, options);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  }
  // The person reads these errors. A request that was called off fails with the reason of its signal instead.
  async function answered(url, options, read = response => response.json()) {
    const lost = () => { options?.signal?.throwIfAborted(); throw new Error("Desma did not answer. Try again."); };
    const response = await request(url, options).catch(lost);
    if (response.ok) return read(response).catch(lost);
    const why = await refusal(response);
    options?.signal?.throwIfAborted();
    throw new Error(why ?? "Desma could not do that. Try again.");
  }
  const nothing = async () => {};

  const linkChanges = new Set();
  let links = [];
  // The server skips seen-only changes, so each message supplies its own ordered snapshot.
  function linked(value) {
    links = [...value].sort((a, b) => b.seen - a.seen);
    emit(linkChanges, links);
  }

  const changes = new Set(), talks = new Set(), statuses = new Set(), gones = new Set(), waiters = new Set();
  const pending = new Map(), outbox = new Map();
  let replica, opening, folder, source, capture, mark, agreed = [], rev;
  let status = "saved", ready = false, closed = false, timer, sending, lastStart = -Infinity, retryAt = 0, delay = 500;
  const report = value => { if (status !== value) { status = value; emit(statuses, value); } };
  function settle(error) {
    for (const waiter of waiters) error ? waiter.reject(error) : waiter.resolve();
    waiters.clear();
  }

  // Keep transport acceptance separate from the echoed order used to reconcile the replica.
  function schedule() {
    if (closed || !ready || sending || timer !== undefined || !outbox.size) return;
    timer = setTimeout(send, Math.max(0, lastStart + every - Date.now(), retryAt - Date.now()));
  }
  async function send() {
    timer = undefined;
    if (!outbox.size) return;
    const commands = [...outbox.values()];
    sending = new AbortController();
    lastStart = Date.now();
    report("saving");
    let response;
    try { response = await request(path + "/run", { ...post({ client, commands }), signal: sending.signal }); }
    catch { /* A dropped response is retried with the same command IDs. */ }
    sending = null;
    if (closed) return;
    // The native window may still be replacing its cookie after a server restart.
    if (!response || response.status === 401 || response.status >= 500) {
      if (commands.some(({ id }) => outbox.has(id))) {
        retryAt = Date.now() + delay;
        delay = Math.min(delay * 2, 8000);
        report("failed");
      }
    } else {
      for (const { id } of commands) outbox.delete(id);
      retryAt = 0;
      delay = 500;
      if (!response.ok) {
        for (const { id } of commands) pending.delete(id);
        report("failed");
        settle(new Error(`Command batch rejected (HTTP ${response.status})`));
        connect();
      } else if (!outbox.size) { report("saved"); settle(); }
    }
    schedule();
  }

  // Capture core events so rollback and replay can publish one change after the new order is settled.
  function run(command) {
    capture = null;
    return replica.run(command);
  }
  function submit(action, fields = {}) {
    if (closed) throw new Error("Live store is closed");
    const command = json({ ...fields, id: crypto.randomUUID(), at: Date.now(), do: action });
    if (!pending.size) mark = replica.mark();
    pending.set(command.id, command);
    outbox.set(command.id, command);
    const oldStep = action === "undo" ? replica.doc.currentStep : null;
    const result = run(command), event = capture;
    const step = action === "redo" && event ? replica.doc.currentStep : oldStep;
    schedule();
    if (event) emit(changes, event);
    if (action === "apply") return result;
    if (action === "goto" && result) throw new Error(result[0].error);
    if (action === "undo" || action === "redo") return event ? step : null;
  }
  const doc = {
    get state() { return replica.doc.state; }, get history() { return replica.doc.history; },
    get cursor() { return replica.doc.cursor; }, find: id => replica.doc.find(id),
    on: fn => listen(changes, fn),
    // A command without a name for its agent leaves the field out: JSON drops undefined.
    apply: (ops, { by = "you", label = "", merge = null, agent } = {}) => submit("apply", { ops, by, label, merge, agent: agent || undefined }),
    begin: ({ by = "you", label = "", agent } = {}) => submit("begin", { by, label, agent: agent || undefined }), end: () => submit("end"),
    undo: () => submit("undo"), redo: () => submit("redo"), goto: index => submit("goto", { index }),
  };

  function talkIfChanged(prev) {
    if (!equal(prev, replica.comments)) emit(talks, json(replica.comments));
  }
  function replayPending() {
    mark = pending.size ? replica.mark() : null;
    agreed = [];
    for (const command of pending.values()) run(command);
  }

  // A fresh snapshot names all accepted local IDs, even when its compacted log omits them.
  function opened(data) {
    const prev = replica?.doc.state, talk = replica?.comments, hadOutbox = outbox.size > 0;
    replica = createReplica(data.base);
    replica.doc.on(event => { capture = event; });
    for (const command of data.commands) run(command);
    for (const id of data.yours) { pending.delete(id); outbox.delete(id); }
    rev = data.rev;
    folder = data.path ?? folder;
    ready = true;
    linked(data.links ?? []);
    replayPending();
    if (!prev) opening = { ...doc.state, comments: json(replica.comments) };
    else {
      talkIfChanged(talk);
      emit(changes, { state: doc.state, prev, by: "you", label: "", cause: "load" });
    }
    if (hadOutbox && !outbox.size) { retryAt = 0; delay = 500; settle(); }
    if (!outbox.size) report("saved");
    schedule();
  }

  function received(data) {
    if (!ready || data.rev <= rev) return;
    if (data.rev !== rev + 1) { connect(); return; }
    rev = data.rev;

    // Echoes at the head already ran in this order. Keep them for a later rollback.
    let i = 0;
    while (i < data.commands.length && pending.size && pending.keys().next().value === data.commands[i].id) {
      const command = data.commands[i++];
      pending.delete(command.id);
      agreed.push(command);
    }
    while (i < data.commands.length && !pending.size) {
      mark = null;
      agreed = [];
      const talk = replica.comments;
      run(data.commands[i++]);
      const event = capture;
      talkIfChanged(talk);
      if (event) emit(changes, event);
    }
    if (i === data.commands.length) {
      if (!pending.size) { mark = null; agreed = []; }
      return;
    }

    // Rebuild the agreed prefix, then put the unacknowledged local commands back on top.
    const prev = doc.state, talk = replica.comments;
    replica.restore(mark);
    for (const command of agreed) run(command);
    let event;
    for (const command of data.commands.slice(i)) {
      pending.delete(command.id);
      run(command);
      event = capture ?? event;
    }
    replayPending();
    const command = data.commands.at(-1), state = doc.state;
    const { by = "you", label = "", agent, do: cause } = command;
    const change = { ...(event ?? { by, label, cause, ...(agent && { agent }) }), prev, state };
    talkIfChanged(talk);
    if (!equal(prev, state)) emit(changes, change);
  }

  // Stop the stream, abort the active send and release callers waiting for acceptance.
  function close() {
    closed = true;
    signal?.removeEventListener("abort", abort);
    source?.close();
    clearTimeout(timer);
    sending?.abort();
    pending.clear();
    outbox.clear();
    agreed = [];
    mark = null;
    settle(new Error("Live store is closed"));
  }

  // The browser retries a dropped stream by itself. It gives up when the server refuses one, which happens after the
  // server restarted, until the app has set its new cookie. So ask why, stop for a design that is gone, else try again.
  async function refused(stream) {
    const code = (await request(path).catch(() => null))?.status;
    if (closed || source !== stream) return;
    if (code === 404 && opening) { close(); emit(gones); return; }
    if (!opening && (code === 404 || code === 422)) {
      close();
      failed(new Error(code === 404 ? "It is not on this Mac any more." : "Its file could not be read."));
      return;
    }
    setTimeout(() => { if (!closed && source === stream) connect(); }, 1000);
  }

  // Replacing a stream invalidates callbacks from the old connection.
  let started, failed;
  const first = new Promise((resolve, reject) => { started = resolve; failed = reject; });
  // Going Home during startup can end the connection before the editor has a store to close.
  function abort() { close(); failed(signal.reason); }
  signal?.addEventListener("abort", abort, { once: true });
  function connect() {
    ready = false;
    clearTimeout(timer);
    timer = undefined;
    source?.close();
    const stream = source = new Events(base + path + `/live?client=${encodeURIComponent(client)}`);
    const on = (type, fn) => stream.addEventListener(type, event => {
      if (!closed && source === stream) fn(event.data ? JSON.parse(event.data) : undefined);
    });
    on("open", data => { if (data) { opened(data); started(); } });
    on("run", received);
    on("links", linked);
    on("error", () => { report("failed"); if (stream.readyState === 2) void refused(stream); });
    on("gone", data => { close(); failed(new Error("Design is gone")); emit(gones, data); });
  }
  connect();
  await first;

  return {
    where: "server", canSave: true, design: opening, doc, get path() { return folder; },
    save(value) { if (Array.isArray(value.comments)) for (const [action, fields] of talkChanges(replica.comments, json(value.comments))) submit(action, fields); },
    onTalk: fn => listen(talks, fn), onGone: fn => listen(gones, fn),
    onStatus(fn) { const off = listen(statuses, fn); fn(status); return off; },
    onInbox() { return () => {}; },
    flush() { return outbox.size ? new Promise((resolve, reject) => waiters.add({ resolve, reject })) : Promise.resolve(); },
    async upload(blob) {
      const image = await measure(blob);
      try {
        const { src } = await (await checked("/api/pictures", {
          method: "POST", body: blob, headers: { "Content-Type": blob.type },
        })).json();
        return { src, w: image.w, h: image.h, name: blob.name?.replace(/\.[^.]+$/, "") || "Picture" };
      } finally { image.close?.(); }
    },
    // Openly licensed pictures. photos() stores what it finds, and its sheet shows them in the same order for an agent.
    // listPhotos() stores nothing: its thumbnails are on the archives' hosts, and keepPhoto() stores the one that was picked.
    async photos({ words, count, min, shape, sheet }, { signal } = {}) {
      const found = await answered("/api/photos", { ...post({ words, count, min, shape, sheet }), signal });
      return { photos: found.photos, notes: found.notes, problem: found.problem, sheet: found.sheet ? pictureBlob(found.sheet) : null };
    },
    listPhotos: ({ words, count, min, shape }, { signal } = {}) => answered("/api/photos", { ...post({ list: true, words, count, min, shape }), signal }),
    keepPhoto: (id, { signal } = {}) => answered("/api/photos/keep", { ...post({ id }), signal }),
    // Takes the background out of a stored picture. `at` is [x, y] in parts of it from 0 to 1 and keeps the subject at that point;
    // without it every subject is kept. The answer is { src, w, h, crop: { x, y, w, h }, from: { w, h }, subjects }.
    cutOut: (src, at, { signal } = {}) => answered("/api/pictures/cut", { ...post({ src, at }), signal }),
    // Whom the pictures from the archives in this design are by.
    credits: async () => (await answered(path + "/credits")).credits,
    download: downloadBlob, thumb: blob => checked(path + "/thumb", put(blob, blob.type)),
    get links() { return links; },
    onlinks: fn => listen(linkChanges, fn),
    unlink: id => answered(path + "/unlink", post({ link: id }), nothing),
    close,
  };
}
