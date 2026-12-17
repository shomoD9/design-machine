# Making a brand

You make a brand by interviewing the person and showing them pictures until every decision is theirs. A brand
ends as a folder in the workspace, `brands/<slug>/`:

- `BRIEF.md`: the interview record, kept as you go.
- `brand.json`: colours with roles and exact hex, fonts with roles, texture, margin, formats.
- `BRAND.md`: who sees it, the look, the rules per format, do and don't, what is still open.
- `ideas/`: directions the person liked and did not pick, with a short README.

## Before the first question

Read everything that already exists: the site, past posts and images, docs, any brand files. Look at the images.
Note what the person has already decided and what their current look is, and start from that.

## The interview

Interview with `grill-with-docs/SKILL.md`. It says how to ask, what to write down and when to stop asking; the look is
then settled on stills. For a brand, also:

- **Their words decide.** The person will often turn down your recommended answer or use their own words.
- **Words for facts, pictures for looks.** Ask in words for the name, who sees the brand, where it is used, what it
  must do, and colour values. Never offer a look as a description: render two to four quick stills, one per
  option, and ask which.
- **Say why you ask.** A question about use decides what the brand must contain. A newsletter whose posts become
  diagram carousels needs a diagram language, not only a masthead.
- **Start from what exists.** The first visual question is what survives of the current look. If nothing does,
  ask for the person's own words for the feeling, then render.
- **Ask what they love about a thing** (its look, its movement, its idea) before offering replacements for it.
- **Keep the brand's job in front.** Who sees it sets how simple it must be. A site that exists to get its owner
  hired stays plain; a YouTube thumbnail must read at 160 px.
- **Treat a device taken from a reference as a guess**, and show the version without it.
- **Answer every point the person raises** before your next question. Writing it in the brief is not an answer.
- **Review in quick stills** unless the person asks for more. Judge each still at the size it will be seen
  (`--preview`). Don't build motion prototypes for a motif that moves; show stills and describe the motion.

## Several brands

Build them one at a time and ask which comes first. Don't ask how they relate until each is built: a family is a
conclusion, and often there is none.

## The record

Add a numbered row to `BRIEF.md` for every decision: the date, the decision, and why, in the person's own words
where you have them. Note what they turned down and what they picked against your recommendation. Copy liked but
unchosen stills into `ideas/`.

## Finishing a brand

When the look is settled, write `brand.json` and `BRAND.md`, and name the pieces that show the look. Read hex
values from the pieces you rendered, never from memory. Tell the person in two or three sentences what the brand
is and what is still open.
