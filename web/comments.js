// The Comments panel, and the bar over the page that sends comments to an agent. A comment is a thread with a place on the
// page. It stays with the person until it is sent; then it waits for an agent, whose answer goes under it. panels.js calls
// createComments(app) once. app.comment and app.send in editor.js do the work, and canvas.js draws the pins.
import { h, icon, iconBtn } from "./ui.js";
import { whose } from "./connect.js";

export function createComments(app) {
  // One reply box, moved into the thread that is open, so that a redraw never loses what is half written.
  const reply = h("textarea", { class: "field", rows: 1, placeholder: "Reply", "aria-label": "Reply", onkeydown: (e) => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); const text = reply.value.trim(); if (!text) return; reply.value = ""; app.comment({ text, thread: app.thread, now: e.metaKey || e.ctrlKey }); } if (e.key === "Escape") reply.blur(); } });
  const said = (m) => h("p", { class: `msg ${m.by}` }, m.by !== "you" && h("b", {}, whose(m)), m.text, m.step && app.stepIndex(m.step) >= 0 && h("span", { class: "row", style: { "margin-top": "8px" } }, h("button", { class: "btn line small", type: "button", onclick: () => app.before(m.step) }, icon("undo"), "Go back to before this")));
  const card = ({ c, i }) => h("article", { class: `thread${app.thread === c.id ? " on" : ""}${c.done ? " done" : ""}`, onclick: (e) => !e.target.closest("button, textarea") && app.openThread(c.id) },
    h("div", { class: "row" }, h("span", { class: "where grow cut" }, `${i + 1}  ${c.on || ""}`), iconBtn("check", c.done ? "Open again" : "Done", () => app.closeThread(c.id), { "aria-pressed": !!c.done }), iconBtn("trash", "Delete", () => app.dropThread(c.id))),
    [c, ...c.replies].map(said), c.waiting && !c.done && h("div", { class: "note2" }, h("i", { class: `dot${app.link?.busy ? " busy" : ""}` }), `Waiting for ${app.link?.name || "your agent"}`), app.thread === c.id && !c.done && reply);
  // Open threads first, the newest on top, then the ones that are done.
  function list() {
    const all = app.talk.map((c, i) => ({ c, i })).reverse(), open = all.filter(({ c }) => !c.done), done = all.filter(({ c }) => c.done);
    return all.length ? [...open.map(card), ...done.map(card)] : [h("p", { class: "empty" }, "Press C, click the page and say what should change. Your agent gets it with its place.")];
  }
  // The bar shows as long as something is not sent.
  const words = h("span"), send = h("button", { class: "btn main small", type: "button", title: "Send (⌘↩)", onclick: () => app.send() }, "Send to your agent"), bar = h("div", { id: "send", hidden: true }, words, send);
  function sync() { const n = app.link ? app.unsent().length : 0; bar.hidden = !n; if (n) { words.textContent = `${n} comment${n === 1 ? "" : "s"}`; send.textContent = `Send to ${app.link.name}`; } }
  const held = () => document.activeElement === reply, keep = () => reply.focus({ preventScroll: true });
  return { list, bar, sync, held, keep };
}
