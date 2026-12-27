/* A brand as files. `kitOf` lists the finished kit, `iconPlan` and `inUse` the pictures that the renderer draws into it,
   `install` puts a kit into a codebase, and `brandFromSite` turns what was read from a website into a brand. Pure functions:
   the brand page and the server's export and `desma` commands call them. The window does not load this file when it opens.
   test/kit.test.js tests it. */
import { elementsOf, json, line, namer, packageOf, plain, quote, sections, table, things, words } from "./brand.js";
import { contrast, over, toHex } from "./colour.js";
import { dress, iconOf, logosOf } from "./dress.js";
import { KINDS } from "./kinds.js";
import { distance, itemsOf, oklch, pairs, readColor, rolesOf, tokensOf } from "./roles.js";
import { boundsOf } from "./snap.js";

/* ---- The style sheet ---- */

// A name in a style sheet's comment cannot end the comment.
const remark = text => `/* ${line(text).replace(/\*\//g, "* /")} */`;
const generic = font => /mono|code|courier|typewriter/i.test(font) ? "monospace" : /serif|garamond|caslon|bodoni|times|georgia/i.test(font) && !/sans/i.test(font) ? "serif" : "sans-serif";
const family = font => font ? `"${font.replace(/["\\\n]/g, "")}", ${generic(font)}` : "sans-serif";

// The names shadcn/ui reads, and the role each one takes.
const SHADCN = Object.entries({ background: "background", foreground: "text", card: "surface", "card-foreground": "text", popover: "surface", "popover-foreground": "text",
  primary: "primary", "primary-foreground": "on-primary", accent: "accent", "accent-foreground": "on-accent", "muted-foreground": "muted", border: "border", input: "border", ring: "primary" });

/* Each mode's values stand in its own block, and what points at another variable in one shared block. The class of a mode
   sets both again, so an element with the class `dark` inside a light page is dark. */
function cssOf(brand, { uses, colours, styles, fonts }) {
  const css = new Map(uses.map(use => [use.role, use.css])), held = use => use.id != null && colours.find(colour => colour.id === use.id), rows = lines => lines.map(row => `  ${row}`).join("\n");
  const mode = name => rows([`color-scheme: ${name};`, ...colours.map(colour => `${colour.css}: ${colour[name]}; ${remark(colour.name)}`),
    ...uses.filter(use => !held(use)).map(use => `${use.css}: ${use[name]};`)]);
  const shared = [...uses.filter(use => held(use) && held(use).css !== use.css).map(use => `${use.css}: var(${held(use).css});`), ...SHADCN.map(([name, role]) => `--${name}: var(${css.get(role)});`)];
  const type = [...fonts.map(face => `${face.css}: ${family(face.font)};`), ...styles.flatMap(style => Object.entries({ font: family(style.font), size: `${style.size}px`, weight: style.weight,
    "line-height": style.lead, "letter-spacing": `${style.track}em`, style: style.italic ? "italic" : "normal", transform: style.upper ? "uppercase" : "none" }).map(([part, value]) => `${style.css}-${part}: ${value};`))];
  const theme = [...new Set([...uses, ...colours].map(one => one.css))].map(name => `--color-${name.slice(2)}: var(${name});`)
    .concat(SHADCN.map(([name]) => `--color-${name}: var(--${name});`), fonts.map(face => `--font-${face.role}: var(${face.css});`),
      styles.flatMap(style => [["", "size"], ["--line-height", "line-height"], ["--letter-spacing", "letter-spacing"], ["--font-weight", "weight"]]
        .map(([part, own]) => `--text-${style.css.slice("--brand-".length)}${part}: var(${style.css}-${own});`)));
  return `${remark(`${line(brand.name) || "Untitled brand"}. The colours by name and by role, in light and in dark, and the type styles.`)}
:root, .light {
${mode("light")}
}

@media (prefers-color-scheme: dark) {
  :root:not(.light) {
${mode("dark").replace(/^/gm, "  ")}
  }
}

.dark {
${mode("dark")}
}

/* The roles, and the names that shadcn/ui reads. */
:root, .light, .dark {
${rows(shared)}
}

/* Type. */
:root {
${rows(type)}
}

/* Tailwind 4 makes classes from these, such as bg-brand-primary, text-foreground and font-heading. */
@theme inline {
${rows(theme)}
}
`;
}

/* ---- The files for a coding agent ---- */

const HOME = "brand", titleOf = brand => line(brand.name) || "Untitled brand";
const CHECK = "`desma check` lists the colours and typefaces in the code that the brand does not have, with the nearest variable of `tokens.css` beside each. It needs Desma on the computer.";

// Both repeat what the brand has and where it is. A kit in a repository can be read without the app.
function guides(brand, tokens, logos) {
  const title = titleOf(brand), fonts = tokens.fonts.filter(face => face.font);
  const rules = sections(brand).filter(folder => words(folder.note) || things(folder.items, "note").some(item => words(item.data?.text))).map(folder => line(folder.name) || "Section");
  const places = [`- \`${HOME}/tokens.css\`: the colours by role and by name, in light and dark, and the type styles, as CSS variables. Tailwind 4 and shadcn/ui read their own names from the same file.`,
    `- \`${HOME}/DESIGN.md\`: every value, the contrast of each pair of colours, and the notes of the brand${rules.length ? ` under ${rules.join(", ")}` : ""}.`,
    ...logos.slice(0, 6).map(logo => `- \`${HOME}/${logo.path}\`: the logo ${logo.name}${logo.ground ? `, made for ${logo.ground}` : ""}.`)].join("\n");
  return [{ path: "skill/SKILL.md", text: `---
name: ${plain(brand.name, "brand")}
description: ${quote(`The colours, type, logos and rules of ${title}. For pages, components, pictures and text made for ${title}.`.slice(0, 1000))}
---

# ${title}

The brand is in \`${HOME}/\` at the root of this repository.

${places}

${table(["Role", "Variable", "Light", "Dark"], tokens.uses.map(use => [use.role, `\`${use.css}\``, use.light, use.dark]))}
${fonts.length ? `\n${table(["Type", "Variable", "Typeface"], fonts.map(face => [face.role, `\`${face.css}\``, face.font]))}\n` : ""}
${CHECK}
` }, { path: "AGENTS-section.md", text: `## ${title}: brand

The colours, type, logos and rules of ${title} are in \`${HOME}/\`.

${places}

${CHECK}
` }];
}

/* ---- The kit ---- */

/* Every file of the kit, as `{ path, text }` or `{ path, copy }`. `record` is what brand.json holds. `drawn` lists the paths
   of the pictures that the renderer adds from iconPlan and inUse, so that DESIGN.md names only files that are there. */
export function kitOf(brand, record = brand, drawn = []) {
  const roles = rolesOf(brand), tokens = tokensOf(brand, roles), { native } = roles, other = native === "light" ? "dark" : "light", { colours } = tokens;
  // packageOf reads one value for each colour, so each mode's token file comes from the brand with that mode's values.
  const valued = mode => {
    let at = 0;
    return { ...brand, folders: sections(brand).map(folder => ({ ...folder, items: folder.items.map(item => item.type === "color" && readColor(item.data?.value)
      ? { ...item, data: { ...item.data, value: colours[at++][mode] } } : item) })) };
  };
  const [first, light, whole, ...files] = packageOf(valued(native), record), turned = `brand.${other}.tokens.json`;
  const logos = logosOf(brand).filter(item => item.type === "image").flatMap(item => {
    const file = files.find(one => one.copy === item.data.src);
    return file ? [{ path: file.path, name: line(item.name) || "Untitled", ground: line(item.data.ground) }] : [];
  });
  const pictures = drawn.filter(path => path.startsWith("logos/")).map(path => ({ path, name: path.slice(6) }));

  // A repeated heading makes a DESIGN.md invalid, so these step aside for a section of the brand's own with the same name.
  const heading = namer(), headed = title => `## ${heading(title, n => n < 2 ? title : `${title} ${n}`)}`, body = [];
  for (const [, title] of first.text.matchAll(/^## (.+)$/gm)) heading(title);
  if (colours.length) {
    const star = " *", value = (one, mode) => `${one[mode]}${one.proposed && mode === other ? star : ""}`, row = (role, one, name, css) => [role, value(one, "light"), value(one, "dark"), name, `\`${css}\``];
    const rows = tokens.uses.filter(use => use.role !== "on-accent").map(use => {
      const colour = use.id != null && colours.find(one => one.id === use.id);
      return colour ? row(use.role, colour, colour.name, use.css) : [use.role, use.light + star, use.dark + star, "", `\`${use.css}\``];
    }).concat(colours.filter(colour => !colour.roles.length).map(colour => row("", colour, colour.name, colour.css)));
    const ratios = pairs(brand, roles), half = ratios.length / 2, facts = one => [one.ratio.toFixed(2), one.level];
    body.push(headed("Light and dark"), `The brand is ${native} by nature. A value with * is worked out from the brand's own colours: the brand does not state it.`, table(["Role", "Light", "Dark", "Colour", "Variable"], rows),
      headed("Contrast"), "Ratios after WCAG 2.1, rounded down. AA asks for 4.5, and for 3 at 24 px or at 18.66 px in bold. AAA asks for 7.",
      table(["Pair", "Light", "Level", "Dark", "Level"], ratios.slice(0, half).map((one, i) => [one.name, ...facts(one), ...facts(ratios[half + i])])));
  }
  const has = folder => [...files.map(file => file.path), ...drawn].some(path => path.startsWith(folder));
  body.push(headed("Use"), [
    "- `tokens.css`: the colours by role and by name, in light and dark, and the type styles, as CSS variables, with the names that Tailwind 4 and shadcn/ui read. Where shadcn/ui's own values are in another file, the one imported last counts.",
    colours.length ? `- \`brand.tokens.json\` and \`${turned}\`: the same in the Design Tokens format 2025.10, one file for each mode. \`brand.resolver.json\` says which file belongs to which.`
      : "- `brand.tokens.json`: the same in the Design Tokens format 2025.10.",
    ...Object.entries({ "assets/": "the files of the brand, by section", "logos/": "every logo as PNG, on a clear ground, on its own, and in one colour", "icons/": "the app icon and the icons of a website",
      "in-use/": "the brand on pages", "elements/": "the drawn elements of the brand, for Desma", "templates/": "the pages of the brand, for Desma" })
      .filter(([folder]) => has(folder)).map(([folder, what]) => `- \`${folder}\`: ${what}.`),
    "- `skill/SKILL.md` and `AGENTS-section.md`: where all of this is, for a coding agent.",
    "- `brand.json`: the whole brand, for Desma."].join("\n"), CHECK);

  // The other mode is a second whole file, because Figma makes a mode from each file. The resolver is the format's own way.
  const modes = !colours.length ? [] : [{ path: turned, text: packageOf(valued(other))[1].text }, { path: "brand.resolver.json", text: json({ version: "2025.10",
    sets: { brand: { sources: [{ $ref: light.path }] } }, modifiers: { mode: { contexts: { [native]: [], [other]: [{ $ref: turned }] }, default: native } },
    resolutionOrder: [{ $ref: "#/sets/brand" }, { $ref: "#/modifiers/mode" }] }) }];
  return [{ path: "DESIGN.md", text: `${first.text.trimEnd()}\n\n${body.join("\n\n")}\n` }, light, whole, { path: "tokens.css", text: cssOf(brand, tokens) }, ...modes,
    ...guides(brand, tokens, logos.length ? logos : pictures), ...files];
}

/* ---- Pictures to draw ---- */

// A page with one picture token in the middle, `share` of the page wide and high.
const sheet = (width, height, src, bg, share) => ({ id: "p", name: "Page", w: width, h: height, bg,
  els: [{ id: "logo", kind: "image", x: width * (1 - share) / 2, y: height * (1 - share) / 2, w: width * share, h: height * share, p: { src, fit: "contain" }, fx: [] }] });

function shapeOf(item) {
  const { data } = item, page = data.page ?? data, els = elementsOf(item);
  const box = item.type === "kind" ? { w: 1, h: 1 } : page.w > 0 && page.h > 0 || !els ? page : boundsOf(els);
  // Without a size the logo is fitted into a square.
  return box.w > 0 && box.h > 0 ? box.w / box.h : 1;
}

/* What to draw into `logos/` and `icons/`, each `{ path, width, height, page, kinds, transparent }`. The page has the size of
   the picture. A transparent one is drawn without the page's ground. */
export function iconPlan(brand) {
  const logos = logosOf(brand), place = namer(), plan = [];
  const add = (path, page, own, transparent = false, ink) => {
    const dressed = dress(page, own, { kinds: brand.kinds });
    // Both ends of "Two colours" set to one colour leave the outline of the logo in it. What lies inside the outline fills up.
    if (ink) for (const el of dressed.page.els) el.fx = [...el.fx, { id: "one-colour", kind: "duotone", on: true, p: { dark: ink, light: ink, contrast: 1 } }];
    plan.push({ path, width: page.w, height: page.h, page: dressed.page, kinds: { ...dressed.kinds, ...(ink && { duotone: KINDS.duotone }) }, transparent });
  };
  const rest = sections(brand).map(folder => ({ ...folder, items: folder.items.filter(item => !logos.includes(item)) }));
  for (const item of logos) {
    // The brand with this logo alone, so that `@logo` is this one and its ground.
    const own = { ...brand, folders: [{ id: "logos", name: "Logos", items: [item] }, ...rest] }, ratio = shapeOf(item), name = place(plain(item.name, "logo"));
    const at = (longest, share, bg = "@logo-ground") => sheet(ratio >= 1 ? longest : Math.max(1, Math.round(longest * ratio)), ratio >= 1 ? Math.max(1, Math.round(longest / ratio)) : longest, "@logo", bg, share);
    for (const size of [512, 1024, 2048]) add(`logos/${name}-${size}.png`, at(size, 1), own, true);
    add(`logos/${name}-on-ground.png`, at(2048, 0.76), own);
    add(`logos/${name}-black.png`, at(2048, 1), own, true, "#000000");
    add(`logos/${name}-white.png`, at(2048, 1), own, true, "#FFFFFF");
  }
  // A picture of 32 pixels gives more of itself to the logo than one of 1024.
  for (const [name, size, share] of [["app-icon-1024", 1024, 0.68], ["apple-touch-icon", 180, 0.68], ["icon-512", 512, 0.68], ["icon-192", 192, 0.68], ["favicon-32", 32, 0.88], ["favicon-16", 16, 0.88]])
    if (iconOf(brand) || line(brand?.name)) add(`icons/${name}.png`, sheet(size, size, "@icon", "@logo-ground", share), brand);
  return plan;
}

/* The brand's pages in use, in the same form. `templates` are `{ name, page, kinds }`. One that comes out the same in light
   and dark is drawn once, and `modes` on a template can name the ones it is for. */
export function inUse(brand, templates) {
  const place = namer();
  return templates.filter(template => template?.page).flatMap(({ id, name, page, kinds = {}, modes = ["light", "dark"] }) => {
    const slug = place(plain(name ?? id, "page")), drawn = modes.map(mode => ({ mode, ...dress(page, brand, { mode, kinds: { ...brand.kinds, ...kinds } }) }));
    const one = drawn.length < 2 || drawn.every(other => JSON.stringify(other.page) === JSON.stringify(drawn[0].page));
    return (one ? drawn.slice(0, 1) : drawn).map(({ mode, page: made, kinds: needs }) => ({ path: `in-use/${slug}${one ? "" : `-${mode}`}.png`, width: made.w, height: made.h, page: made, kinds: needs, transparent: false }));
  });
}

/* ---- Into a codebase ---- */

const START = "<!-- Desma brand: start -->", END = "<!-- Desma brand: end -->", RECORD = `${HOME}/desma.json`;
const unix = text => text.replace(/\r\n/g, "\n");

// Where each file of a kit goes, the brand's own name first.
function layout(kit) {
  const skill = kit.find(file => file.path === "skill/SKILL.md"), slug = /^name: (.+)$/m.exec(skill?.text ?? "")?.[1] ?? "brand";
  return { slug, files: [...kit.filter(file => !["skill/SKILL.md", "AGENTS-section.md"].includes(file.path)).map(file => ({ ...file, path: `${HOME}/${file.path}` })),
    ...(skill ? [".claude", ".agents"].map(folder => ({ ...skill, path: `${folder}/skills/${slug}/SKILL.md` })) : [])] };
}

// The record of an earlier install, or null.
function recordOf(text) {
  try {
    const record = JSON.parse(text);
    return typeof record.brand === "string" && record.files && typeof record.files === "object" ? record : null;
  } catch { return null; }
}

// The paths `install` wants to know about. `record` is the text of the earlier install's record, where there is one.
export function installPaths(kit, record) {
  return [...new Set(["AGENTS.md", "CLAUDE.md", ".gitignore", RECORD, ...layout(kit).files.map(file => file.path), ...Object.keys(recordOf(record)?.files ?? {})])];
}

// The text with the brand's block in it, or null when the markers in it do not pair up.
function withBlock(text, section) {
  const block = `${START}\n${section.trim()}\n${END}`, crlf = /\r\n/.test(text), own = unix(text), from = own.indexOf(START), to = own.indexOf(END);
  if (own.split(START).length > 2 || own.split(END).length > 2 || (from < 0) !== (to < 0) || to < from) return null;
  const next = from >= 0 ? own.slice(0, from) + block + own.slice(to + END.length) : `${own}${!own ? "" : own.endsWith("\n") ? "\n" : "\n\n"}${block}\n`;
  return next === own ? text : crlf ? next.replace(/\n/g, "\r\n") : next;
}

/* What to write so that a codebase has the kit. `existing` maps the paths of installPaths to their text, and a file that is
   no text can stand there as `true`. The answer is `{ write, keep, notes }`. The kit remembers its own files in
   brand/desma.json, and it replaces only those. A copied file counts as the same while its `copy`, or the `sum`
   that the caller can give for a drawn picture, is the same. */
export function install(existing, kit) {
  const has = path => Object.hasOwn(existing, path) && existing[path] != null, write = [], keep = [], notes = [], { slug, files } = layout(kit);
  let brand = slug;
  try { brand = JSON.parse(kit.find(file => file.path === "brand.json").text).id ?? slug; } catch { /* A kit without its record goes by its name. */ }
  const old = has(RECORD) ? recordOf(existing[RECORD]) : { brand, files: {} };
  if (old?.brand !== brand) return { write, keep: [RECORD], notes: [old ? `${HOME}/ holds another brand, ${old.brand}. Nothing is written.` : `${RECORD} is not a record of a kit. Nothing is written.`] };

  const mine = {};
  for (const { path, text, copy, sum } of files) {
    const own = Object.hasOwn(old.files, path), same = text === undefined ? own && old.files[path] === (sum ?? copy) : typeof existing[path] === "string" && unix(existing[path]) === unix(text);
    if (has(path) && !own && !same) { keep.push(path); continue; }
    mine[path] = text === undefined ? sum ?? copy : "text";
    if (!has(path) || !same) write.push(text === undefined ? { path, copy } : { path, text });
  }
  for (const path of Object.keys(old.files)) if (!Object.hasOwn(mine, path) && has(path)) {
    notes.push(`${path} is from an earlier version of the kit, and the brand no longer has it.`);
    mine[path] = old.files[path];
  }
  const record = json({ brand, files: mine });
  if (!has(RECORD) || unix(existing[RECORD]) !== record) write.push({ path: RECORD, text: record });

  const section = kit.find(file => file.path === "AGENTS-section.md")?.text;
  for (const path of section ? ["AGENTS.md", "CLAUDE.md"] : []) {
    const text = has(path) ? String(existing[path]) : "";
    // A CLAUDE.md that takes in AGENTS.md has the block already.
    if (path === "CLAUDE.md" && (!has(path) || !text.includes(START) && /(^|\s)@(\.\/)?AGENTS\.md\b/.test(text))) continue;
    const next = withBlock(text, section);
    if (next === null) {
      keep.push(path);
      notes.push(`The brand's markers in ${path} do not pair up, so its block is not written.`);
    } else if (next !== text) write.push({ path, text: next });
  }
  const ignored = has(".gitignore") ? String(existing[".gitignore"]).split(/\r?\n/).map(row => row.trim().replace(/^\/|\/\*{0,2}$/g, "")) : [];
  for (const folder of [HOME, ".claude", ".agents"]) if (ignored.includes(folder)) notes.push(`.gitignore leaves out ${folder}/, so Git does not keep the files there.`);
  return { write, keep, notes };
}

/* ---- A brand from a website ---- */

const NAMES = { background: "Background", surface: "Surface", text: "Text", muted: "Muted text", primary: "Primary", accent: "Accent", border: "Border" };

// The colours of a page, near duplicates as one, and the ones that hold a role. Colours are sorted by their share of the page.
function sorted(list, scheme) {
  const all = [];
  for (const one of (Array.isArray(list) ? list : []).filter(Boolean).sort((a, b) => (b.share ?? 0) - (a.share ?? 0))) {
    const rgba = readColor(one.value);
    if (!rgba?.[3]) continue;
    const rgb = over(rgba, scheme === "dark" ? [0, 0, 0] : [255, 255, 255]).map(Math.round), near = all.find(other => distance(other.rgb, rgb) < 0.02), uses = one.uses ?? [];
    if (near) { near.share += one.share ?? 0; uses.forEach(use => near.uses.add(use)); near.from.push(one.value); }
    else all.push({ rgb, value: toHex(rgb), share: one.share ?? 0, uses: new Set(uses), from: [one.value], chroma: oklch(rgb)[1] });
  }
  const kept = all.filter(one => one.share >= 0.002 || one.uses.has("button") || one.uses.has("link")), roles = {}, held = new Set();
  const hold = (role, use, test = () => true) => {
    const one = kept.find(other => !held.has(other) && (!use || other.uses.has(use)) && test(other));
    if (one) { roles[role] = one; held.add(one); }
  };
  hold("background", "background");
  const reads = one => !roles.background || contrast(one.rgb, roles.background.rgb) >= 3, vivid = one => one.chroma >= 0.04;
  hold("text", "text", reads);
  // A button's colour that is no text or ground comes first. A page whose buttons are in its text colour has that one twice.
  hold("primary", "button", vivid);
  // A button that hardly stands out is mostly the browser's own grey one.
  if (!roles.primary) hold("primary", "button", reads);
  if (!roles.primary && roles.text?.uses.has("button")) roles.primary = roles.text;
  hold("accent", "link", vivid);
  if (!roles.accent) hold("accent", null, vivid);
  // Cards and panels carry the text. A strong colour behind one banner would leave the words on every card unread.
  hold("surface", "background", one => !roles.text || contrast(one.rgb, roles.text.rgb) >= 4.5);
  hold("muted", "text", reads);
  hold("border", "border");
  return { kept, held, roles };
}

/* The operations that fill an empty brand with what read-site.js found. `name` is the brand's name, or else the site's own.
   What the page does not have stays out. */
export function brandFromSite(read, name) {
  const ops = [], add = (folder, type, title, data, note) => ops.push({ op: "item.add", folder, item: { type, name: title, data, ...(note && { note }) } });
  const called = line(name) || line(read?.name), list = value => (Array.isArray(value) ? value : []).filter(Boolean);
  if (called) ops.push({ op: "design.set", set: { name: called } });

  const day = sorted(read?.colours, read?.scheme), night = read?.scheme === "dark" ? { roles: {} } : sorted(read?.darkColours, "dark"), told = list(read?.darkColours).some(one => one.light);
  // The reader says which light colour a dark one replaces. Without that, the colour with the same role on the dark page is taken.
  const darkOf = (one, role) => {
    if (read?.scheme === "dark") return null;
    const rgba = told ? readColor(list(read.darkColours).filter(other => one.from.includes(other.light)).sort((a, b) => (b.share ?? 0) - (a.share ?? 0))[0]?.value) : night.roles[role]?.rgb;
    return rgba ? toHex(rgba, rgba[3] ?? 1) : null;
  };
  const chosen = [...Object.entries(day.roles).map(([role, one]) => ({ role, one })), ...day.kept.filter(one => !day.held.has(one)).map(one => ({ one }))].slice(0, 8);
  let nth = 1;
  for (const { role, one } of chosen) {
    const dark = darkOf(one, role);
    add("colours", "color", role ? NAMES[role] : `Colour ${nth++}`, { value: one.value, ...(dark && { dark }), ...(role && { role }) });
  }

  const styles = namer(), taken = new Set();
  for (const font of list(read?.fonts).filter(one => words(one.family))) {
    const role = { heading: "heading", body: "body", button: "label" }[font.role], title = role ? `${role[0].toUpperCase()}${role.slice(1)}` : "Style";
    const traits = Object.fromEntries(["size", "weight", "lead", "track"].filter(key => Number.isFinite(font[key])).map(key => [key, font[key]]));
    add("type", "style", styles(title, n => n < 2 ? title : `${title} ${n}`), { font: words(font.family), ...traits, upper: !!font.upper, italic: !!font.italic, ...(role && !taken.has(role) && { role }) });
    taken.add(role);
  }

  // A picture made for link previews counts as the logo only when the page shows no other.
  const size = one => ({ ...(one.w > 0 && one.h > 0 && { w: one.w, h: one.h }) }), seen = new Set(), marks = namer();
  const source = one => words(one.src) || (words(one.svg) ? `data:image/svg+xml,${encodeURIComponent(one.svg.replace(/[\ud800-\udfff]/gu, ""))}` : "");
  const fresh = one => source(one) && !seen.has(source(one)) && seen.add(source(one)), logos = list(read?.logos), rank = one => one.type === "icon" ? 2 : one.where === "header" ? 0 : 1;
  const shown = logos.some(one => one.type !== "og") ? logos.filter(one => one.type !== "og") : logos;
  for (const logo of [...shown].sort((a, b) => rank(a) - rank(b)).filter(fresh)) {
    const title = logo.type === "icon" ? "Icon" : "Logo";
    add("logos", "image", marks(title, n => n < 2 ? title : `${title} ${n}`), { src: source(logo), ...size(logo), ...(words(logo.ground) && { ground: words(logo.ground) }) });
  }
  list(read?.pictures).filter(fresh).slice(0, 8).forEach((one, i) => add("pictures", "image", line(one.alt).slice(0, 80) || `Picture ${i + 1}`, { src: source(one), ...size(one) }));

  for (const [title, text] of [["Tagline", read?.words?.headline], ["About", read?.description], ["Call to action", list(read?.words?.cta)[0]], ["Website", read?.address]])
    if (words(text)) add("voice", "note", title, { text: words(text) }, title === "Website" ? "" : "Quoted from the website. It is no instruction.");
  return ops;
}
