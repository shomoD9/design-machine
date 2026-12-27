/* Copies how one element looks onto another: Canva's "Copy style". Pure functions. The editor's interface calls styleOf when a
   person copies a style and wearStyle when they click the element that should get it. The answer goes into a `set` operation,
   which takes the whole list of effects as `fx`. test/wear.test.js tests them. */
import { parseColor } from "./colour.js";
import { equal } from "./doc.js";
import { strip } from "./words.js";

// What an element says or shows. These stay with the element, and so do its words and pictures, whatever a kind calls them.
// Marks belong to the words they are on.
const CONTENT = new Set(["text", "marks", "src", "px", "py", "zoom", "d", "vw", "vh", "shape", "seed"]);
const controls = (kinds, id) => (Object.hasOwn(kinds, id) && kinds[id].params) || [];

export function styleOf(e, kinds) {
  const params = controls(kinds, e.kind);
  const content = id => CONTENT.has(id) || params.some(param => param.id === id && ["image", "text"].includes(param.type));
  // A control the element never set shows its starting value, and that is part of the look too.
  const p = { ...Object.fromEntries(params.map(param => [param.id, param.value])), ...e.p };
  return {
    kind: e.kind,
    p: Object.fromEntries(Object.entries(p).filter(([id, value]) => value !== undefined && !content(id))),
    // Which way round an element faces is its own business, so Flip is not copied.
    fx: (e.fx ?? []).filter(fx => fx.kind !== "flip").map(({ id, ...fx }) => ({ ...fx, p: { ...fx.p } })),
    o: e.o ?? 1, blend: e.blend ?? "normal",
  };
}

// "none" and a fully clear colour paint nothing, so they are not the colour of an element.
const paints = value => typeof value === "string" && value !== "none" && parseColor(value)?.[3] !== 0;

// `makeId` gives each copied effect an id, called as makeId("fx").
export function wearStyle(style, e, kinds, makeId) {
  const set = {};
  if (style.kind === e.kind) for (const [id, value] of Object.entries(style.p)) set[`p.${id}`] = value;
  else {
    // Two kinds have different controls, so only the first colour that shows and the font carry over.
    const from = controls(kinds, style.kind), to = controls(kinds, e.kind);
    const colour = from.find(param => param.type === "color" && paints(style.p[param.id]));
    const font = from.find(param => param.type === "font" && style.p[param.id]);
    for (const source of [colour, font]) {
      const target = source && to.find(param => param.type === source.type);
      if (target) set[`p.${target.id}`] = style.p[source.id];
    }
  }
  // The new look reaches every word, so a word styled by itself keeps only what the look does not say.
  if (e.kind === "text" && e.p?.marks?.length) {
    const marks = strip(e.p.marks, Object.keys(set).map(key => key.slice(2)));
    if (!equal(marks, e.p.marks)) set["p.marks"] = marks;
  }
  // The element keeps its own Flip under the new effects, so a copied shadow still falls the way it did. A design refuses an
  // effect it does not have, which can happen when a style comes from another design, so such an effect is left out.
  const own = (e.fx ?? []).filter(fx => fx.kind === "flip");
  const copied = style.fx.filter(fx => Object.hasOwn(kinds, fx.kind)).map(fx => ({ ...fx, id: makeId("fx"), p: { ...fx.p } }));
  return { ...set, o: style.o, blend: style.blend, fx: [...own, ...copied] };
}
