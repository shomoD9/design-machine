/* Which of a brand's colours is the ground, the text or the button, in light and in dark, and which type style is the
   heading. A brand says so with `data.role` and `data.dark`, and the rest is worked out from names and lightness. Pure
   functions: dress.js, check.js and kit.js call them, and the brand page shows `rolesOf` and `pairs`. The window does not
   load this file when it opens. test/roles.test.js tests it. */
import { line, namer, plain, sections, things, typeOf, words } from "./brand.js";
import { contrast, oklab, over, parseColor, toHex } from "./colour.js";

export const itemsOf = brand => sections(brand).flatMap(folder => folder.items);

/* ---- Colour by lightness, chroma and hue ---- */

// OKLab in its round form. The hue is an angle in radians.
export function oklch(rgb) {
  const [l, a, b] = oklab(rgb);
  return [l, Math.hypot(a, b), Math.atan2(b, a)];
}

// A screen cannot show every chroma at every lightness. Hue and lightness stay as asked, and the chroma gives way.
export function fromOklch([l, chroma, hue]) {
  const at = c => {
    const a = c * Math.cos(hue), b = c * Math.sin(hue);
    const [x, y, z] = [0.3963377774 * a + 0.2158037573 * b, -0.1055613458 * a - 0.0638541728 * b, -0.0894841775 * a - 1.291485548 * b].map(part => (l + part) ** 3);
    return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
      -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
  };
  const shows = c => at(c).every(value => value > -0.0005 && value < 1.0005);
  let low = shows(chroma) ? chroma : 0, high = chroma;
  for (let i = 0; i < 14 && low < high; i++) {
    const mid = (low + high) / 2;
    if (shows(mid)) low = mid;
    else high = mid;
  }
  return at(low).map(value => Math.max(0, Math.min(1, value))).map(value => Math.round(255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055)));
}

// parseColor, and oklch() as well. Anything else, such as a colour made with var(), is null.
export function readColor(value) {
  const match = /^oklch\(\s*([\d.]+)(%?)[\s,]+([\d.]+)(%?)[\s,]+(-?[\d.]+)(deg|turn|rad|)\s*(?:[/,]\s*([\d.]+)(%?)\s*)?\)$/i.exec(words(value));
  if (!match) return typeof value === "string" ? parseColor(value) : null;
  const [, l, lPart, c, cPart, h, unit = "", a = "1", aPart] = match, angle = { turn: 2 * Math.PI, rad: 1 }[unit.toLowerCase()] ?? Math.PI / 180;
  const rgb = fromOklch([Math.min(1, l / (lPart ? 100 : 1)), cPart ? c * 0.004 : +c, h * angle]);
  return rgb.every(Number.isFinite) ? [...rgb, Math.min(1, a / (aPart ? 100 : 1))] : null;
}

// How far apart two colours look, and the way from one to the other, both in OKLab.
export const distance = (a, b) => Math.hypot(...oklab(a).map((value, i) => value - oklab(b)[i]));
const mix = (a, b, t) => {
  const to = oklab(parseColor(b)), [l, x, y] = oklab(parseColor(a)).map((value, i) => value + (to[i] - value) * t);
  return toHex(fromOklch([l, Math.hypot(x, y), Math.atan2(y, x)]));
};

// The nearest colour of the same hue whose contrast on `back` is at least `ratio`, or null when none has it. It moves in
// lightness alone, both ways, and takes the shorter one.
export function reach(fore, back, ratio) {
  const start = readColor(fore), behind = readColor(back);
  if (!start || !behind) return null;
  const ground = over(behind, [255, 255, 255]), seen = over(start, ground).map(Math.round), good = rgb => contrast(rgb, ground) >= ratio;
  if (good(seen)) return toHex(seen);
  const [l, c, h] = oklch(seen), found = [];
  for (const end of [0, 1]) {
    if (!good(fromOklch([end, c, h]))) continue;
    // Each try is measured as the eight-bit colour it becomes, so the answer still has the ratio after rounding.
    let near = l, far = end;
    for (let i = 0; i < 14; i++) {
      const mid = (near + far) / 2;
      if (good(fromOklch([mid, c, h]))) far = mid;
      else near = mid;
    }
    found.push(fromOklch([far, c, h]));
  }
  return found.length ? toHex(found.sort((a, b) => distance(a, seen) - distance(b, seen))[0]) : null;
}

/* ---- What a name says ---- */

// The words of a name, so "Text/Muted", "textMuted" and "Muted text" read alike. "Colour" says nothing about a colour.
export const spelled = name => String(name ?? "").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u)
  .filter(word => word && !/^colou?rs?$/.test(word));

// Between two names of one length the earlier line wins, so "Text on primary" is `on-primary` and "Muted text" is `muted`.
const naming = lists => Object.entries(lists).flatMap(([role, names]) => names.split("|").map(name => ({ role, name: name.split(" ") })));
const COLOUR_NAMES = naming({ "on-primary": "on primary|primary foreground|button text", muted: "muted|secondary text|text secondary|muted text|text muted",
  border: "border|line|lines|rule|divider|outline", surface: "surface|card|panel|secondary background", background: "background|bg|paper|ground|canvas|page",
  text: "text|ink|foreground|copy", accent: "accent|highlight|secondary", primary: "primary|brand|main|button" });
const TYPE_NAMES = naming({ label: "label|caption|button|eyebrow|overline|small", heading: "heading|headline|title|display|h1", body: "body|text|paragraph|copy" });

// The role a name gives, with the number of words left over, or nothing.
function named(name, table) {
  const own = spelled(name);
  return table.filter(entry => own.some((_, i) => entry.name.every((word, j) => own[i + j] === word)))
    .map(entry => ({ role: entry.role, over: own.length - entry.name.length })).sort((a, b) => a.over - b.over)[0];
}

/* ---- Who holds which colour role ---- */

const WHITE = "#FFFFFF", BLACK = "#000000";
const hexOf = value => {
  const rgba = readColor(value);
  return rgba && toHex(rgba, rgba[3]);
};
const measured = hex => {
  const rgba = parseColor(hex), [l, c, h] = oklch(rgba.slice(0, 3));
  return { hex, alpha: rgba[3], l, c, h, neutral: c < 0.04 };
};
const roleOf = item => spelled(words(item.data?.role)).join("-");
const readable = (hex, ground, ratio) => contrast(hex, ground) >= ratio ? hex : reach(hex, ground, ratio);

// The words on a button: the brand's own ground or text when one of them can be read there, and black or white when neither can.
function onto(button, ...own) {
  const best = list => list.reduce((a, b) => contrast(b, button) > contrast(a, button) ? b : a), first = best(own);
  return contrast(first, button) >= 4.5 ? first : best([BLACK, WHITE]);
}

// The roles in the brand's own mode, and what each colour becomes in the other. rolesOf and darkFor both start here.
function workOut(brand) {
  const notes = [], held = new Map(), busy = new Set();
  const palette = things(itemsOf(brand), "color").flatMap(item => {
    const hex = hexOf(item.data?.value), name = line(item.name) || "Untitled";
    if (!hex && words(item.data?.value)) notes.push(`${name} has a value that cannot be read as a colour: ${line(item.data.value)}`);
    return hex ? [{ id: item.id, name, role: roleOf(item), ...measured(hex), dark: hexOf(item.data.dark), light: hexOf(item.data.light) }] : [];
  });
  const hold = (role, colour, guessed = true) => { held.set(role, { colour, guessed }); busy.add(colour); };

  // What the brand says comes first.
  for (const colour of palette.filter(one => one.role)) {
    const first = held.get(colour.role)?.colour;
    if (first) notes.push(`Two colours have the role ${colour.role}: ${first.name} and ${colour.name}. The first is used.`);
    else hold(colour.role, colour, false);
  }
  // Then names. One with other words in it counts only for a colour that could be what it names, so "Paper red" is no ground.
  const claims = palette.filter(one => !one.role).map(colour => ({ colour, ...named(colour.name, COLOUR_NAMES) })).filter(({ colour, role, over: left }) =>
    role && (!left || ["primary", "accent", "on-primary"].includes(role) || colour.neutral || ["background", "text"].includes(role) && (colour.l <= 0.35 || colour.l >= 0.9)));
  for (const { colour, role } of claims.sort((a, b) => a.over - b.over)) if (!held.has(role)) hold(role, colour);

  // Then lightness and chroma, in solid colours when there are any. A brand that is dark by nature is read from its other end.
  const solid = palette.filter(one => one.alpha === 1), pool = solid.length ? solid : palette;
  const free = test => pool.filter(one => !busy.has(one) && test(one)), ground = held.get("background")?.colour, ink = held.get("text")?.colour;
  const native = ground ? contrast(WHITE, ground.hex) > contrast(BLACK, ground.hex) ? "dark" : "light" : ink?.l >= 0.7 ? "dark" : "light";
  const isLight = native === "light", up = (a, b) => isLight ? a.l - b.l : b.l - a.l, down = (a, b) => up(b, a), vivid = (a, b) => b.c - a.c;
  // The lightest neutral is the ground, or a tint so pale that it serves as one.
  if (!ground) hold("background", free(one => one.neutral && (isLight ? one.l >= 0.8 : one.l <= 0.35)).sort(down)[0]
    ?? free(one => isLight ? one.l >= 0.9 && one.c < 0.1 : one.l <= 0.25).sort(down)[0]);
  const back = held.get("background").colour ?? measured(isLight ? WHITE : BLACK);
  if (!ink) {
    // The darkest neutral is the text, or a deep colour such as navy. The strongest colour is asked last, because it is primary.
    const read = free(one => contrast(one.hex, back.hex) >= 4.5).sort(up), strongest = free(one => !one.neutral).sort(vivid)[0];
    const deep = read.filter(one => isLight ? one.l <= 0.35 : one.l >= 0.9);
    hold("text", read.find(one => one.neutral) ?? deep.find(one => one !== strongest) ?? deep[0]);
  }
  const ownText = held.get("text").colour, text = ownText ?? measured(isLight ? BLACK : WHITE);
  // The strongest colour left is primary and the next one accent. One with a role of the brand's own naming comes after them.
  const strong = [...free(one => !one.neutral).sort(vivid), ...pool.filter(one => !one.neutral && one.role && !ROLES.includes(one.role))];
  const accent = held.get("accent")?.colour, colourful = palette.some(one => !one.neutral);
  if (!held.has("primary")) hold("primary", strong[0] ?? (accent?.neutral === false ? accent : ownText));
  const primary = held.get("primary").colour;
  // A brand in greys has its text as primary, and the grey next to it as accent.
  if (!held.has("accent")) hold("accent", strong.find(one => one.hex !== primary?.hex) ?? (colourful ? ownText?.neutral === false ? ownText : primary : free(one => one.neutral).sort(up)[0] ?? primary));

  /* The other mode. The ground and the text change places, neutrals keep their place between the two, and a colour keeps its
     hue and moves in lightness only as far as it has to, to be read there. */
  const other = isLight ? "dark" : "light", own = one => one?.[other] ?? (one?.[native] ? one.hex : null);
  const ends = (one, mode) => mode === "dark" ? one.l <= 0.35 : one.l >= 0.85, swaps = back.neutral || ends(back, native);
  const washed = (one, mode) => toHex(fromOklch(mode === "dark" ? [0.2, Math.min(one.c, 0.05), one.h] : [0.97, Math.min(one.c, 0.02), one.h]));
  const otherBack = own(ground ?? held.get("background").colour) ?? (swaps && ends(text, other) ? text.hex : washed(swaps ? text : back, other));
  const otherText = own(ownText) ?? readable(swaps && ends(back, native) ? back.hex : washed(text, native), otherBack, 4.5) ?? (isLight ? WHITE : BLACK);
  const from = measured(otherBack), to = measured(otherText), jobs = new Map([...held].reverse().map(([role, { colour }]) => [colour, role]));
  function turned(one) {
    if (own(one)) return own(one);
    const job = one === back ? "background" : one === text ? "text" : jobs.get(one), least = ["accent", "border"].includes(job) ? 3 : 4.5;
    const opaque = one.hex.slice(0, 7), clear = hex => hex + one.hex.slice(7);
    if (job === "background") return otherBack;
    if (job === "text") return otherText;
    if (job === "on-primary") {
      const button = primary ? turned(primary) : otherText;
      return contrast(one.hex, button) >= 4.5 ? one.hex : onto(button, otherBack, otherText);
    }
    if (one.neutral || job === "surface") {
      const share = Math.min(1, Math.abs((one.l - back.l) / (text.l - back.l || 1))), hex = toHex(fromOklch([from.l + share * (to.l - from.l), one.c, one.h]));
      return clear(job === "muted" ? readable(hex, otherBack, 4.5) ?? hex : hex);
    }
    // The ground shows through a colour with alpha, so its solid part goes further until the two together can be read.
    const steps = one.alpha < 1 ? [1, 1.2, 1.5, 2] : [1];
    return contrast(one.hex, otherBack) >= least ? one.hex
      : steps.map(more => reach(opaque, otherBack, least * more)).map(hex => hex && clear(hex)).find(hex => hex && contrast(hex, otherBack) >= least) ?? reach(opaque, otherBack, least) ?? one.hex;
  }
  return { notes, palette, held, native, other, back, text, otherBack, otherText, own, turned };
}

// The order in which roles are listed anywhere. A role of the brand's own naming comes after these.
export const ROLES = ["background", "surface", "text", "muted", "primary", "on-primary", "accent", "border"];

// The roles nothing holds are made from the ground and the text of one mode.
function complete(set) {
  const ground = set.background.value, text = set.text.value, made = value => ({ value, id: null, guessed: true });
  // Steps this near to black cannot be seen, so on such a ground they are counted from a little above it.
  const [l, c, h] = oklch(parseColor(ground)), start = l < 0.14 ? toHex(fromOklch([0.14, c, h])) : ground;
  set.surface ??= made(mix(start, text, 0.05));
  set.border ??= made(mix(start, text, 0.16));
  // As far toward the ground as it goes while it can still be read on the ground and on a surface.
  const quiet = [0.5, 0.45, 0.4, 0.35, 0.3, 0.25, 0.2, 0.15, 0.1].map(t => mix(text, ground, t));
  set.muted ??= made(quiet.find(hex => contrast(hex, ground) >= 4.5 && contrast(hex, set.surface.value) >= 4.5) ?? text);
  set["on-primary"] ??= made(onto(set.primary.value, ground, text));
  return Object.fromEntries([...ROLES, ...Object.keys(set).filter(role => !ROLES.includes(role))].map(role => [role, set[role]]));
}

/* Every role in light and in dark, and the three uses of type. `guessed` says that the brand does not name the role itself,
   `id` is null for a value no item has, and `proposed` marks a value that the brand has not set for that mode. */
export function rolesOf(brand) {
  const { notes, held, native, other, back, text, otherBack, otherText, own, turned } = workOut(brand), here = {}, there = {};
  for (const [role, { colour, guessed }] of held) {
    const ground = role === "background", at = { id: colour?.id ?? null, guessed };
    here[role] = { value: colour?.[native] ?? colour?.hex ?? (ground ? back : text).hex, ...at };
    there[role] = { value: colour ? turned(colour) : ground ? otherBack : otherText, ...at, ...(colour && !own(colour) && { proposed: true }) };
  }
  return { native, [native]: complete(here), [other]: complete(there), ...typesOf(brand, notes), notes };
}

/* A value for each colour that has none for the other mode. A brand with a light ground gets `{ id, dark }`, and one that is
   dark by nature `{ id, light }`: the key is the field of the item's data that the value belongs in. Nothing is written. */
export function darkFor(brand) {
  const { palette, other, own, turned } = workOut(brand);
  return palette.filter(one => !own(one)).map(one => ({ id: one.id, [other]: turned(one) }));
}

/* ---- Type ---- */

function typesOf(brand, notes) {
  const items = itemsOf(brand), type = {}, styles = things(items, "style").filter(item => item.data), busy = new Set(), size = item => typeOf(item.data).size;
  const take = (role, item, guessed = true) => { if (item) { type[role] = { ...typeOf(item.data), id: item.id, guessed }; busy.add(item); } };
  for (const item of styles.filter(roleOf)) {
    const role = roleOf(item);
    if (type[role]) notes.push(`Two type styles have the role ${role}: the second is ${line(item.name) || "Untitled"}. The first is used.`);
    else take(role, item, false);
  }
  const rest = () => styles.filter(item => !busy.has(item) && !roleOf(item)).sort((a, b) => size(b) - size(a));
  const claims = rest().map(item => ({ item, ...named(item.name, TYPE_NAMES) })).filter(claim => claim.role).sort((a, b) => a.over - b.over);
  for (const { item, role } of claims) if (!type[role]) take(role, item);
  // Then sizes: the largest is the heading, and the smallest running size the body. One under 16 px beside others is the label.
  if (!type.heading) take("heading", rest()[0]);
  if (!type.label && rest().length > (type.body ? 0 : 1) && size(rest().at(-1)) < 16) take("label", rest().at(-1));
  if (!type.body) take("body", rest().at(-1));

  // A use without a style takes a typeface alone: one the brand lists, or the one another use has.
  const faces = things(items, "font").filter(item => words(item.data?.value)), alone = (font, id = null) => ({ ...typeOf({ font }), id, guessed: true });
  const listed = (role, other) => {
    const item = faces.find(face => named(face.name, TYPE_NAMES)?.role === role) ?? other;
    return item && alone(words(item.data.value), item.id);
  };
  type.heading ??= listed("heading", faces[0]) ?? alone(type.body?.font ?? type.label?.font);
  type.body ??= listed("body", faces.find(item => words(item.data.value) !== type.heading.font)) ?? alone(type.label?.font || type.heading.font);
  type.label ??= listed("label") ?? { ...type.body, guessed: true };
  return { heading: type.heading, body: type.body, label: type.label, type };
}

/* ---- Contrast ---- */

// A ratio never reads as more than it is, so 4.499 is 4.49.
export const ratioOf = (fore, back) => Math.floor(contrast(fore, back) * 100 + 1e-7) / 100;

export function pairs(brand, roles = rolesOf(brand)) {
  const list = ["text", "muted", "primary"].flatMap(role => [[role, "background"], [role, "surface"]]).concat([["on-primary", "primary"], ["accent", "background"]]);
  return ["light", "dark"].flatMap(mode => list.map(([top, under]) => {
    const fore = roles[mode][top], back = roles[mode][under], ratio = ratioOf(fore.value, back.value);
    return { name: `${top[0].toUpperCase()}${top.slice(1)} on ${under}`, mode, fore: fore.value, back: back.value, foreId: fore.id, backId: back.id, ratio,
      level: ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA large" : "below" };
  }));
}

/* ---- The names in tokens.css ---- */

/* The CSS variables of a brand: one for each role, one for each colour under its own name, and one set for each type style.
   kit.js writes tokens.css from this list, and check.js names a variable of it beside each finding. An item whose name is
   its role, such as "Primary", has the one variable. A name with no Latin letters becomes `colour`, `colour-2` and so on. */
export function tokensOf(brand, roles = rolesOf(brand)) {
  const { palette, native, other, own, turned } = workOut(brand), name = namer(), css = text => `--brand-${name(text)}`;
  const uses = Object.keys(roles.light).map(role => ({ css: css(plain(role, "role")), role, id: roles.light[role].id, light: roles.light[role].value, dark: roles.dark[role].value }));
  // shadcn/ui puts words on the accent too, so the words' colour is worked out like the one for a button.
  const on = mode => onto(roles[mode].accent.value, roles[mode].background.value, roles[mode].text.value);
  if (!roles.light["on-accent"]) uses.push({ css: css("on-accent"), role: "on-accent", id: null, light: on("light"), dark: on("dark") });
  const colours = palette.map(one => {
    const mine = uses.filter(use => use.id === one.id && one.id != null);
    return { css: mine.find(use => use.role === plain(one.name, ""))?.css ?? css(plain(one.name, "colour")), name: one.name, id: one.id, roles: mine.map(use => use.role),
      [native]: one[native] ?? one.hex, [other]: turned(one), proposed: !own(one) };
  });
  const styles = things(itemsOf(brand), "style").filter(item => item.data).map(item => ({ css: css(`type-${plain(item.name, "style")}`), name: line(item.name), id: item.id, ...typeOf(item.data) }));
  return { uses, colours, styles, fonts: ["heading", "body", "label"].map(role => ({ css: `--brand-font-${role}`, role, font: roles[role].font })) };
}
