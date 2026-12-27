/* What a template holds and how a design takes one. A template is a design document with one page, kept by the server under an
   ID that starts with "template--". Pure functions without a DOM: host.js calls them in the server for the template routes and
   the desma command, and the editor can call takeTemplate for the same result as one undoable step of a person's. */
import { bring, ownKinds } from "./brand.js";

// brand.js takes library items, and a page in a library has this shape.
const asItem = page => ({ type: "page", data: { page } });

// The document that is stored. Definitions nothing on the page draws with are left out, and so are the editor's own kinds,
// which it supplies wherever the page goes. A definition takes the ID it is filed under.
export function keepTemplate(name, page, kinds) {
  if (typeof page?.id !== "string" || !Array.isArray(page.els) || page.els.some(el => typeof el?.kind !== "string")) {
    throw new Error("invalid design record");
  }
  const filed = Object.fromEntries(Object.entries(kinds ?? {}).filter(([, kind]) => kind && typeof kind === "object")
    .map(([id, kind]) => [id, { ...kind, id }]));
  const needed = ownKinds(asItem(page), { kinds: filed });
  return { v: 1, name, kinds: Object.fromEntries(needed.map(kind => [kind.id, kind])), folders: [], pages: [page] };
}

// One line of the template list, and what every other use of a template starts from. Someone may have given a template more
// pages, or left a definition behind that its page no longer needs.
export function templateOf({ name, at, design }) {
  const { kinds, pages: [page] } = keepTemplate(name, design.pages[0], design.kinds);
  return { name, page, kinds, at };
}

// The operations that add a template to a design as its last page, the ID that page gets, and the kinds that no longer exist
// anywhere. What draws with one of those shows nothing in the template either, so it stays behind.
export function takeTemplate({ name, page, kinds }, design) {
  const missing = new Set(), known = ({ kind }) => {
    const found = Object.hasOwn(kinds, kind) || Object.hasOwn(design.kinds, kind);
    if (!found) missing.add(kind);
    return found;
  };
  const drawn = page.els.filter(known).map(el => ({ ...el, fx: (el.fx ?? []).filter(known) }));
  const { ops, item } = bring(asItem({ ...page, els: drawn }), { kinds }, design);

  // A name that is taken gets a number, which stays clear of the design's names and the template's own.
  const renamer = (used, own) => {
    const taken = new Set([...used, ...own]), given = new Map();
    return id => {
      if (!used.has(id)) return id;
      if (!given.has(id)) {
        let n = 2;
        while (taken.has(`${id}-${n}`)) n++;
        taken.add(`${id}-${n}`);
        given.set(id, `${id}-${n}`);
      }
      return given.get(id);
    };
  };
  const there = design.pages.flatMap(one => one.els), els = item.data.page.els;
  const freeId = renamer(new Set(there.map(el => el.id)), els.map(el => el.id));
  const freeGroup = renamer(new Set(there.map(el => el.group)), els.map(el => el.group));
  const id = renamer(new Set(design.pages.map(one => one.id)), [page.id])(page.id);

  // The page is called after the template, because nearly every page is called "Page 1". Its elements arrive unlocked, as
  // they do when a page comes from a library: an agent is not allowed to add a locked one.
  const placed = els.map(el => ({ ...el, id: freeId(el.id), group: el.group == null ? null : freeGroup(el.group), lock: false }));
  return { ops: [...ops, { op: "page.add", page: { ...page, id, name, els: placed } }], id, missing: [...missing] };
}
