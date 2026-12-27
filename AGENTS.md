# Desma

A design editor for the Mac that a person and their agent use together.

- Read `docs/HOW-IT-WORKS.md` first.
- `web/` is the editor: plain JavaScript modules, no build step. `npm test` tests its logic.
- `server/` and `app/` are Blood packages. Run `blood pkg fetch` once, then `scripts/make-app.sh`.
- `plugin/` is packed with a build of the program by `scripts/make-plugin.sh`. `claude-plugin/` is the public plugin, which uses the installed app. It is generated, so change `plugin/`.
- Set `DESMA_STATE` to a throwaway folder before you run `desma` in an experiment. Otherwise it opens the person's own designs.
- There is one way to change a design: the operations in `web/doc.js`.
- Add no rules about taste. Report facts.
- Every code file starts with a comment that says what it is and what uses it.
