/* Hosts ordered design replicas for the Blood server's JavaScriptCore bridge, and answers its questions about brands and
   templates. scripts/host-js.mjs bundles it, and server/designs.blood, brands.blood and routes.blood call its methods.
   What a brand needs only now and then, its kit of files and the checks, is in kithost.js. */
import { createDoc, freeIds } from "./doc.js";
import { AGENT_NAME, createLog, isAgentName } from "./replica.js";
import { KINDS } from "./kinds.js";
import { guide } from "./prompt.js";
import { blankBrand, bring, brandOf, colourUses, fonts, recolour } from "./brand.js";
import { keepTemplate, takeTemplate, templateOf } from "./template.js";
import { parseColor } from "./colour.js";

const designs = new Map();
let serial = 0;
const command = (action, fields) => ({ ...fields, do: action, id: `host-${Date.now().toString(36)}-${++serial}`, at: Date.now() });
const stored = design => ({ ...design, kinds: Object.fromEntries(
  Object.entries(design.kinds).filter(([, kind]) => kind.by !== "machine")) });

function opened(id) {
  const entry = designs.get(id);
  if (!entry) throw new Error("design is closed");
  return entry;
}

// Validate a persisted record's shape. Opening, listing and searching all refuse the same files.
function parsed(raw) {
  const record = JSON.parse(raw), { v, design, comments = [], rev = 0 } = record;
  if (v !== 1 || !Array.isArray(design?.pages) || !design.pages.length
    || !Array.isArray(comments) || !Number.isSafeInteger(rev) || rev < 0
    || design.pages.some(page => typeof page?.id !== "string" || !Array.isArray(page.els))) {
    throw new Error("invalid design record");
  }
  return record;
}

const whole = design => ({ ...design, kinds: { ...design.kinds, ...KINDS } });

// A design that is open answers from its replica. Any other is read from the record the server passes in.
const current = (id, raw) => designs.has(id) ? opened(id).log.replica.doc.state : whole(parsed(raw).design);

// The same for a line of a list, which also shows the name and the time of the last change.
function listed(id, raw) {
  const entry = designs.get(id), replica = entry?.log.replica;
  const record = entry ? { name: replica.doc.state.name, at: entry.at, design: replica.doc.state, comments: replica.comments } : parsed(raw);
  if (typeof record.name !== "string") throw new Error("invalid design record");
  return { ...record, at: Number.isSafeInteger(record.at) && record.at >= 0 ? record.at : 0 };
}

function solid(value) {
  if (typeof value !== "string" || !/^#/.test(value) || !parseColor(value)) throw new Error("Send colours as hex, such as #1B1A17.");
  return value;
}

// Keep every accepted ID and result even when the replay log compacts adjacent setters.
function run(entry, client, incoming) {
  const commands = [], results = [];
  if (!Array.isArray(incoming) || incoming.some(item => typeof item?.id !== "string"
    || !item.id || !Number.isFinite(item.at))) throw new Error("invalid commands");
  for (const item of incoming) {
    let prior = entry.seen.get(item.id);
    if (!prior) {
      const result = entry.log.run(item);
      prior = { client, result };
      entry.seen.set(item.id, prior);
      commands.push(item);
      if (result === null) {
        if (item.do === "begin") entry.owner = client;
        if (item.do === "end") entry.owner = null;
      }
    }
    results.push(prior.result);
  }
  if (commands.length) {
    entry.rev++;
    entry.at = Date.now();
  }
  return { rev: entry.rev, results, commands };
}

const encode = JSON.stringify;

/* ---- The kinds of a design's brand ---- */

// The elements and effects an operation adds, as lists that can be read and written back. A set can replace all the effects.
const added = op => ({ add: [op.el], "page.add": op.page?.els, "fx.add": [{ fx: [op.fx] }], set: [{ fx: op.set?.fx }] }[op.op] ?? []);
const kindsIn = op => (Array.isArray(added(op)) ? added(op) : []).filter(el => el && typeof el === "object")
  .flatMap(el => [el.kind, ...(Array.isArray(el.fx) ? el.fx : []).map(fx => fx?.kind)]).filter(kind => typeof kind === "string");

// The operations that add the kinds an operation needs and only the brand has. The design has nothing under those names, so
// they keep them, and a kind of its own is never exchanged for the brand's of the same name.
function borrowed(op, brand, design) {
  const lacks = [...new Set(kindsIn(op))].filter(kind => !Object.hasOwn(design.kinds, kind));
  return lacks.flatMap(kind => bring({ type: "kind", data: { kind } }, brand, design).ops);
}
// The name beside a step, as the editor's history shows it. Any agent can leave its name out.
const whose = step => step.by === "you" ? "the person" : step.agent || "an agent";
globalThis.host = {
  // Attach the built-in registry and take the base that every window replays from.
  open(id, raw) {
    const { name, design, comments = [], rev = 0, at = 0 } = parsed(raw);
    const base = { design: { ...whole(design), name: name ?? design.name }, comments };
    delete base.design.comments;
    const log = createLog(base);
    designs.set(id, { base, log, at, rev, seen: new Map(), owner: null });
    return "null";
  },
  run(id, client, commands) {
    return encode(run(opened(id), client, JSON.parse(commands)));
  },
  /* Run the agent's edits individually so freeIds can see the result of the previous add. `agent` names it when it gave a name.
     A kind that only the design's brand has comes along in the same step. The server reads the brand then: the first call
     answers `need` with its ID and changes nothing, and the second one has its record, or no text when the brand is open. */
  agent(id, request, raw) {
    const { ops, page, label = "", agent } = JSON.parse(request), entry = opened(id);
    if (!Array.isArray(ops) || typeof label !== "string") throw new Error("send an operation array and a text label");
    if (agent !== undefined && !isAgentName(agent)) throw new Error(AGENT_NAME);
    const { brand } = entry.log.replica.doc.state;
    if (raw === undefined && typeof brand === "string" && brand !== id
      && ops.some(op => op && typeof op === "object" && kindsIn(op).some(kind => !Object.hasOwn(entry.log.replica.doc.state.kinds, kind)))) return encode({ need: brand });
    let lender = null;
    // A brand that is gone or broken has nothing to lend, and the kind is refused as an unknown one.
    try { lender = raw === undefined ? null : current(brand, raw); } catch { /* No brand. */ }
    const by = "claude", client = "@agent", meta = agent === undefined ? { by, label } : { by, label, agent };
    const free = freeIds(entry.log.replica.doc), commands = [], results = [];
    const priorRev = entry.rev;
    const append = item => {
      const ran = run(entry, client, [item]);
      commands.push(...ran.commands);
      return ran.results[0];
    };
    append(command("begin", meta));
    for (const op of entry.log.replica.doc.pageOps(ops, page)) {
      let next = op;
      // A malformed operation still goes through doc.apply so it gets a regular refusal.
      if (typeof op?.op === "string") next = free(op.op === "add" && !op.page
        ? { ...op, page: page ?? entry.log.replica.doc.state.pages[0].id } : op);
      // The kinds are operations of their own in the step, and the answer still has one result for each that was sent.
      const loan = lender && next && typeof next === "object" ? borrowed(next, lender, entry.log.replica.doc.state) : [];
      if (loan.length) append(command("apply", { ...meta, ops: loan }));
      results.push(...append(command("apply", { ...meta, ops: [next] })));
    }
    append(command("end"));
    entry.rev = priorRev + 1;
    return encode({ rev: entry.rev, results, commands });
  },
  // The disk and external CLI see the portable design. A live window replays with built-in kinds.
  state(id) {
    const { log: { replica }, rev } = opened(id);
    return encode({ rev, design: stored(replica.doc.state), comments: replica.comments });
  },
  // A new person reply makes the thread new to each waiter. Agent replies leave its delivery version alone.
  waiting(id) {
    return encode(opened(id).log.replica.comments.filter(comment => comment.waiting && !comment.done).map(comment => ({
      version: [comment.id, comment.at, (comment.replies ?? []).filter(reply => reply.by === "you")], comment,
    })));
  },
  joined(id, client) {
    const { base, log, rev, seen } = opened(id);
    const yours = [...seen].filter(([, item]) => item.client === client).map(([key]) => key);
    return encode({ rev, base, commands: log.commands, yours });
  },
  record(id) {
    const { at } = opened(id), state = JSON.parse(globalThis.host.state(id));
    return encode({ v: 1, id, name: state.design.name, at, ...state });
  },
  // The last twenty steps, newest first. A step that was taken back is still there until someone makes another change.
  history(id) {
    const { doc } = opened(id).log.replica, at = doc.cursor;
    return encode(doc.history.map((step, i) => ({ n: i + 1, who: whose(step), label: step.label, at: step.at, undone: i >= at })).reverse().slice(0, 20));
  },
  // Take back the last step, or bring back the next one. Without `any`, a step of someone else stays and `refused` names them.
  step(id, request) {
    const { back, any = false, agent } = JSON.parse(request), entry = opened(id), { doc } = entry.log.replica, at = doc.cursor;
    const step = back ? doc.currentStep : doc.history[at];
    if (!step) return encode({ refused: back ? "There is nothing to undo. Steps are kept while a design is open and for 15 minutes after its last use." : "There is nothing to redo." });
    if (back && !any && (step.by === "you" || whose(step) !== whose({ by: "claude", agent }))) {
      return encode({ refused: `The last step, "${step.label}", is by ${whose(step)}. Nothing was changed. Undo it with any to take it back all the same.` });
    }
    const ran = run(entry, "@agent", [command(back ? "undo" : "redo")]);
    return encode({ ...ran, step: { n: back ? at : at + 1, who: whose(step), label: step.label } });
  },
  left(id, client) {
    const entry = opened(id);
    return encode(run(entry, client, entry.owner === client ? [command("end")] : []));
  },
  close(id) { designs.delete(id); return "null"; },

  // What follows is for brands. A brand opens, runs and saves through the methods above like any design.
  blank(name) { return encode(blankBrand(name)); },
  // Refuses anything but a hex colour, so that a wrong one is refused even when no design would have used it.
  colour(value) { return encode(solid(value)); },
  // One line of the brand list, from an open replica or from the file.
  brand(id, raw) {
    const record = listed(id, raw);
    const waiting = (record.comments ?? []).filter(comment => comment?.waiting && !comment.done).length;
    return encode({ name: record.name, at: record.at, waiting, ...brandOf(record) });
  },
  // The typefaces a brand keeps as files, for the process that draws (server/renderer.blood).
  fonts(id, raw) { return encode(fonts(current(id, raw)).filter(font => font.files.length)); },
  uses(id, raw, colour) {
    return encode(colourUses(current(id, raw), solid(colour)).length);
  },
  // Change one colour across an open design as a single step of its own. It counts places, which are an element's or an
  // effect's colour controls, the styled words of a text and the page backgrounds.
  recolour(id, request) {
    const { from, to } = JSON.parse(request), entry = opened(id), design = entry.log.replica.doc.state;
    const locked = colourUses(design, solid(from)).filter(use => use.locked).length;
    const ops = recolour(design, from, solid(to)).flatMap(page => page.ops);
    // The marks of a text travel in one setter, so count the ones whose colour is another afterwards.
    const places = op => Object.entries(op.set).reduce((sum, [key, value]) => {
      const was = key === "p.marks" && entry.log.replica.doc.find(op.id).el.p.marks;
      return sum + (was ? value.filter((mark, i) => mark.color !== was[i].color).length : 1);
    }, 0), counts = ops.map(places);
    const change = command("apply", { by: "you", label: "Brand colour changed", alone: true, ops });
    const ran = run(entry, "@server", ops.length ? [change] : []);
    const count = counts.reduce((sum, n, i) => sum + (ran.results[0][i].ok ? n : 0), 0);
    return encode({ ...ran, count, skipped: locked });
  },

  // What follows is for templates, which also open, run and save like any design.
  // The document to store for a page. The kinds come as the whole registry of the design the page is from.
  keep(name, page, kinds) { return encode(keepTemplate(name, JSON.parse(page), JSON.parse(kinds))); },
  // One line of the template list, whole page included, from an open replica or from the file.
  template(id, raw) { return encode({ id, ...templateOf(listed(id, raw)) }); },
  // Add a template to an open design as its last page, in a step of its own. `line` is what template() answers.
  use(id, line, request) {
    const { agent } = JSON.parse(request), template = JSON.parse(line), entry = opened(id), { state } = entry.log.replica.doc;
    if (agent !== undefined && !isAgentName(agent)) throw new Error(AGENT_NAME);
    const { ops, id: page, missing } = takeTemplate(template, state);
    // Rehearse on a copy, so that a template someone broke by hand leaves nothing half done in the design.
    const refused = createDoc(state).apply(ops, { by: "claude" }).find(result => !result.ok);
    if (refused) throw new Error(`The template could not be added: ${refused.error}`);
    const ran = run(entry, "@agent", [command("apply", { by: "claude", label: `Add ${template.name}`, alone: true, ops, ...(agent && { agent }) })]);
    return encode({ ...ran, id: page, missing });
  },
  guide() { return guide(KINDS); },
};
