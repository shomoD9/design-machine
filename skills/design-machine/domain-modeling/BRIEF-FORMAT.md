# BRIEF.md Format

Decisions live in `BRIEF.md`, as numbered rows in its Decisions table: 1, 2, 3. A brand's `BRIEF.md` (in `brands/<slug>/`) holds the decisions for every piece of that brand; a piece's holds its own.

Create `BRIEF.md` lazily: only when the first decision is needed.

## Template

```md
## Decisions

| # | Date | Decision | Why |
| --- | --- | --- | --- |
| 1 | {YYYY-MM-DD} | {Short statement of the decision} | {1-3 sentences: the context and why, in the person's own words where you have them.} |
```

That's it. A row can be a single sentence. The value is in recording *that* a decision was made and *why*, not in filling out columns.

## Optional

Only include these when they add genuine value. Most rows won't need them.

- **Reopened or replaced**: when a decision is revisited, a new row says which one it replaces ("replaces 2").
- **Turned down**: only when the rejected alternatives are worth remembering, or the person chose against your recommendation.
- **Consequences**: only when non-obvious effects on later pieces need to be called out.

## Numbering

Read the table for the highest existing number and increment by one.

## When to offer a decision

All three of these must be true:

1. **Hard to reverse**: the cost of changing your mind later is meaningful
2. **Surprising without context**: a future reader will look at the work and wonder "why on earth did they do it this way?"
3. **The result of a real trade-off**: there were genuine alternatives and you picked one for specific reasons

If a decision is easy to reverse, skip it: you'll just reverse it. If it's not surprising, nobody will wonder why. If there was no real alternative, there's nothing to record beyond "we did the obvious thing."

### What qualifies

- **The shape of the look.** "The brand prints in two inks, never full colour." "Every carousel opens on a plate, not a headline."
- **How a brand and its pieces relate.** "Episode posters alternate between Field plate and Night poster."
- **Choices that carry lock-in.** A typeface, a mark, a palette: the ones that would take every past piece to change. Not every colour on one poster.
- **Boundary and scope decisions.** "The parent brand appears only as a signature on the outlets." The explicit no-s are as valuable as the yes-s.
- **Deliberate deviations from the obvious path.** "No accent colour, because colour comes from the work it links to." Anything where a reasonable reader would assume the opposite. These stop the next agent from "fixing" something that was deliberate.
- **Constraints not visible in the work.** "It must read at 160 px on YouTube." "It prints on a riso with two drums."
- **Rejected alternatives when the rejection is non-obvious.** If you considered a sans and picked a serif for subtle reasons, record it; otherwise someone will suggest the sans again in a month.
