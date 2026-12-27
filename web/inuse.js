// The brand at work, on its own page: nine drawn pages that wear the brand, a switch between its light and its dark colours,
// and the contrast of the pairs it uses. brandpage.js loads this after the page is shown, because roles.js and dress.js are
// needed for nothing else there. uses.js holds the nine pages.
import { h, segmented } from "./ui.js";
import { picture } from "./things.js";
import { KINDS } from "./kinds.js";
import { USES } from "./uses.js";
import { dress } from "./dress.js";
import { darkFor, pairs, rolesOf } from "./roles.js";

/* `start` opens a dressed page as a design and `fill` writes colour values into the brand. The answer has two nodes that stay
   the same while their contents change, so that brandpage.js can put them back after it draws itself anew. */
export function createInUse({ engine, start, fill }) {
  const row = h("div", { class: "uses" }), tiles = h("div", { class: "pairs" }), ask = h("p", { class: "row" }), bar = h("div", { class: "row" });
  const use = h("section", { class: "part", id: "in-use" }, bar, row), contrast = h("section", { class: "part", id: "contrast" }, h("header", {}, h("h2", { class: "grow" }, "Contrast")), tiles, ask);
  let brand = null, mode = "", key = "";

  // One page in use. A click opens it as a design of its own, with the brand on it.
  function tile(one) {
    const { page, kinds } = dress(one.page, brand, { mode }), all = { ...KINDS, ...brand.kinds, ...kinds };
    const art = picture({ id: `${one.id}-${mode}`, type: "page", data: { page } }, { engine, kinds: all, size: 720 });
    return h("button", { type: "button", class: "use", title: "Open as a design", onclick: () => start(`${brand.name} ${one.name.toLowerCase()}`, page.w, page.h, page) },
      h("span", { class: "art", style: { "aspect-ratio": `${page.w} / ${page.h}` } }, art), h("span", { class: "muted" }, one.name));
  }
  // The number is the measured ratio, and the word beside it is the size of text it is enough for under WCAG 2.
  const pair = (p) => h("div", { class: "pair", style: { background: p.back, color: p.fore } }, h("b", {}, "Aa"), h("span", {}, p.name.replace("On-primary", "Words")), h("span", { class: "mono" }, `${p.ratio.toFixed(1)}  ${p.level}`));

  function draw() {
    const roles = rolesOf(brand), other = roles.native === "light" ? "dark" : "light", open = darkFor(brand);
    mode ||= roles.native;
    const turn = segmented(["Light", "Dark"], mode === "dark" ? "Dark" : "Light", (v) => { mode = v.toLowerCase(); draw(); });
    bar.replaceChildren(h("h2", { class: "grow" }, "In use"), turn);
    row.replaceChildren(...USES.map(tile));
    tiles.replaceChildren(...pairs(brand, roles).filter((p) => p.mode === mode).map(pair));
    // Until the brand states its other colours, they are worked out. The person can keep them as they are and change them after.
    ask.replaceChildren(...(open.length ? [h("span", { class: "grow muted" }, `The ${other} colours are worked out from yours.`), h("button", { class: "btn line", type: "button", onclick: () => fill(open, other) }, `Keep the ${other} colours`)] : []));
  }
  // Only what the pictures are made of counts, so writing a guideline draws nothing.
  function update(next) {
    const now = JSON.stringify([next.name, next.kinds, next.folders.map((f) => f.items.filter((i) => ["color", "style", "font", "image", "kind", "group"].includes(i.type) || f.id === "voice"))]);
    brand = next; if (now !== key) { key = now; draw(); }
  }
  return { use, contrast, update };
}
