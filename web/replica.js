/* Runs shared commands for live.js and the server's JavaScriptCore host. */
import { copy, createDoc, equal, freeze } from "./doc.js";

// `by` says a person or an agent did something. `agent` says which agent, and is left out when nobody gave a name.
// host.js asks the same question before it opens a step for an outside agent.
export const isAgentName = value => typeof value === "string" && !!value.trim() && [...value].length <= 40 && !/\p{Cc}/u.test(value);
export const AGENT_NAME = "Give the agent a name of 1 to 40 characters.";
function checkAgent({ by, agent }) {
  if (agent !== undefined && (by !== "claude" || !isAgentName(agent))) throw new Error(AGENT_NAME);
}

export function createReplica({ design, comments = [] }) {
  const { comments: _comments, ...initial } = design;
  const doc = createDoc(initial, { live: true });
  let talk = freeze(copy(comments));

  // Replace the comment list only after validating and preparing the whole edit.
  function editTalk(command) {
    const { comment, reply, set } = command;
    if (command.do === "talk.add") {
      if (typeof comment?.id !== "string" || !comment.id || talk.some(item => item.id === comment.id)) {
        throw new Error("invalid or duplicate comment id");
      }
      checkAgent(comment);
      if (Array.isArray(comment.replies)) for (const item of comment.replies) checkAgent(item ?? {});
      talk = freeze([...talk, { done: false, replies: [], ...copy(comment) }]);
      return;
    }
    const index = talk.findIndex(item => item.id === comment);
    if (index < 0) throw new Error(`unknown comment: ${comment}`);
    if (command.do === "talk.drop") { talk = freeze(talk.filter((_, i) => i !== index)); return; }
    const old = talk[index];
    if (command.do === "talk.set" && (!set || typeof set !== "object" || Array.isArray(set)
      || Object.hasOwn(set, "id") || Object.hasOwn(set, "replies"))) throw new Error("invalid comment set");
    if (command.do === "talk.reply" && (!reply || typeof reply !== "object" || Array.isArray(reply))) {
      throw new Error("invalid comment reply");
    }
    if (command.do === "talk.reply") checkAgent(reply);
    const next = command.do === "talk.reply" ? { ...old, replies: [...(old.replies ?? []), copy(reply)] }
      : { ...old, ...copy(set) };
    if (!equal(next, old)) talk = freeze(talk.map((item, i) => i === index ? next : item));
  }

  // An invalid command returns the same error shape as a refused operation.
  return {
    doc, get comments() { return talk; },
    mark() { return { doc: doc.mark(), comments: talk }; },
    restore(mark) { doc.restore(mark.doc); talk = mark.comments; },
    run(command) {
      try {
        const { id, at, by = "you", label = "", merge = null } = command;
        if (typeof id !== "string" || !id || !Number.isFinite(at)) throw new Error("invalid command id or time");
        // Validate the author before checking locks, which depend on the author's role.
        if ((command.do === "apply" || command.do === "begin")
          && (!["you", "claude"].includes(by) || typeof label !== "string"
            || (command.do === "apply" && merge !== null && typeof merge !== "string"))) {
          throw new Error("invalid command metadata");
        }
        if (command.do === "apply" || command.do === "begin") checkAgent({ by, agent: command.agent });
        switch (command.do) {
          case "apply": return doc.apply(command.ops, command);
          case "begin": doc.begin(command); break;
          case "end": case "undo": case "redo": doc[command.do](); break;
          case "goto": doc.goto(command.index); break;
          case "talk.add": case "talk.reply": case "talk.set": case "talk.drop": editTalk(command); break;
          default: throw new Error(`unknown command: ${command.do}`);
        }
        return null;
      } catch (error) { return [{ ok: false, error: error.message }]; }
    },
  };
}

// Compare the effective targets and setter keys position by position. A mark also has to be on the same words.
function sameSetters(a, b) {
  return a.length === b.length && a.every((op, i) => {
    const next = b[i];
    return ["set", "text.mark"].includes(op.op) && next.op === op.op && equal(op.ids ?? [op.id], next.ids ?? [next.id])
      && ["words", "nth", "from", "to"].every(key => op[key] === next[key])
      && equal(Object.keys(op.set).sort(), Object.keys(next.set).sort());
  });
}

export function createLog(base) {
  const replica = createReplica(base), commands = [];
  let previous;
  return { replica, commands, run(command) {
    const result = replica.run(command);
    const change = command?.do === "apply" && result.every(op => op.ok) && replica.doc.lastApply;
    const last = commands.at(-1);
    // Setters can depend on each other. Check the replacement from A's input with A's ID.
    if (change?.joined && change.kept && previous?.step === change.step && last.merge != null
      && last.merge === command.merge && last.by === command.by && last.agent === command.agent && sameSetters(last.ops, command.ops)) {
      const replacement = { ...last, ops: command.ops };
      if (replica.doc.matchesApply(previous.before, replacement)) {
        commands[commands.length - 1] = replacement;
        return result;
      }
    }
    commands.push(command);
    previous = change;
    return result;
  } };
}
