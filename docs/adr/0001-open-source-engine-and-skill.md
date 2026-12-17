# Open-source the engine and the skill

On 2026-12-17 Shomo decided to make Design Machine's engine and skill public for its release as a Claude Code plugin. Until then the source was private, and downloads up to 0.2.7 that leaked it were deleted on 2026-12-11.

The release exists to win adoption that an Anthropic hiring team can see (just-apply `docs/NORTH-STAR.md`). Stars and forks only count on a repo people can read. Anthropic's plugin directory needs a public GitHub repo with a LICENSE, and it does not accept plugins that fetch code at install time. Show HN readers distrust closed binaries. The cost is that anyone can copy the engine.

The public code goes into a new repo with fresh history, under the MIT licence. This repo stays private: its history holds the Apple signing details, every review image and the journal.

## Considered Options

- Keep the source private and ship a plugin that links the skill and downloads the signed Mac app. Rejected: Macs only, and the directory would not list it.
- Open the skill only. Rejected: the skill without the engine does nothing, so it shows no engineering.
