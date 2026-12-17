---
name: grilling
description: Grill the user relentlessly about a plan, decision, or idea. Use when the user wants to stress-test their thinking, or uses any 'grill' trigger phrases.
---

Interview the user relentlessly until you reach a shared understanding. Map this as a **design tree**: every decision branches into the decisions that hang off it.

Always use the AskUserQuestion tool or elicitation tool to present the questions and their options to the user. Do your reading before you ask. Whenever your turn ends with a round unanswered, however you asked it, its final message is that round written out in full, every question with its options, and nothing else. Anything sent earlier in the turn may never reach the user, so a summary there leaves them with nothing to answer.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: the questions you can ask _now_ without guessing at answers you haven't heard yet. Ask the whole frontier in one round: number each question and give your recommended answer. Then wait for the user's answers before the next round.

Format a round like so:

```
❓ **Q1** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>

---

❓ **Q2** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>
```

Word each question so "yes" accepts your recommended answer.

Each round the user answers reshapes the tree: settled decisions push the frontier outward and unblock questions that depended on them. Recompute the frontier and ask the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round, not this one.

Finding _facts_ is your job, never the user's. When a frontier question needs a fact from the environment (filesystem, tools, etc.), dispatch a sub-agent with a fresh context window to find it; don't ask the user for anything you could look up yourself. Don't block on it: a running exploration is an unsettled prerequisite, so only the questions downstream of it wait for the sub-agent to report; ask the rest of the frontier now. The _decisions_ are the user's: put each to them and wait.

The session is done when you could draw the first round and only its look could surprise the user. These are settled:

- the exact words and facts on it;
- who sees it, where, and at what size;
- the one thing it must make them know or feel first;
- what must be in it and what must stay out: the brand, pictures they own, things they dislike;
- for a brand, series or campaign, also which pieces it needs, what stays the same across them and what changes.

Ask a question only when its answer would change what you draw. On colour, type and layout, ask what the user already has in mind and leave the rest open: people settle a look by seeing a round and commenting on it, so an open question about looks never keeps the session going.

Then say the job back in a few lines, with what you will decide by drawing, and draw. The round itself is how the user checks that you understood.
