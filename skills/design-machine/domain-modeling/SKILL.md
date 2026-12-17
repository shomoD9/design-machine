---
name: domain-modeling
description: Build and sharpen the language of a brand or a piece: what its words for the look mean. Use when the person's words for a look need pinning down, writing or editing a GLOSSARY.md, or recording or editing a decision in BRIEF.md.
---

# Domain Modeling

Actively build and sharpen the language of the brand or piece as you design. This is the *active* discipline: challenging terms, inventing edge-case scenarios, and writing the glossary and decisions down the moment they crystallise. (Merely *reading* `GLOSSARY.md` for vocabulary is not this skill: that's a one-line habit any skill can do. This skill is for when you're changing the model, not just consuming it.)

## File structure

A piece in a folder without a brand has a single context:

```
~/DesignMachine/<folder>/<piece>/
├── GLOSSARY.md
├── BRIEF.md
└── <programs>/
```

If the piece's folder has a brand (the nearest `.folder.json` names it), the brand is a second context, with its own files:

```
~/DesignMachine/
├── brands/<slug>/
│   ├── GLOSSARY.md                   ← the brand's language
│   └── BRIEF.md                      ← brand-wide decisions
└── <folder>/<piece>/
    ├── GLOSSARY.md                   ← terms for this piece alone
    └── BRIEF.md                      ← decisions for this piece alone
```

Create files lazily: only when you have something to write. If no `GLOSSARY.md` exists, create one when the first term is resolved. If no `BRIEF.md` exists, create it when the first decision is recorded.

## During the session

### Challenge against the glossary

When the person uses a term that conflicts with the existing language in `GLOSSARY.md`, call it out immediately. "Your glossary defines 'warm' as amber, but you seem to mean orange. Which is it?"

### Sharpen fuzzy language

When the person uses vague or overloaded terms, propose a precise canonical term. "You're saying 'clean': do you mean one typeface, or a lot of empty space? Those are different things."

### Discuss concrete scenarios

When the look is being discussed, stress-test it with specific scenarios. Invent scenarios that probe edge cases and force the person to be precise about the boundaries between concepts.

### Cross-reference with the work

When the person states how the brand or piece looks, check whether its files and renders agree (`BRAND.md`, `brand.json`, earlier rounds). If you find a contradiction, surface it: "Your brand prints in one ink, but you just asked for a gradient. Which is right?"

### Update GLOSSARY.md inline

When a term is resolved, update `GLOSSARY.md` right there. Don't batch these up: capture them as they happen. Use the format in [GLOSSARY-FORMAT.md](./GLOSSARY-FORMAT.md).

`GLOSSARY.md` should be totally devoid of implementation details (hex values, sizes, code). Do not treat `GLOSSARY.md` as a spec, a scratch pad, or a repository for decisions. It is a glossary and nothing else.

### Offer decisions sparingly

Only offer to record a decision in `BRIEF.md` when all three are true:

1. **Hard to reverse**: the cost of changing your mind later is meaningful
2. **Surprising without context**: a future reader will wonder "why did they do it this way?"
3. **The result of a real trade-off**: there were genuine alternatives and you picked one for specific reasons

If any of the three is missing, skip it. Use the format in [BRIEF-FORMAT.md](./BRIEF-FORMAT.md).
