// The app's look: dark unless light was chosen. style.css holds the colours of both. home.js, panels.js and brandpage.js place
// `lookButton` or call `turn`, and home.js redraws its picture through `onLook`. Each page's head reads the same stored choice
// before the first paint, and app/host.m gives the Mac window the same look.
import { h, icon } from "./ui.js";
import { tell } from "./shell.js";

// Dark or light. The choice is kept in this browser or app, and every open window follows it.
const root = document.documentElement, names = () => (isLight() ? "light" : "dark");
export const isLight = () => root.dataset.theme === "light";
const wear = (look) => { if (look === "light") root.dataset.theme = "light"; else delete root.dataset.theme; };
export function turn() { wear(isLight() ? "dark" : "light"); try { localStorage.setItem("look", names()); } catch { /* the choice then lasts as long as the page */ } }
addEventListener("storage", (e) => e.key === "look" && wear(e.newValue));
const watching = [() => tell({ type: "look", look: names() })];
export const onLook = (f) => watching.push(f);
new MutationObserver(() => { for (const f of watching) f(); }).observe(root, { attributeFilter: ["data-theme"] });
tell({ type: "look", look: names() });
// The button says what a click changes to. It stands at the foot of the editor's rail.
export const other = () => (isLight() ? ["Dark", "moon"] : ["Light", "sun"]);
export function lookButton() {
  const b = h("button", { type: "button", class: "look2", onclick: turn }), draw = () => { const [name, sign] = other(); b.replaceChildren(h("span", {}, icon(sign)), name); b.title = `Change to the ${name.toLowerCase()} look`; };
  new MutationObserver(draw).observe(root, { attributeFilter: ["data-theme"] }); draw(); return b;
}
