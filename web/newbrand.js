// The sheet that starts a brand: one field that takes a sentence or the address of a website. home.js opens it.
// The app reads a website by itself. A sentence is filed in the brand, and the brand's page offers it to the person's agent.
import { h, icon, iconBtn, toast } from "./ui.js";

// "tandem.example", "www.tandem.example/about" and a full address are websites. Anything with a space in it is a sentence.
export const address = (text) => { const t = text.trim(), m = /^(https?:\/\/)?([\p{L}\d-]+\.)+[\p{L}]{2,}(:\d+)?([/?#]\S*)?$/iu.exec(t); return m ? (m[1] ? t : `https://${t}`) : null; };

// What somebody wrote waits here until the brand's page has opened and can file it. It stays in this window.
const key = (id) => `brand:${id}`;
export const brief = (id) => { const t = sessionStorage.getItem(key(id)); sessionStorage.removeItem(key(id)); return t; };

export function newBrand({ api, go, starters = [] }) {
  let busy = false;
  const words = h("textarea", { class: "field big", rows: 3, placeholder: "Say what it is in a sentence, or paste a website", "aria-label": "What the brand is, or its website", oninput: () => sync(), onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); make(); } } });
  const name = h("input", { class: "field", placeholder: "Name, if it has one", "aria-label": "Name", onkeydown: (e) => { if (e.key === "Enter") make(); } }), main = h("button", { class: "btn main", type: "button", onclick: () => make() }), note = h("p", { class: "says grow" });
  const sync = () => {
    const site = address(words.value); main.disabled = busy; main.textContent = busy ? (site ? "Reading" : "Making") : site ? "Read the website" : words.value.trim() ? "Make the brand" : "Start empty";
    note.textContent = busy && site ? `Looking at ${new URL(site).host}` : site ? "Takes its logo, colours, type, words and pictures." : words.value.trim() ? "Your agent can fill it in from there." : "";
  };
  async function make(from) {
    if (busy) return; const site = !from && address(words.value), text = words.value.trim(); busy = true; sync();
    try {
      const { id } = await api("brands", "POST", from ? { from } : site ? { address: site, name: name.value.trim() || undefined } : { name: name.value.trim() || "Untitled brand" });
      if (text && !site && !from) sessionStorage.setItem(key(id), text); go(`/brand?id=${id}`);
    } catch (e) { toast(e.message); busy = false; sync(); }
  }
  const close = () => veil.remove(), row = starters.length > 0 && [h("h3", {}, "Or start from one of these"), h("div", { class: "ready" }, starters.map((s) => h("button", { type: "button", "aria-label": s.name, onclick: () => make(s.id) }, h("img", { src: s.picture, alt: "", loading: "lazy" }), h("span", { class: "cut" }, s.name))))];
  const veil = h("div", { class: "veil", onpointerdown: (e) => e.target === veil && close(), onkeydown: (e) => { e.stopPropagation(); if (e.key === "Escape") close(); } }, h("div", { class: "sheetbox wide", role: "dialog", "aria-label": "New brand", tabindex: -1 }, h("header", {}, h("b", { class: "grow" }, "New brand"), iconBtn("close", "Close", close)), h("div", { class: "scroll begin" }, words, name, h("div", { class: "row" }, note, main), row)));
  sync(); document.body.append(veil); words.focus();
}
