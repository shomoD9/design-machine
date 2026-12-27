/* Stores immutable designs and their operation history. The window (editor.js, brandpage.js), the live connection (live.js)
   and the server (host.js) all change a design through it. */
// replica.js also uses the operation runner and its checkpoints on the server and in each client.
import { refit, sizes } from "./fit.js";
import { boundsOf } from "./snap.js";
import { KINDS } from "./kinds.js";
import { STYLE_KEYS, find, mark, shift, snap, tidy } from "./words.js";

const forbidden = new Set(["__proto__", "prototype", "constructor"]);
const builtins = new Set(["text", "shape", "line", "path", "image"]);
const elFields = "id kind name x y w h r o blend lock hide group p fx";
const fxFields = "id kind on p";
const transforms = new Set(["turn", "scale", "move"]);
const defaults = { r: 0, o: 1, blend: "normal", lock: false, hide: false, group: null, p: {}, fx: [] };
let serial = 0;
export const uid = (prefix = "id") => `${prefix}-${Date.now().toString(36)}-${(++serial).toString(36)}`;

function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}

// Copy incoming JSON and validate keys and numbers before touching the document.
export function copy(value) {
  if (typeof value === "number") requireThat(Number.isFinite(value), "non-finite number");
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(copy);
  return Object.fromEntries(Object.entries(value).map(([key, child]) => {
    safePath(key);
    return [key, copy(child)];
  }));
}

function safePath(key) {
  requireThat(!key.split(".").some(part => forbidden.has(part)), "unsafe key");
}

function validId(id) {
  requireThat(typeof id === "string" && id.length, "invalid id");
  safePath(id);
  return id;
}

function keyFor(value, prefix, makeId) {
  return validId(value.id === undefined ? makeId(prefix) : value.id);
}

// Shared frozen nodes already belong to this document and can be skipped.
export function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

export function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && equal(a[key], b[key]));
}

function patch(value, set, fields) {
  requireThat(set && typeof set === "object" && !Array.isArray(set), "invalid set");
  for (const key of Object.keys(set)) requireThat(fields.split(" ").includes(key), `unknown field: ${key}`);
  return { ...value, ...set };
}

function indexOf(list, id) {
  const index = list.findIndex(value => value.id === validId(id));
  requireThat(index >= 0, `unknown id: ${id}`);
  return index;
}

function insert(list, value, at = list.length) {
  requireThat(Number.isInteger(at), "invalid index");
  const index = Math.max(0, Math.min(at, list.length));
  return [...list.slice(0, index), value, ...list.slice(index)];
}

const replace = (list, index, value) => list.map((entry, i) => i === index ? value : entry);
const without = (list, index) => list.filter((_, i) => i !== index);

// A one-layer move walks from the far end so each chosen layer crosses at most one unchosen layer.
function order(list, selected, to) {
  const marked = value => selected.has(value.id);
  if (to === "forward" || to === "backward") {
    const result = [...list];
    const step = to === "forward" ? 1 : -1;
    for (let i = step > 0 ? result.length - 2 : 1; i >= 0 && i < result.length; i -= step) {
      if (marked(result[i]) && !marked(result[i + step])) {
        [result[i], result[i + step]] = [result[i + step], result[i]];
      }
    }
    return result;
  }
  const rest = list.filter(value => !marked(value));
  const moved = list.filter(marked);
  const at = to === "front" ? rest.length : to === "back" ? 0 : to;
  requireThat(Number.isInteger(at), "invalid order");
  const index = Math.max(0, Math.min(at, rest.length));
  return [...rest.slice(0, index), ...moved, ...rest.slice(index)];
}

function findEl(state, id) {
  for (const page of state.pages) {
    const index = page.els.findIndex(el => el.id === id);
    if (index >= 0) return { page, el: page.els[index], index };
  }
  return null;
}

function kindFor(state, id, type) {
  validId(id);
  const kind = Object.hasOwn(state.kinds, id) ? state.kinds[id] : null;
  requireThat(kind ? kind.type === type : type === "element" && builtins.has(id), `unknown kind: ${id}`);
  return kind;
}

// The value every control of a kind starts from.
const starts = kind => Object.fromEntries((kind?.params || []).filter(param => Object.hasOwn(param, "value")).map(param => [param.id, param.value]));

function paramsFor(state, value, type) {
  return { ...starts(kindFor(state, value.kind, type)), ...value.p };
}

// A page line says where the adds after it go, unless an add names a page of its own. The list is resolved as the caller
// consumes it, so a page can be made or removed earlier in that same list. After a line that names no page of the design the
// adds are refused too, because on another page they would only have to be found and moved.
function pageLine(op) {
  return !!op && Object.keys(op).length === 1 && Object.hasOwn(op, "page");
}

function* pageOps(ops, current, pages) {
  for (const op of ops) {
    if (pageLine(op)) current = op.page;
    yield op?.op === "add" && !op.page ? { ...op, page: current === undefined ? pages()[0].id : current } : op;
  }
}

// Compare case and common spelling variants first, then a single insertion, deletion or replacement. One letter says too
// little about a name as short as x or el, so at least two others have to agree.
function nearName(key, names) {
  const plain = name => name.toLowerCase().replace(/our/g, "or").replace(/ise/g, "ize").replace(/re$/, "er");
  const word = plain(key);
  return names.find(name => plain(name) === word) ?? names.find(name => {
    const [short, long] = [word, plain(name)].sort((a, b) => a.length - b.length);
    const same = short.length === long.length ? 1 : 0;
    if (long.length - short.length > 1 || short.length - same < 2) return false;
    let i = 0;
    while (i < short.length && short[i] === long[i]) i++;
    return short.slice(i + same) === long.slice(i + 1);
  });
}

// What an agent's operation set that its kind does not have, or that lies outside what the control offers. The value is kept
// as it was sent, so older programs and newer documents go on working, and the result says what became of it.
function operationNote(state, op, id) {
  const notes = new Set(), unknown = new Map();
  const missing = (key, names, type, kind) => {
    const near = nearName(key, names), at = `${type} ${kind}`;
    if (near) { notes.add(`no ${type} ${JSON.stringify(key)} on ${kind}; did you mean ${JSON.stringify(near)}?`); return; }
    // Several strange names on one kind share a single list of the names it has.
    if (!unknown.has(at)) unknown.set(at, { type, kind, names, keys: new Set() });
    unknown.get(at).keys.add(JSON.stringify(key));
  };
  const some = list => `${list.slice(0, 20).join(", ")}${list.length > 20 ? ", …" : ""}`;
  const fields = (value, kind, all) => {
    const names = all.split(" ");
    for (const key of Object.keys(value ?? {})) if (!names.includes(key)) missing(key, names, "field", kind);
  };
  const controls = (values, kind) => {
    if (!kind) return;
    const params = (Object.hasOwn(state.kinds, kind) ? state.kinds[kind] : KINDS[kind])?.params ?? [];
    for (const [key, value] of Object.entries(values ?? {})) {
      const param = params.find(param => param.id === key);
      if (!param) missing(key, params.map(param => param.id), "control", kind);
      else if (param.type === "range") {
        // A program can leave a limit out. Something that is not a number lies outside any limit.
        const low = !Number.isFinite(param.min) || value >= param.min, high = !Number.isFinite(param.max) || value <= param.max;
        if (!low || !high) notes.add(`${key} ${JSON.stringify(value)} is ${Number.isFinite(param.min) && Number.isFinite(param.max)
          ? `outside ${param.min} to ${param.max}` : low ? `over ${param.max}` : `under ${param.min}`}`);
      } else if (param.type === "select" && Array.isArray(param.options)) {
        // An option is a value, or a value with its label.
        const options = param.options.map(option => Array.isArray(option) ? option[0] : option);
        if (!options.includes(value)) notes.add(`${key} ${JSON.stringify(value)} is not an option on ${kind}; choose ${some(options)}`);
      }
    }
  };
  const effect = fx => { fields(fx, fx.kind, fxFields); controls(fx.p, fx.kind); };
  const whole = el => {
    fields(el, el.kind, elFields);
    controls(el.p, el.kind);
    for (const fx of el.fx ?? []) effect(fx);
  };
  if (op.op === "add") whole(op.el);
  else if (op.op === "page.add") for (const el of op.page.els ?? []) whole(el);
  else if (op.op === "fx.add") effect(op.fx);
  else if (op.op === "set") {
    for (const target of op.ids ?? [id]) {
      const match = findEl(state, op.set.id ?? target);
      if (!match) continue;
      const { el } = match;
      for (const [key, value] of Object.entries(op.set)) {
        const path = key.split(".");
        if (key === "p") controls(value, el.kind);
        else if (key === "fx") value?.forEach(effect);
        else if (path.length === 1) fields({ [key]: value }, el.kind, elFields);
        else if (path[0] === "p") controls({ [path[1]]: value }, el.kind);
        else if (path[2] === "p") controls({ [path[3]]: value }, el.fx.find(fx => fx.id === path[1])?.kind);
      }
    }
  }
  for (const { type, kind, names, keys } of unknown.values()) {
    notes.add(`no ${type}${keys.size > 1 ? "s" : ""} ${some([...keys])} on ${kind}; it has ${names.length ? some(names) : `no ${type}s`}`);
  }
  return [...notes].join("; ");
}

// Sizes and opacity are normalized at the point where a box enters or changes.
function sized(value) {
  for (const key of ["w", "h"]) {
    requireThat(Number.isFinite(value[key]), `invalid ${key}`);
    value[key] = Math.max(1, value[key]);
  }
  return value;
}

function effect(state, fx, fill, makeId) {
  kindFor(state, fx.kind, "effect");
  return { on: true, ...fx, id: keyFor(fx, "fx", makeId), p: fill ? paramsFor(state, fx, "effect") : fx.p ?? {} };
}

function element(state, el, fill, makeId) {
  kindFor(state, el.kind, "element");
  if (el.group != null) validId(el.group);
  const effects = (el.fx ?? []).map(fx => {
    const next = effect(state, fx, fill, makeId);
    return equal(fx, next) ? fx : next;
  });
  unique(effects);
  const value = { ...defaults, ...el, id: keyFor(el, "el", makeId), fx: equal(effects, el.fx) ? el.fx : effects };
  // A line runs along its width, so one with a height alone would be a dot. It is the upright line it describes, which is kept as
  // the editor keeps one: its length as the width, turned a quarter around the same middle.
  if (value.kind === "line" && value.w <= 1 && value.h > 1) Object.assign(value, { x: value.x + (value.w - value.h) / 2, y: value.y + (value.h - 1) / 2, w: value.h, h: 1, r: (value.r + 90) % 360 });
  sized(value);
  for (const key of ["x", "y", "r", "o"]) requireThat(Number.isFinite(value[key]), `invalid ${key}`);
  value.o = Math.max(0, Math.min(1, value.o));
  if (fill) value.p = styled(value.kind, paramsFor(state, el, "element"));
  return value;
}

// What each key of a mark has to hold, which is what the control of the same name holds.
const name = value => typeof value === "string" && value.trim() !== "";
const amount = value => Number.isFinite(value) && value > 0;
const toggle = value => typeof value === "boolean";
const markValues = { font: name, size: amount, weight: amount, italic: toggle, color: name, underline: toggle, strike: toggle };

function markStyle(set, empty = () => false) {
  requireThat(set && typeof set === "object" && !Array.isArray(set), "invalid mark");
  for (const [key, value] of Object.entries(set)) {
    requireThat(STYLE_KEYS.includes(key), `unknown mark key: ${key}`);
    requireThat(empty(value) || markValues[key](value), `invalid mark ${key}`);
  }
  return set;
}

// The marks of a text element, checked and put in order against its words. Other kinds have none.
function styled(kind, p) {
  if (kind !== "text" || p?.marks === undefined) return p;
  requireThat(Array.isArray(p.marks), "invalid marks");
  for (const { from, to, ...style } of p.marks.map(one => one ?? {})) {
    requireThat(Number.isInteger(from) && Number.isInteger(to), "invalid mark range");
    markStyle(style);
  }
  const marks = tidy(p.marks, wordsOf(p));
  return equal(marks, p.marks) ? p : { ...p, marks };
}

// The renderer draws a missing text as nothing and anything else as a string, so marks count characters the same way.
const wordsOf = p => String(p?.text ?? "");

function unique(list) {
  const ids = new Set(list.map(value => validId(value.id)));
  requireThat(ids.size === list.length, "duplicate id");
}

function locked(el, by, op, set) {
  if (by === "claude" && (el.lock || (set && Object.hasOwn(set, "lock")))) throw new Error("locked by the person");
  if (by === "you" && el.lock && !["order", "remove"].includes(op) && !(set && Object.hasOwn(set, "lock"))) {
    throw new Error("locked by the person");
  }
}

// Apply dotted setters to copies of the parameter map or the one affected effect.
function setElement(state, el, set, makeId, agent = false) {
  requireThat(set && typeof set === "object" && !Array.isArray(set), "invalid set");
  let next = { ...el };
  for (const [key, value] of Object.entries(set)) {
    const path = key.split(".");
    if (path.length === 2 && path[0] === "p" && path[1]) {
      next.p = { ...next.p, [path[1]]: value };
    } else if (path[0] === "fx" && ((path.length === 3 && path[2] === "on") || (path.length === 4 && path[2] === "p" && path[3]))) {
      const i = indexOf(next.fx, path[1]);
      const fx = next.fx[i];
      const changed = path[2] === "on" ? { ...fx, on: value } : { ...fx, p: { ...fx.p, [path[3]]: value } };
      next.fx = replace(next.fx, i, changed);
    } else {
      // A field this editor does not have is kept for an agent, as `add` keeps it, and the note on the result names it. A
      // path that leads nowhere is still refused, because kept as a name it would mean nothing to anyone.
      if (agent && path.length === 1) next[key] = value;
      else next = patch(next, { [key]: value }, elFields);
    }
  }
  next = element(state, next, false, makeId);
  if (next.p !== el.p && next.kind === "text") {
    // New words keep the marks they had, wherever those words come from. A setter that names the marks, or replaces the
    // whole map of controls, has said what they are.
    const named = Object.hasOwn(set, "p.marks") || Object.hasOwn(set, "p"), [was, now] = [wordsOf(el.p), wordsOf(next.p)];
    if (named) next.p = styled(next.kind, next.p);
    else if (was !== now && next.p.marks?.length) next.p = { ...next.p, marks: shift(tidy(next.p.marks, was), was, now) };
  }
  // Preserve nested references when a setter supplies an equivalent value.
  for (const key of ["fx", "p"]) if (equal(el[key], next[key])) next[key] = el[key];
  return next;
}

// Angles stay from -180 up to 180, where the Rotate field and a turn by hand in canvas.js keep them.
const half = angle => ((angle + 180) % 360 + 360) % 360 - 180;
const pair = value => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);

// Displace the centres as a rigid body, or scale their distances and lengths around the same pivot.
function transform(state, op, els) {
  const { by, around } = op;
  if (op.op === "move") return el => ({ x: el.x + by[0], y: el.y + by[1] });
  if ((op.op === "turn" && by === 0) || (op.op === "scale" && by === 1)) return () => ({});
  const box = boundsOf(els), [px, py] = around ?? [box.x + box.w / 2, box.y + box.h / 2];
  if (op.op === "turn") {
    const angle = (by % 360) * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    return el => {
      const dx = el.x + el.w / 2 - px, dy = el.y + el.h / 2 - py;
      return { x: px + dx * cos - dy * sin - el.w / 2, y: py + dx * sin + dy * cos - el.h / 2, r: half(el.r + by) };
    };
  }
  return el => {
    const w = Math.max(1, el.w * by), h = Math.max(1, el.h * by);
    // Old records can rely on a primitive's starting values without storing them in p.
    const p = { ...starts(state.kinds[el.kind] ?? KINDS[el.kind]), ...el.p };
    return { x: px + (el.x + el.w / 2 - px) * by - w / 2, y: py + (el.y + el.h / 2 - py) * by - h / 2, w, h, ...sizes({ ...el, p }, by) };
  };
}

// Give a style to some of the words of a text: the nth place they appear, or a range of offsets.
function markText(el, op) {
  requireThat(el.kind === "text", `not a text: ${el.id}`);
  const { set, words, nth = 1 } = op, all = wordsOf(el.p);
  markStyle(set, value => value === null);
  requireThat(Object.keys(set).length, "invalid mark");
  let range;
  if (words !== undefined) {
    requireThat(typeof words === "string" && words && Number.isInteger(nth) && nth > 0, "invalid words or nth");
    range = find(all, words, nth);
    requireThat(range, `"${words}" is not in that text${nth > 1 ? ` ${nth} times` : ""}`);
  } else {
    requireThat(Number.isInteger(op.from) && Number.isInteger(op.to), "send words, or from and to");
    range = snap(all, op.from, op.to);
    requireThat(range.from < range.to, "there are no words in that range");
  }
  const old = el.p?.marks ?? [], marks = mark(tidy(old, all), range.from, range.to, set);
  return equal(marks, old) ? el : { ...el, p: { ...el.p, marks } };
}

function changeEffect(state, el, op, makeId) {
  let fx;
  if (op.op === "fx.add") {
    fx = effect(state, op.fx, true, makeId);
    const next = insert(el.fx, fx, op.at);
    unique(next);
    return { ...el, fx: next };
  }
  const i = indexOf(el.fx, op.fx);
  fx = op.op === "fx.remove" ? without(el.fx, i) : order(el.fx, new Set([op.fx]), op.to);
  return { ...el, fx };
}

// Resolve every target and check permissions before applying any part of a multi-element operation.
function changeElements(state, op, by, makeId) {
  const ungroup = op.op === "ungroup";
  const transforming = transforms.has(op.op), grouped = ungroup || (transforming && op.group !== undefined);
  if (op.op === "group" || grouped) validId(op.group);
  if (transforming) requireThat(grouped ? op.ids === undefined : Array.isArray(op.ids), "Give ids or group.");
  const ids = grouped ? state.pages.flatMap(page => page.els.filter(el => el.group === op.group).map(el => el.id))
    : op.ids ?? [op.id];
  requireThat(Array.isArray(ids) && ids.length, grouped ? `unknown id: ${op.group}` : "missing ids");
  const targets = new Set(ids.map(validId));
  const selected = transforming ? [] : null;
  for (const id of targets) {
    const match = findEl(state, id);
    requireThat(match, `unknown id: ${id}`);
    locked(match.el, by, op.op, op.op === "set" ? op.set : null);
    if (selected) selected.push(match);
  }
  // Page coordinates only describe a common box when every target belongs to that page.
  if (selected) requireThat(selected.every(match => match.page === selected[0].page), "Choose elements on the same page.");
  const change = selected && transform(state, op, selected.map(match => match.el));
  if (op.op === "fx.add") op.fx.id = keyFor(op.fx, "fx", makeId);
  const pages = state.pages.map(page => {
    if (!page.els.some(el => targets.has(el.id))) return page;
    let els;
    if (op.op === "order") els = order(page.els, targets, op.to);
    else if (op.op === "remove") els = page.els.filter(el => !targets.has(el.id));
    else els = page.els.map(el => {
      if (!targets.has(el.id)) return el;
      const next = change ? setElement(state, el, copy(change(el)), makeId)
        : op.op === "set" ? setElement(state, el, op.set, makeId, by === "claude")
        : op.op === "text.mark" ? markText(el, op)
        : op.op.startsWith("fx.") ? changeEffect(state, el, op, makeId)
        : { ...el, group: ungroup ? null : op.group };
      return equal(el, next) ? el : next;
    });
    return equal(page.els, els) ? page : { ...page, els };
  });
  if (op.op === "set" && Object.hasOwn(op.set, "id")) unique(pages.flatMap(page => page.els));
  const id = op.op === "group" || ungroup ? op.group : op.op.startsWith("fx.") ? op.fx.id ?? op.fx : op.set?.id ?? ids[0];
  return [{ ...state, pages }, id, selected && [...targets]];
}

// Page, folder and comment operations share collection edits and validate their own records.
function changeCollection(state, op, by, type, action, makeId) {
  const key = { page: "pages", folder: "folders", comment: "comments" }[type];
  const list = state[key];
  const fields = { page: "name w h bg", folder: "name note", comment: "page el x y by at text done replies" }[type];
  const i = action === "add" ? -1 : indexOf(list, op.id);
  const old = list[i];
  let value = old;
  let next;
  if (action === "add") {
    const input = op[type];
    value = { ...input, id: keyFor(input, type, makeId) };
    if (type === "page") {
      value.els = (input.els ?? []).map(el => {
        if (el.lock && by === "claude") throw new Error("locked by the person");
        return element(state, el, true, makeId);
      });
      unique([...state.pages.flatMap(page => page.els), ...value.els]);
    }
    if (type === "folder") {
      value.items = (input.items ?? []).map(item => filed({ ...item, id: keyFor(item, "item", makeId) }));
      unique([...state.folders.flatMap(folder => folder.items), ...value.items]);
    }
    if (type === "comment") value = { done: false, replies: [], ...value };
    next = insert(list, value, op.at);
    unique(next);
  } else if (action === "remove") {
    if (type === "page") {
      old.els.forEach(el => locked(el, by, "remove"));
      requireThat(list.length > 1, "cannot remove the last page");
    }
    next = without(list, i);
  } else if (action === "order") {
    next = order(list, new Set([op.id]), op.to);
  } else {
    value = action === "reply" ? { ...old, replies: [...old.replies, op.reply] } : patch(old, op.set, fields);
    next = replace(list, i, equal(old, value) ? old : value);
  }
  if (type === "page" && (action === "add" || action === "set")) sized(value);
  if (type === "folder" && (action === "add" || action === "set")) noted(value);
  if (type === "comment" && (action === "add" || action === "set")) {
    if (value.page != null) indexOf(state.pages, value.page);
    if (value.el != null) {
      const match = findEl(state, validId(value.el));
      requireThat(match && (value.page == null || match.page.id === value.page), `unknown id: ${value.el}`);
    }
  }
  return [{ ...state, [key]: next }, value.id];
}

// Give a page another size and move its contents with it. One locked element stops an agent, because all of them move.
function fitPage(state, { id, w, h }, by) {
  const i = indexOf(state.pages, id), page = state.pages[i], size = sized({ w, h });
  if (by === "claude") page.els.forEach(el => locked(el, by, "set"));
  // An element from an older file can lack a control. Its size on the page is then the one its kind starts from.
  const full = el => ({ ...el, p: { ...starts(Object.hasOwn(state.kinds, el.kind) && state.kinds[el.kind]), ...el.p } });
  const changes = new Map(refit({ ...page, els: page.els.map(full) }, size.w, size.h).map(({ id, set }) => [id, set]));
  const els = page.els.map(el => {
    const next = { ...el, p: { ...el.p } };
    for (const [key, value] of Object.entries(changes.get(el.id) ?? {})) {
      if (key.startsWith("p.")) next.p[key.slice(2)] = value;
      else next[key] = value;
    }
    return equal(el, next) ? el : sized(next);
  });
  return [{ ...state, pages: replace(state.pages, i, { ...page, ...size, els }) }, id];
}

function noted(value) {
  requireThat(value.note === undefined || typeof value.note === "string", "invalid note");
  return value;
}

// A folder can hold anything. The types the editor knows get a picture and a use there; any other name is kept with its data,
// and so is an item that never had a type.
function filed(item) {
  requireThat(item.type === undefined || typeof item.type === "string" && item.type.trim(), "invalid item type");
  return noted(item);
}

function changeItem(state, op, makeId) {
  const folders = [...state.folders];
  const adding = op.op === "item.add";
  const source = adding ? -1 : folders.findIndex(folder => folder.items.some(item => item.id === validId(op.id)));
  requireThat(adding || source >= 0, `unknown id: ${op.id}`);
  const target = adding || op.op === "item.move" ? indexOf(folders, op.folder) : source;
  const i = adding ? -1 : indexOf(folders[source].items, op.id);
  const old = adding ? null : folders[source].items[i];
  // item.set replaces `data` whole, so a caller sends every field the item should keep.
  const item = adding ? filed({ ...op.item, id: keyFor(op.item, "item", makeId) })
    : op.op === "item.set" ? filed(patch(old, op.set, "type name data note")) : old;
  if (adding) unique([...folders.flatMap(folder => folder.items), item]);
  if (!adding) folders[source] = { ...folders[source], items: without(folders[source].items, i) };
  if (op.op !== "item.remove") {
    const at = op.op === "item.set" ? i : op.at;
    folders[target] = { ...folders[target], items: insert(folders[target].items, item, at) };
  }
  return [{ ...state, folders: folders.map((folder, j) => equal(folder, state.folders[j]) ? state.folders[j] : folder) }, item.id];
}

function changeKind(state, op) {
  const id = validId(op.op === "kind.set" ? op.kind.id : op.id);
  const kinds = { ...state.kinds };
  const used = state.pages.some(page => page.els.some(el => el.kind === id || el.fx.some(fx => fx.kind === id)));
  if (op.op === "kind.remove") {
    requireThat(Object.hasOwn(kinds, id), `unknown id: ${id}`);
    requireThat(!used, "kind is in use");
    delete kinds[id];
  } else {
    requireThat(["element", "effect"].includes(op.kind.type), "invalid kind type");
    requireThat(!used || op.kind.type === (kinds[id]?.type ?? "element"), "kind is in use");
    for (const param of op.kind.params ?? []) validId(param.id);
    kinds[id] = op.kind;
  }
  return [{ ...state, kinds }, id];
}

function operate(state, op, by, makeId, live) {
  const [type, action] = op.op.split(".");
  if (op.op === "add") {
    const i = indexOf(state.pages, op.page);
    const page = state.pages[i];
    if (by === "claude" && op.el.lock) throw new Error("locked by the person");
    const el = element(state, op.el, true, makeId);
    requireThat(!findEl(state, el.id), "duplicate id");
    return [{ ...state, pages: replace(state.pages, i, { ...page, els: insert(page.els, el, op.at) }) }, el.id];
  }
  if (transforms.has(op.op) || ["set", "remove", "order", "group", "ungroup", "text.mark", "fx.add", "fx.remove", "fx.order"].includes(op.op)) return changeElements(state, op, by, makeId);
  // Shared comments run beside history through talk commands. The artifact keeps its existing operations.
  if (live && type === "comment") throw new Error("use talk commands for comments");
  if (["page.add", "page.set", "page.remove", "page.order", "folder.add", "folder.set", "folder.remove", "folder.order",
    "comment.add", "comment.reply", "comment.set", "comment.remove"].includes(op.op)) return changeCollection(state, op, by, type, action, makeId);
  if (op.op === "page.fit") return fitPage(state, op, by);
  if (["item.add", "item.set", "item.remove", "item.move"].includes(op.op)) return changeItem(state, op, makeId);
  if (["kind.set", "kind.remove"].includes(op.op)) return changeKind(state, op);
  if (op.op === "design.set") {
    const next = patch(state, op.set, "name brand");
    // Older records have no brand field, which means the same as null.
    if (next.brand === null && !Object.hasOwn(state, "brand")) delete next.brand;
    if (next.brand != null) validId(next.brand);
    return [next, state.id];
  }
  throw new Error(`unknown op: ${op.op}`);
}

// Run the same operation list for an edit or to check a proposed log replacement.
function runOps(state, ops, by, id, live) {
  let serial = 0;
  const makeId = id === undefined ? uid : prefix => `${prefix}-${id}-${++serial}`;
  requireThat(Array.isArray(ops), "invalid operations");
  const results = [];
  const run = input => {
    try {
      if (pageLine(input)) {
        requireThat(state.pages.some(page => page.id === input.page), `unknown page: ${JSON.stringify(input.page)}`);
        return { ok: true, id: input.page };
      }
      requireThat(typeof input?.op === "string", "unknown op");
      // Validate arguments before the JSON copier turns a non-finite operand into a generic refusal.
      if (input.op === "scale") requireThat(amount(input.by), "Give scale by as a finite number greater than zero.");
      if (input.op === "turn") requireThat(Number.isFinite(input.by), "Give turn by as a finite number of degrees.");
      if (input.op === "move") requireThat(pair(input.by), "Give move by as two finite distances.");
      if (transforms.has(input.op)) requireThat(input.around === undefined || pair(input.around), "Give around as two finite page coordinates.");
      const [next, id, ids] = operate(state, copy(input), by, makeId, live);
      const note = by === "claude" ? operationNote(next, input, id) : "";
      if (!equal(state, next)) state = freeze(next);
      return { ok: true, id, ...(ids && { ids }), ...(note && { note }) };
    } catch (error) { return { ok: false, error: error.message }; }
  };
  // Person edits already carry their page and skip the agent's directive and schema work.
  for (const input of by === "claude" ? pageOps(ops, undefined, () => state.pages) : ops) results.push(run(input));
  return { state, results };
}

// Clone mutable records while keeping frozen snapshots shared and remapping the open segment.
function copyMark({ state, steps, cursor, batch, lastApply }) {
  const copied = steps.map(step => ({ ...step, info: { ...step.info } }));
  return { state, steps: copied, cursor, lastApply,
    batch: batch && { ...batch, segment: copied[steps.indexOf(batch.segment)] ?? null } };
}

export function createDoc(design, { live = false } = {}) {
  let state = freeze(copy(design));
  let steps = [];
  let cursor = 0;
  let batch = null;
  let lastApply = null;
  const listeners = new Set();
  // A step made by a named agent carries `agent`. Older steps, and everything a person does, have no such key.
  const emit = (prev, { by, label, agent }, cause) => {
    const event = { state, prev, by, label, cause, ...(agent && { agent }) };
    for (const fn of [...listeners]) fn(event);
  };

  // Store before and after snapshots with shared nodes. The cursor counts applied steps.
  return {
    get state() { return state; },
    get history() { return steps.map(({ info }) => ({ ...info })); },
    get cursor() { return cursor; },
    // The log reads one apply's outcome. Live undo reads one step to preserve its return value.
    get lastApply() { return lastApply; },
    get currentStep() { return cursor ? { ...steps[cursor - 1].info } : null; },
    // The host must qualify an add before checking whether its requested ID is free.
    pageOps(ops, page) { return pageOps(ops, page, () => state.pages); },
    mark() { return copyMark({ state, steps, cursor, batch, lastApply }); },
    restore(mark) { ({ state, steps, cursor, batch, lastApply } = copyMark(mark)); },
    matchesApply(before, { ops, by = "you", id }) {
      const trial = runOps(before, ops, by, id, live);
      return trial.results.every(result => result.ok) && !equal(before, trial.state) && equal(state, trial.state);
    },
    find: id => typeof id === "string" && !id.split(".").some(part => forbidden.has(part)) ? findEl(state, id) : null,
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    begin({ by = "you", label = "", agent } = {}) { batch = { by, label, agent, segment: null }; },
    end() { batch = null; },
    // `alone` keeps an edit out of the author's open batch: a brand colour that changes while a person drags is its own step.
    // `agent` names which agent this is when `by` is "claude". Two agents never share a step.
    apply(ops, { by = "you", label = "", agent, merge = null, id, at, alone = false } = {}) {
      const prev = state;
      lastApply = null;
      const { state: next, results } = runOps(state, ops, by, id, live);
      if (equal(next, prev)) return results;
      state = next;

      // An intervening author or a lone edit closes the current segment so snapshot undo follows edit order.
      steps.length = cursor;
      const previous = steps.at(-1);
      const grouped = !alone && batch?.by === by && batch.agent === agent;
      if (grouped) label = batch.label;
      const join = previous && (grouped ? batch.segment === previous
        : typeof merge === "string" && previous.merge === merge && previous.info.by === by && previous.info.agent === agent);
      if (join) {
        previous.after = state;
        previous.info.ops += results.length;
        if (equal(previous.before, state)) { steps.pop(); cursor--; }
      } else {
        // A person's drag still merges while the agent's turn is open around it.
        const step = { before: prev, after: state, merge: grouped ? null : merge, info: {
          id: id === undefined ? uid("step") : `step-${id}`, by, label, ...(agent && { agent }),
          at: id === undefined ? Date.now() : at, ops: results.length,
        } };
        steps.push(step);
        cursor++;
        if (batch) batch.segment = grouped ? step : null;
      }
      // Report the step the apply affected, including a joined step removed by a return to its start.
      const affected = join ? previous : steps.at(-1);
      lastApply = Object.freeze({ before: prev, joined: !!join, step: affected.info.id, kept: affected === steps.at(-1) });
      emit(prev, { by, label, agent }, "apply");
      return results;
    },
    undo() {
      if (!cursor) return null;
      batch = null;
      const prev = state;
      const { info, before } = steps[--cursor];
      state = before;
      emit(prev, info, "undo");
      return { ...info };
    },
    redo() {
      if (cursor === steps.length) return null;
      batch = null;
      const prev = state;
      const { info, after } = steps[cursor++];
      state = after;
      emit(prev, info, "redo");
      return { ...info };
    },
    goto(index) {
      requireThat(Number.isInteger(index) && index >= 0 && index <= steps.length, "invalid history index");
      if (index === cursor) return;
      batch = null;
      const prev = state;
      cursor = index;
      state = index ? steps[index - 1].after : steps[0].before;
      const info = steps[Math.max(0, index - 1)].info;
      emit(prev, info, "goto");
    },
    load(value) {
      const prev = state;
      state = freeze(copy(value));
      steps = [];
      cursor = 0;
      batch = null;
      lastApply = null;
      emit(prev, { by: "you", label: "" }, "load");
    },
  };
}

// Element ids are unique across a design, but an answer names its elements with one page in mind, so "title" is often taken
// on another page. A new element whose id is taken elsewhere gets a free one, and later operations in the same answer that
// use the old id follow it. A clash on the same page is still refused: that is usually a repeated line.
// Called by host.js for every operation an agent sends, and by editor.js for each batch from the inbox.
export function freeIds(doc) {
  const renamed = new Map(), swap = id => renamed.get(id) ?? id;
  return op => {
    if (op.op !== "add" || !op.el?.id) {
      const next = { ...op };
      // page.set, kind.remove and the like use "id" for something other than an element.
      if (typeof op.id === "string" && (!op.op.includes(".") || /^(fx|text)\./.test(op.op))) next.id = swap(op.id);
      if (Array.isArray(op.ids)) next.ids = op.ids.map(swap);
      return next;
    }
    const { id } = op.el, pages = doc.state.pages;
    const taken = name => pages.find(page => page.els.some(el => el.id === name));
    const home = taken(id), target = op.page ?? pages[0].id;
    if (!home || home.id === target) return op;
    let n = 2;
    while (taken(`${id}-${n}`)) n++;
    renamed.set(id, `${id}-${n}`);
    return { ...op, el: { ...op.el, id: `${id}-${n}` } };
  };
}
