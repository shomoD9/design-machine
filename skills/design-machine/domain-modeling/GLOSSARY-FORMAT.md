# GLOSSARY.md Format

## Structure

```md
# {Brand or piece name}

{One or two sentence description of what this brand or piece is and who sees it.}

## Language

**Field plate**:
{A one or two sentence description of the term}
_Avoid_: Diagram, infographic

**Warm**:
Amber lamplight on a dark ground; never orange, never a gradient.
_Avoid_: Cosy, golden

**Night poster**:
A dark episode poster with one lit subject and the title set low.
_Avoid_: Dark mode, moody version
```

## Rules

- **Be opinionated.** When multiple words exist for the same concept, pick the best one and list the others under `_Avoid_`.
- **Keep definitions tight.** One or two sentences max. Define what it IS, not what it does.
- **Only include terms specific to this brand or piece.** General design terms (kerning, halftone, grid) don't belong even if the work uses them extensively. Before adding a term, ask: is this a concept unique to this context, or a general design concept? Only the former belongs.
- **Group terms under subheadings** when natural clusters emerge. If all terms belong to a single cohesive area, a flat list is fine.

## A piece and its brand

**A piece without a brand:** One `GLOSSARY.md` in the piece's folder.

**A piece of a brand:** The folder's `.folder.json` names the brand, and `brands/<slug>/GLOSSARY.md` holds the brand's language. The piece keeps its own `GLOSSARY.md` only for terms that hold for it alone.

The skill infers which structure applies:

- If the piece's folder has a brand, read its `GLOSSARY.md` first
- If only the piece's `GLOSSARY.md` exists, single context
- If neither exists, create one lazily when the first term is resolved

When a brand is involved, infer whether a term belongs to the brand or to this piece. If unclear, ask.
