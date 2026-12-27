/* Persists editor designs and connects the editor to the claude.ai page's inbox, assets, downloads and sampler. */

// Bound permission requests and initial reads. A late reply cannot change the open store.
async function within(read, timeout) {
  let timer;
  try {
    return await Promise.race([
      new Promise(resolve => { timer = setTimeout(() => resolve(null), timeout); }),
      Promise.resolve().then(read),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// The injected decoder can provide the same dimensions and optional canvas encoder in tests.
export async function measureImage(blob) {
  const image = await createImageBitmap(blob);
  return {
    w: image.width, h: image.height, close: () => image.close(),
    toDataURL(w, h) {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(image, 0, 0, w, h);
      return canvas.toDataURL();
    },
  };
}

// Give the click time to use the Blob URL before releasing it in either store.
export async function downloadBlob(filename, blob) {
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    try { a.click(); }
    finally { setTimeout(() => URL.revokeObjectURL(a.href), 0); }
    return true;
  } catch { return false; }
}

// Claim each inbox ID before calling the editor, even when that batch's acknowledgement fails.
function listenInbox(db, seen, fn) {
  let pending = [];
  let running = false;
  let active = true;
  async function drain() {
    if (running) return;
    running = true;
    try {
      while (active && pending.length) {
        const { id, data } = pending.shift();
        if (seen.has(id) || data.done) continue;
        seen.add(id);
        let results;
        try {
          const ops = data.ops ?? JSON.parse(data.json);
          if (!Array.isArray(ops)) throw new Error("Inbox operations must be an array");
          results = await fn({ label: data.label, ops });
        } catch (error) {
          results = [{ ok: false, error: error.message }];
        }
        // An acknowledgement error must never replay changes or block later batches.
        try {
          await db.doc(`inbox/${id}`).update({ done: true, results: JSON.stringify(results) });
        } catch { /* The ID stays claimed for this page. */ }
      }
    } finally {
      running = false;
    }
  }
  const unsubscribe = db.collection("inbox").onSnapshot(({ docs }) => {
    pending = docs.map(snap => ({ id: snap.id, data: snap.data() }))
      .sort((a, b) => a.data.at - b.data.at);
    void drain();
  });
  return () => { active = false; unsubscribe?.(); };
}

export async function openStore({ id = "main", claude = globalThis.claude, local,
  timeout = 10000, measure = measureImage } = {}) {
  const key = `desma:${id}`;
  const namespaces = new Map();
  // Resolve each namespace on demand and remember the result, including a denial or timeout.
  function use(name) {
    if (!namespaces.has(name)) namespaces.set(name, within(() => claude?.use(name) ?? null, timeout));
    return namespaces.get(name);
  }

  const db = claude ? await use("db") : null;
  const where = claude ? (db ? "db" : "none") : "local";
  let ref, record, design = null, canSave = false;
  // A failed read or an offline miss closes the write gate for this store's lifetime.
  try {
    if (db) {
      ref = db.doc(`designs/${id}`);
      const snap = await within(() => ref.get(), timeout);
      if (snap?.exists) record = snap.data();
      canSave = !!snap && (snap.exists || snap.metadata?.fromCache !== true);
    } else if (where === "local") {
      if (local === undefined) local = globalThis.localStorage;
      if (local) {
        record = JSON.parse(local.getItem(key));
        canSave = true;
      }
    }
    if (record) design = JSON.parse(record.json);
  } catch { canSave = false; }

  let timer = null, pending = null, running = null;
  let status = canSave ? "saved" : "unread";
  const listeners = new Set(), seen = new Set();
  function report(value) {
    status = value;
    for (const fn of listeners) fn(value);
  }

  // Consume changes in order, retaining only the newest queued copy during a write.
  async function writePending() {
    try {
      while (pending && timer === null) {
        const change = pending;
        pending = null;
        if (change.json === record?.json) { report("saved"); continue; }
        const next = { v: 1, ...change, at: Date.now(), rev: (record?.rev ?? 0) + 1 };
        report("saving");
        try {
          if (ref) await ref.set(next);
          else local.setItem(key, JSON.stringify(next));
          record = next;
        } catch {
          report("failed");
          if (pending) continue;
          pending = change;
          return;
        }
        report("saved");
      }
    } finally {
      running = null;
    }
  }
  function drain() {
    running ??= Promise.resolve().then(writePending);
    return running;
  }

  return {
    where, design, canSave,
    save(value) {
      if (!canSave) { report("unread"); return; }
      // The editor supplies the built-in kinds again on load. Persist only kinds made in the design.
      const kinds = Object.fromEntries(Object.entries(value.kinds).filter(([, kind]) => kind.by !== "machine"));
      pending = { name: value.name, json: JSON.stringify({ ...value, kinds }) };
      clearTimeout(timer);
      timer = setTimeout(() => { timer = null; void drain(); }, 1200);
    },
    flush() {
      if (!canSave) { report("unread"); return Promise.resolve(); }
      clearTimeout(timer);
      timer = null;
      return drain();
    },
    onStatus(fn) { listeners.add(fn); fn(status); return () => listeners.delete(fn); },
    onInbox(fn) { return db ? listenInbox(db, seen, fn) : () => {}; },
    async upload(blob) {
      const assets = await use("assets");
      const image = await measure(blob);
      try {
        const name = blob.name?.replace(/\.[^.]+$/, "") || "Picture";
        const { w, h } = image;
        if (assets) {
          const { id } = await assets.upload(blob);
          return { src: `/_blob/${id}`, w, h, name };
        }
        // Keep the aspect ratio and report the dimensions of the embedded image.
        const scale = Math.min(1, 1600 / Math.max(w, h));
        const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
        return { src: await image.toDataURL(width, height), w: width, h: height, name };
      } finally { image.close?.(); }
    },
    async download(filename, blob) {
      const downloads = await use("downloads");
      try {
        if (downloads) return (await downloads.save({ filename, data: blob })) !== false;
        return downloadBlob(filename, blob);
      } catch { return false; }
    },
    ask: () => use("sample"),
  };
}
