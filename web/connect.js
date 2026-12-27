// The way between a design and the chat that works on it. "Copy for agent" puts a reference on the clipboard, a link shows
// here as soon as an agent uses that reference, and comments go to the agent from here. editor.js, home.js, brandpage.js and
// comments.js use it. The server makes the links (live.js brings them); nothing here talks to an agent itself.
import { h, icon, iconBtn, pop, closePops, toast } from "./ui.js";
import { title, openers } from "./agents.js";
import { travel } from "./shell.js";

// The name on a reply, a step or a mark on the page. Records from before agents had names say only that it was an agent.
export const whose = (x) => (x.by === "you" ? "You" : title(x.agent || "Agent"));

// Some windows refuse the clipboard. The older way, copying out of a field, often still works there. With `said` null the
// caller tells the person itself, also when nothing was copied.
export async function copy(text, said = "Copied") {
  let done = false;
  try { await navigator.clipboard.writeText(text); done = true; } catch {
    const back = document.activeElement, t = h("textarea", { style: { position: "fixed", opacity: 0 } }); t.value = text; document.body.append(t); t.select();
    try { done = document.execCommand("copy"); } catch { /* the caller is told below */ } t.remove(); back?.focus?.({ preventScroll: true });
  }
  if (said) toast(done ? said : "Copying was not allowed here"); return done;
}
// A line of text to take to a terminal or to another app.
const taken = (text, label) => h("div", { class: "take" }, h("code", {}, text), iconBtn("copy", label, () => copy(text)));

// What is copied: which design, which part of it, and how to reach it. The person writes what they want after it. The address
// is the app's own: given one for a browser, an agent without the tools tried to open the page there. An agent like that is
// told what to say instead.
const SCHEME = "desma://", TOOLS = `Work on it with the Desma tools, or with the \`desma\` command in a terminal on this Mac. They take the address above. It does not open in a browser.
If you have neither, stop and tell me: "Desma is not connected here. Press Agents or Connect an agent at the top of its home screen, then paste the design into a new chat."`;
export function reference({ id, name, brand, page, pages = 1, els = [] }) {
  const about = [pages > 1 && page && `Page: "${page.name}" (id ${page.id})`, els.length && `Selected: ${els.slice(0, 12).map((e) => `"${e.name}" (id ${e.id})`).join(", ")}${els.length > 12 ? ` and ${els.length - 12} more` : ""}`].filter(Boolean).map((l) => `${l}\n`).join("");
  return `${brand ? "Brand" : "Design"} in Desma: "${name}"\n${SCHEME}${brand ? "brand?id=" : "edit?design="}${id}\n${about}${TOOLS}\n\n`;
}
// A link goes to the app by itself. Any other app is opened by the server, which looks up its place in its own record.
async function openAgent({ id, link }) {
  if (link) { travel(link); return; }
  const r = await fetch("/api/connection/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client: id }) }).catch(() => null);
  if (!r?.ok) toast((await r?.json().catch(() => null))?.error || "The app could not be opened");
}

// Which programs have used Desma from this Mac, and what it takes to connect one.
export const connection = () => fetch("/api/connection").then((r) => (r.ok ? r.json() : null)).catch(() => null);
// The sheet that connects an agent. The app never changes another program's settings: each way ends in a step the person takes.
// With `copyIt` it stands in front of a first copy: it says why, and its button copies, which the click on it allows.
export async function connect(copyIt = null) {
  const now = (await connection()) || { clients: [] }, desma = now.command || "desma", tabs = [["desktop", "Claude"], ["code", "Claude Code"], ["codex", "Codex"], ["cursor", "Cursor"], ["other", "Others"]], run = /\s/.test(desma) ? `"${desma}"` : desma, settings = JSON.stringify({ mcpServers: { "desma": { command: desma, args: ["mcp"] } } }, null, 2); let tab = now.desktop === false && now.code ? "code" : "desktop";
  const seen = h("p", { class: "seen" }), body = h("div", { class: "ways" }), row = h("div", { class: "seg" });
  const add = async () => { const r = await fetch("/api/connection/extension", { method: "POST" }).catch(() => null); if (!r?.ok) toast((await r?.json().catch(() => null))?.error || "The extension could not be opened"); };
  const ways = {
    desktop: () => [h("p", {}, "Claude opens and asks whether to install Desma. Say yes there, then paste a design into any chat."), h("button", { class: "btn main", type: "button", disabled: now.extension === false, onclick: add }, "Add to Claude"), now.extension === false && h("p", { class: "muted" }, "The extension comes with the Mac app.")],
    code: () => [h("p", {}, "Run this once in a terminal."), taken(`claude mcp add --scope user desma -- ${run} mcp`, "Copy the command")],
    codex: () => [h("p", {}, "Run this once in a terminal."), taken(`codex mcp add desma -- ${run} mcp`, "Copy the command")],
    cursor: () => [h("p", {}, "Put this in ~/.cursor/mcp.json."), taken(settings, "Copy the settings")],
    other: () => [h("p", {}, "Any agent that takes MCP servers can use these settings."), taken(settings, "Copy the settings"), h("p", {}, "An agent with a terminal needs no settings. Tell it this:"), taken("Run `desma guide` and follow it.", "Copy the words")],
  };
  const draw = () => { row.replaceChildren(...tabs.map(([id, label]) => h("button", { type: "button", "aria-pressed": tab === id, onclick: () => { tab = id; draw(); } }, label))); body.replaceChildren(...ways[tab]().filter(Boolean)); };
  const known = (c) => { const names = [...new Set((c?.clients || []).map((x) => title(x.name) || x.app))]; seen.replaceChildren(...(names.length ? [h("i", { class: "dot" }), `${names.join(", ")} ${names.length > 1 ? "have" : "has"} used Desma`] : ["Nothing has connected yet"]));
    if (copyIt) { on.className = `btn ${names.length ? "main" : "line"}`; on.textContent = names.length ? "Copy for agent" : "Copy without connecting"; } };
  const why = copyIt && h("p", {}, "Your agent needs Desma’s tools to open this design. You connect it once."), on = copyIt && h("button", { type: "button", onclick: () => { close(); copyIt(); } });
  const watch = setInterval(async () => known(await connection()), 3000), close = () => { clearInterval(watch); veil.remove(); };
  const veil = h("div", { class: "veil", onpointerdown: (e) => e.target === veil && close(), onkeydown: (e) => { e.stopPropagation(); if (e.key === "Escape") close(); } }, h("div", { class: "sheetbox", role: "dialog", "aria-label": "Connect an agent", tabindex: -1 }, h("header", {}, h("b", { class: "grow" }, "Connect an agent"), iconBtn("close", "Close", close)), h("div", { class: "scroll" }, why, row, body, h("div", { class: "ends" }, seen, on))));
  draw(); known(now); document.body.append(veil); veil.firstChild.focus();
}

/* The part of the header that belongs to the agent: the button that copies, and beside it the agent that is linked, if any.
   `what()` gives the reference for this moment and `store` has the links. */
export function createLink({ store, what }) {
  const dot = h("i", { class: "dot" }), name = h("span", { class: "cut" }), chip = h("button", { class: "btn linked", type: "button", hidden: true, onclick: () => about() }, dot, name);
  const button = h("button", { class: "btn line", type: "button", title: "Copy a reference to this design (⇧⌘C)", onclick: () => take() }, icon("out"), h("span", { class: "hide-s" }, "Copy for agent")), now = () => store.links?.[0] || null, who = () => [...new Set((store.links || []).map((l) => title(l.agent)))];
  function sync() {
    const l = now(); chip.hidden = !l; if (!l) return;
    // Every agent on this design by its name, the latest first. While one works, only that one.
    const all = who(), works = store.links.find((x) => x.busy); name.textContent = works ? `${title(works.agent)} is working` : all.join(", ");
    dot.classList.toggle("busy", !!works); chip.title = l.listening ? `${title(l.agent)} is connected and waiting for your comments` : `${all.join(" and ")} ${all.length > 1 ? "are" : "is"} connected to this design`;
  }
  const panel = (...kids) => h("div", { class: "about" }, kids);
  // Whether anything has ever connected. Read ahead, because the clipboard only takes a copy made at once after a click.
  let first = false; const look = async () => { const c = await connection(); first = !!c && !c.clients.length; }; look(); addEventListener("focus", look);
  // A first copy goes by way of the sheet, since the words are of no use to an agent without the tools. An agent with a terminal
  // never connects, so a person who copies without connecting is not asked again.
  const SKIP = "copy-unconnected", asked = () => { try { return !!localStorage.getItem(SKIP); } catch { return false; } };
  async function take(text = what(), ...rest) {
    if (!first || store.links?.length || asked()) return put(text, ...rest);
    connect(async () => { put(text, ...rest); await look(); if (first) try { localStorage.setItem(SKIP, "1"); } catch { /* It asks again. */ } });
  }
  // After copying, the next step is in the chat. The popover opens the agents that have connected, and offers to connect another.
  // If the clipboard was refused, the words themselves are in the popover, selected, for the person to copy.
  async function put(text, anchor = button, said = "Paste it into your agent’s chat and say what you want.") {
    const done = await copy(text, null), words = h("textarea", { class: "field", rows: 5, readonly: true, "aria-label": "The reference" }); words.value = text;
    const box = panel(h("b", {}, done ? "Copied" : "Copy this"), !done && words, h("p", {}, said));
    pop(anchor, box); if (!done) words.select(); const c = await connection(); if (!c || !box.isConnected) return;
    const open = openers(c, text, who()[0]); if (open.length) box.append(h("div", { class: "opens" }, open.map((o) => h("button", { class: "btn line small", type: "button", onclick: () => { closePops(); openAgent(o); } }, o.label))));
    box.append(h("p", { class: "first" }, h("button", { type: "button", onclick: () => { closePops(); connect(); } }, c.clients.length ? "Connect another agent" : "Connect an agent")));
  }
  function about() {
    const l = now(); if (!l) return; const [first, ...others] = who(), its = store.links.filter((x) => title(x.agent) === first); // Two chats of one agent are one name here, so they leave together.
    pop(chip, panel(h("b", {}, `${first} is connected`), h("p", {}, l.listening ? "Comments you send go straight to it." : "After you send comments, say “resolve my comments” in the chat."), others.length > 0 && h("p", { class: "muted" }, `Also here: ${others.join(", ")}`), h("div", { class: "row" }, h("button", { class: "btn line small", type: "button", onclick: () => { closePops(); Promise.all(its.map((x) => store.unlink(x.id))).catch((e) => toast(e.message || "It could not be disconnected")); } }, "Disconnect"))));
  }
  store.onlinks?.(sync); sync();
  return { button, chip, sync, take, get name() { return who()[0] || "your agent"; }, get listening() { return !!store.links?.some((l) => l.listening); }, get linked() { return !!now(); }, get busy() { return !!now()?.busy; } };
}
