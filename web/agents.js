// What the interface calls each agent, and how it opens one. connect.js and home.js use it; test/connect.test.js tests it.
// It touches no page, so it also loads outside a window.

// Programs introduce themselves with names such as "claude-ai" and "claude-code". Claude's app uses a second name for chats
// that work on the Mac: "local-agent-mode-" and the name of the extension.
export const title = (n) => /^local-agent-mode/i.test(n) ? "Claude" : ({ "claude-ai": "Claude", claude: "Claude", "claude-code": "Claude Code", codex: "Codex", "codex-mcp-client": "Codex", "cursor-vscode": "Cursor" }[String(n).toLowerCase()] || n);

// Apps that take the words along: each opens a new chat with them in its box, and the person sends them. The key is the app's ID,
// because its name can change (Codex lives in an app called ChatGPT).
const CHATS = {
  "com.anthropic.claudefordesktop": (q, name) => (name === "Claude Code" ? `claude://code/new?q=${q}` : `claude://claude.ai/new?q=${q}`),
  "com.openai.codex": (q) => `codex://new?prompt=${q}`,
  "com.todesktop.230313mzl4w4u92": (q) => `cursor://anysphere.cursor-deeplink/prompt?text=${q}`,
};
/* A way to open each agent that has connected, the one on this design first. `clients` comes from the server, which knows the app
   that each agent ran in: its own, or the one around it, as a terminal is around a custom agent. An app that takes no words
   along is only brought to the front, and the person pastes. Records from before apps were kept have none. Those of Claude
   still get its button when `desktop` says that the app is here. */
export function openers({ clients = [], desktop } = {}, text = "", linked = "") {
  const list = [];
  for (const one of clients) {
    const name = title(one.name), c = !one.app && name === "Claude" && desktop ? { ...one, app: "Claude", bundle: "com.anthropic.claudefordesktop" } : one; if (!c.app) continue;
    const chat = CHATS[c.bundle], same = !name || chat || name.toLowerCase() === c.app.toLowerCase(), label = `Open ${same ? name || c.app : `${name} in ${c.app}`}`;
    if (!list.some((x) => x.label === label)) list.push({ label, name, id: c.id, link: chat ? chat(encodeURIComponent(text), name) : null });
  }
  return list.sort((a, b) => !!linked && (b.name === linked) - (a.name === linked));
}
