/* Tests which agents the "Copy for agent" popover offers to open, what each button says and what a link carries.
   test/index.js loads this suite. */
import assert from "node:assert/strict";
import test from "node:test";
import { openers } from "../web/agents.js";

const CLAUDE = { app: "Claude", bundle: "com.anthropic.claudefordesktop" };
const labels = (...of) => openers(...of).map((o) => o.label);

test("every connected agent gets a way to open it, and one with a chat link takes the words along", () => {
  const clients = [{ id: "a", name: "claude-ai", ...CLAUDE }, { id: "b", name: "claude-code", ...CLAUDE }, { id: "c", name: "codex-mcp-client", app: "ChatGPT", bundle: "com.openai.codex" },
    { id: "d", name: "cursor-vscode", app: "Cursor", bundle: "com.todesktop.230313mzl4w4u92" }, { id: "e", name: "Pi", app: "Ghostty", bundle: "com.mitchellh.ghostty" }, { id: "f", name: "T3 Code", app: "T3 Code", bundle: "x" }, { id: "g", name: "", app: "Terminal", bundle: "y" }];
  assert.deepEqual(labels({ clients }), ["Open Claude", "Open Claude Code", "Open Codex", "Open Cursor", "Open Pi in Ghostty", "Open T3 Code", "Open Terminal"]);
  const all = openers({ clients }, 'Make "it" blue & new\n');
  for (const one of all.slice(0, 4)) assert(one.link.endsWith("=Make%20%22it%22%20blue%20%26%20new%0A"), one.link);
  assert.deepEqual(all.slice(4).map((o) => [o.link, o.id]), [[null, "e"], [null, "f"], [null, "g"]]);
  assert.equal(openers({ clients }, "", "Pi")[0].label, "Open Pi in Ghostty");
});

test("an agent whose app is not known has no button, except Claude when its app is here", () => {
  const clients = [{ id: "a", name: "claude-ai" }, { id: "b", name: "local-agent-mode-Desma" }, { id: "c", name: "codex" }];
  assert.deepEqual(labels({ clients, desktop: true }), ["Open Claude"]);
  assert.deepEqual([labels({ clients }), labels({ clients: [], desktop: true })], [[], []]);
});
