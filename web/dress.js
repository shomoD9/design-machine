/* Puts a brand on a page. A template says `@primary`, `@heading`, `@logo` or `{tagline}` where a value goes, and `dress`
   gives back an ordinary page in one brand's colours, type, logo and words. Pure functions: the brand page draws what comes
   out, and kit.js draws it into the exported folder. check.js uses `behind` to tell what a text lies on. The window does not
   load this file when it opens. test/dress.test.js tests it. */
import { bring, line, namer, things, words } from "./brand.js";
import { contrast, over, parseColor, toHex } from "./colour.js";
import { sizes } from "./fit.js";
import { KINDS } from "./kinds.js";
import { itemsOf, rolesOf, spelled } from "./roles.js";
import { bounds, boundsOf } from "./snap.js";
import { tidy } from "./words.js";

/* ---- The brand's logos, pictures and words ---- */

const shows = item => item.type === "image" ? words(item.data?.src) : item.type === "kind" ? words(item.data?.kind)
  : item.type === "group" ? item.data?.els?.length : item.type === "page" && item.data?.page?.els?.length;

// The section a brand starts with keeps its id when somebody renames it, and an agent's own brand can have the name alone.
// When no section answers to either, the names of the items are read.
function gathered(brand, id, section, own) {
  const kept = (brand?.folders ?? []).filter(folder => folder.id === id || section.test(line(folder.name))), found = itemsOf({ folders: kept }).filter(shows);
  return found.length ? found : itemsOf(brand).filter(item => shows(item) && spelled(item.name).some(word => own.test(word)));
}
export const logosOf = brand => gathered(brand, "logos", /^(logos?|wordmarks?|marks?)$/i, /^(logo|logotype|wordmark|monogram)$/);
const picturesOf = brand => gathered(brand, "pictures", /^(pictures?|photos?|photography|images?)$/i, /^(picture|photo|image)$/).filter(item => item.type === "image");

const says = item => `${line(item.name)} ${line(item.note)}`;
const ICON = /\b(icon|symbol|mark|monogram|avatar|small)\b/i;
export const iconOf = brand => {
  const logos = logosOf(brand);
  return logos.find(item => ICON.test(says(item))) ?? logos[0] ?? null;
};

// "White logo" and "On black" are reversed, and "On white" is not.
const REVERSED = /\b(reversed?|negative|inverted|inverse|on (dark|black)|dark (ground|background)s?|white(?! (ground|background|paper)))\b/i;
// A note mentions white for other reasons, as in "For Background, Surface and white", so there the word alone says nothing.
export const isReversed = item => REVERSED.test(String(item.name ?? "").replace(/\b(on|for) (a )?white\b/gi, "")) || REVERSED.test(String(item.note ?? "").replace(/\bwhite\b/gi, ""));

const SAYS = { tagline: /^(tagline|slogan|strapline|motto)$/, about: /^(about|description|overview|about us|summary)$/,
  cta: /^(call to action|cta|button|action)$/, site: /^(website|site|url|web)$/ };

// What the brand says about itself, from its notes. `about` is a paragraph, and the others are one line.
export function wordsOf(brand) {
  const notes = things(itemsOf(brand), "note"), said = { name: line(brand?.name) };
  for (const [key, name] of Object.entries(SAYS)) {
    const note = notes.find(item => name.test(spelled(item.name).join(" ")) && words(item.data?.text));
    const rows = String(note?.data.text ?? "").replace(/\r\n?/g, "\n").split("\n").filter(row => !/^\s*#{1,6}\s/.test(row)).join("\n").trim();
    said[key] = line(rows.split(key === "about" ? /\n\s*\n/ : "\n")[0].replace(/^\s*[-*•]\s+/, "").replace(/\*\*|`/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"));
  }
  said.site = said.site.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  return said;
}

// "The Artificer" is an A.
const firstLetter = name => [...name.replace(/^the\s+(?=\S)/i, "")][0]?.normalize() ?? "";

/* ---- What lies behind an element ---- */

// Effects that leave the inside of a shape in its own colour.
const KEEPS = ["shadow", "outline", "flip"];
const lying = ({ x, y, w, h, r }) => bounds({ x, y, w, h, r });

// Whether a shape reaches past every corner of a box. Both can be turned, so the corners are measured in the shape's own axes.
function covers(shape, box) {
  const turn = (x, y, degrees) => {
    const angle = (degrees ?? 0) * Math.PI / 180;
    return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
  };
  const { w, h, p } = shape, cx = box.x + box.w / 2 - shape.x - w / 2, cy = box.y + box.h / 2 - shape.y - h / 2, round = Math.min(p.radius ?? 0, w / 2, h / 2);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => {
    const [x, y] = turn(a * box.w / 2, b * box.h / 2, box.r), [u, v] = turn(cx + x, cy + y, -(shape.r ?? 0)).map(Math.abs);
    if (p.shape === "ellipse") return (u / (w / 2)) ** 2 + (v / (h / 2)) ** 2 <= 1;
    return u <= w / 2 + 0.5 && v <= h / 2 + 0.5 && Math.hypot(Math.max(0, u - w / 2 + round), Math.max(0, v - h / 2 + round)) <= round + 0.5;
  });
}

/* The one colour behind an element, as numbers, or null where there is no telling: over a picture, a gradient or a drawing,
   over the edge of a shape, or with a blend mode. Texts and lines behind it are not counted. */
export function behind(page, el, kinds = KINDS) {
  const box = lying(el), veils = [], at = page.els.indexOf(el);
  if (el.blend && el.blend !== "normal") return null;
  const settle = solid => veils.reduceRight((back, veil) => over(veil, back), solid.slice(0, 3));
  for (const under of page.els.slice(0, at < 0 ? undefined : at).reverse()) {
    const seen = lying(under);
    if (under.hide || under.o === 0 || ["text", "line"].includes(under.kind) || seen.x >= box.x + box.w || seen.x + seen.w <= box.x || seen.y >= box.y + box.h || seen.y + seen.h <= box.y) continue;
    const full = { ...under, p: { ...Object.fromEntries((kinds[under.kind]?.params ?? []).map(param => [param.id, param.value])), ...under.p } };
    if (under.kind !== "shape") return null;
    if (full.p.fill === "none") continue;
    const fill = parseColor(full.p.fill), plainly = !(under.fx ?? []).some(fx => fx.on !== false && (!KEEPS.includes(fx.kind) || fx.p?.only)) && (!under.blend || under.blend === "normal");
    if (!fill || !plainly || !["rect", "ellipse"].includes(full.p.shape) || !covers(full, el)) return null;
    const alpha = fill[3] * (under.o ?? 1);
    if (alpha >= 1) return settle(fill);
    veils.push([...fill.slice(0, 3), alpha]);
  }
  const ground = parseColor(page.bg);
  return ground && ground[3] === 1 ? settle(ground) : null;
}

/* ---- Dressing ---- */

const TOKEN = /^@([a-z][a-z0-9-]*)(?:\/(\d{1,3}))?$/, PICTURE = /^@(logo|logo-reversed|icon|picture)(?::(\d+))?$/, WORD = /\{(name|tagline|about|cta|site)(\?)?\}/g;
const defaults = kind => Object.fromEntries((kind?.params ?? []).map(param => [param.id, param.value]));

/* `page` is a page with tokens, and `mode` is light or dark, or else the brand's own. The answer is `{ page, kinds, missing }`:
   the page ready to draw, every kind it draws with, and the tokens the brand has nothing for, which got a stand-in. */
export function dress(page, brand, { mode, kinds = {} } = {}) {
  const roles = rolesOf(brand), set = roles[mode] ?? roles[roles.native], said = wordsOf(brand), missing = new Set();
  const have = { ...KINDS, ...kinds }, logos = logosOf(brand), pictures = picturesOf(brand), name = said.name, free = namer(), els = page.els ?? [];
  els.forEach(el => free(String(el.id)));
  const asks = token => els.some(el => Object.values(el.p ?? {}).includes(token)), icon = iconOf(brand);

  // On dark, a brand that is light by nature shows its logo for dark grounds. Without one, the logo stays on the light ground.
  const turned = mode === "dark" && roles.native === "light", main = turned && logos.find(isReversed) || logos[0], home = turned && main && !isReversed(main) ? roles.light : set;
  // The ground of the logo the page shows. A brand without one gets its main colour there, with its name on it.
  const shown = asks("@logo") ? main : asks("@icon") ? icon : asks("@logo-reversed") && logos.find(isReversed) || logos[0], stated = shown && (parseColor(shown.data.ground) ?? (shown.type === "page" && parseColor(shown.data.page.bg)));
  const logoGround = !shown ? set.primary.value : stated?.[3] ? toHex(stated, stated[3]) : home.background.value;

  const colour = value => {
    const [, role, share] = TOKEN.exec(value) ?? [], found = role === "logo-ground" ? logoGround : set[role]?.value;
    if (!found) return value;
    const rgba = parseColor(found);
    return share ? toHex(rgba, rgba[3] * Math.min(100, share) / 100) : found;
  };

  // The words in braces, with the marks moved along. A line that held nothing but words the brand has not got goes with them.
  // A button gets neutral words, since a name on it would say nothing, and anything else gets the name.
  function speak(text, marks) {
    const cuts = [];
    let out = "", from = 0, silent = false;
    for (const match of text.matchAll(WORD)) {
      const [whole, key, optional] = match, value = said[key] || (optional || key === "about" ? "" : key === "cta" ? "Read more" : name);
      if (!said[key]) missing.add(`{${key}}`);
      let end = match.index + whole.length;
      if (!value) {
        silent = true;
        if ((!match.index || text[match.index - 1] === "\n") && text[end] === "\n") end++;
      }
      out += text.slice(from, match.index);
      cuts.push([match.index, end, out.length, out.length + value.length]);
      out += value;
      from = end;
    }
    out += text.slice(from);
    const move = (at, last) => {
      const cut = cuts.findLast(([start]) => start <= at);
      return !cut ? at : at < cut[1] ? last && at > cut[0] ? cut[3] : cut[2] : at - cut[1] + cut[3];
    };
    return { text: silent ? out.trimEnd() : out, silent, marks: marks?.map(mark => ({ ...mark, from: move(mark.from), to: move(mark.to, true) })) };
  }

  // Every control of one element or effect. The kind says which control holds a colour, a typeface or words.
  function wear(p, kind) {
    const next = { ...p }, plain = defaults(kind), types = new Map((kind?.params ?? []).map(param => [param.id, param.type]));
    for (const [key, value] of Object.entries(p ?? {})) {
      const type = types.get(key), face = typeof value === "string" && (type === "font" || key === "font") && TOKEN.exec(value)?.[1], style = face && Object.hasOwn(roles.type, face) && roles.type[face];
      if (typeof value !== "string" || type === "text" || type === "image") continue;
      if (!style) { if (type !== "font") next[key] = colour(value); continue; }
      next[key] = style.font;
      // The brand's weight, tracking, capitals and slant come along, except where the element has set its own.
      for (const trait of ["weight", "track", "upper", "italic"]) if (types.has(trait) && (p[trait] ?? plain[trait]) === plain[trait]) next[trait] = style[trait];
    }
    if (Array.isArray(p?.marks)) next.marks = p.marks.map(mark => {
      const style = TOKEN.test(mark?.font) && roles.type[mark.font.slice(1)];
      return { ...mark, ...(style && { font: style.font, weight: mark.weight ?? style.weight, italic: mark.italic ?? style.italic }), ...(mark?.color && { color: colour(mark.color) }) };
    });
    return next;
  }

  const bg = colour(page.bg), placed = [];
  // The colour that reads on what is behind a stand-in. On the main colour that is the one the brand puts there.
  const reads = el => {
    const back = behind({ bg, els: [...placed, el] }, el, have);
    if (!back) return set.text.value;
    return toHex(back) === set.primary.value.slice(0, 7) ? set["on-primary"].value : [set.text.value, set.background.value].sort((a, b) => contrast(b, back) - contrast(a, back))[0];
  };
  const side = (at, low, high) => at < 0.34 ? low : at > 0.66 ? high : "center";
  const standIn = (el, text) => {
    const { font, weight, track, upper, italic } = roles.heading, { px = 0.5, py = 0.5 } = el.p;
    return { ...el, kind: "text", p: { ...defaults(have.text), text, font, weight, track, upper, italic, fit: true, size: Math.max(6, Math.round(el.h)), lead: 1,
      align: side(px, "left", "right"), valign: side(py, "top", "bottom").replace("center", "middle"), color: reads(el) } };
  };

  // A drawn logo becomes elements of the page, scaled to the box with its proportions kept, and grouped so that they move as one.
  function place(item, el) {
    const { ops, item: own } = bring(item, brand, { kinds: have }), { data } = own;
    for (const { kind } of ops) have[kind.id] = kind;
    const drawn = own.type === "page" ? data.page : own.type === "group" ? data : { w: 400, h: 400, els: [{ id: "mark", kind: data.kind, name: line(own.name), x: 0, y: 0, w: 400, h: 400, p: data.p }] };
    const box = drawn.w > 0 && drawn.h > 0 ? { x: 0, y: 0, w: drawn.w, h: drawn.h } : boundsOf(drawn.els), f = Math.min(el.w / (box.w || 1), el.h / (box.h || 1));
    const left = (el.w - box.w * f) * (el.p.px ?? 0.5) - el.w / 2, top = (el.h - box.h * f) * (el.p.py ?? 0.5) - el.h / 2, turn = (el.r ?? 0) * Math.PI / 180;
    return drawn.els.map(part => {
      const full = { ...part, p: { ...defaults(have[part.kind]), ...part.p } }, w = part.w * f, h = part.h * f;
      const x = left + (part.x - box.x) * f + w / 2, y = top + (part.y - box.y) * f + h / 2;
      for (const [key, value] of Object.entries(sizes(full, f))) full.p[key.slice(2)] = value;
      return { ...full, id: free(`${el.id}-${part.id}`), x: el.x + el.w / 2 + x * Math.cos(turn) - y * Math.sin(turn) - w / 2, y: el.y + el.h / 2 + x * Math.sin(turn) + y * Math.cos(turn) - h / 2, w, h,
        r: (part.r ?? 0) + (el.r ?? 0), o: (part.o ?? 1) * (el.o ?? 1), blend: el.blend && el.blend !== "normal" ? el.blend : part.blend ?? "normal",
        hide: !!(part.hide || el.hide), lock: !!el.lock, group: el.group ?? el.id, fx: [...part.fx ?? [], ...el.fx ?? []].map((fx, i) => ({ ...fx, id: `${fx.id ?? "fx"}-${i}` })) };
    });
  }

  // The logo made for dark grounds by its name or note, or else the one that stands out most from what is behind it.
  function reversed(el) {
    const back = behind({ bg, els: [...placed, el] }, el, have), named = logos.find(isReversed);
    if (named || !back) return named ?? logos[0];
    // A drawing shows its colour itself. A file is known by the ground it was made for.
    const ink = item => {
      const part = [...item.data.els ?? item.data.page?.els ?? []].sort((a, b) => b.w * b.h - a.w * a.h)[0], ground = parseColor(item.data.ground);
      return parseColor(part?.p?.fill ?? part?.p?.color ?? part?.p?.ink) ?? (ground && (contrast("#FFFFFF", ground) > contrast("#000000", ground) ? "#FFFFFF" : "#000000"));
    };
    return logos.map(item => ({ item, by: contrast(ink(item), back) ?? 0 })).reduce((a, b) => b.by > a.by ? b : a, { item: logos[0], by: 0 }).item;
  }

  function picture(el, token) {
    const [, what, nth = 1] = token;
    if (what === "picture") {
      const found = pictures[nth - 1] ?? pictures[(nth - 1) % (pictures.length || 1)];
      if (!pictures[nth - 1]) missing.add(token[0]);
      if (found) return [{ ...el, p: { ...el.p, src: found.data.src } }];
      // Without any picture the place it would have is one plain shape in the main colour.
      const { mask = "none", radius = 0 } = el.p;
      return [{ ...el, kind: "shape", p: { ...defaults(have.shape), shape: mask === "none" ? "rect" : mask, radius, fill: set.primary.value } }];
    }
    const item = what === "icon" ? icon : what === "logo" ? main : reversed(el);
    if (!item) missing.add(token[0]);
    if (item) return item.type === "image" ? [{ ...el, p: { ...el.p, src: item.data.src, fit: "contain" } }] : place(item, el);
    const text = what === "icon" ? firstLetter(name) : name;
    return text ? [standIn(el, text)] : [];
  }

  for (const el of els) {
    const kind = have[el.kind], dressed = { ...el, p: wear(el.p, kind), fx: (el.fx ?? []).map(fx => ({ ...fx, p: wear(fx.p, have[fx.kind]) })) };
    let left = false;
    for (const param of kind?.params ?? []) {
      const value = dressed.p[param.id];
      if (param.type !== "text" || typeof value !== "string" || value.search(WORD) < 0) continue;
      const { text, silent, marks } = speak(value, param.id === "text" ? dressed.p.marks : undefined);
      dressed.p[param.id] = text;
      if (marks) dressed.p.marks = tidy(marks, text);
      left ||= silent && !text.trim();
    }
    const token = PICTURE.exec(dressed.p.src);
    if (!left) placed.push(...token ? picture(dressed, token) : [dressed]);
  }
  const used = new Set(placed.flatMap(el => [el.kind, ...el.fx.map(fx => fx.kind)]));
  return { page: { ...page, bg, els: placed }, kinds: Object.fromEntries([...used].filter(id => Object.hasOwn(have, id)).map(id => [id, have[id]])), missing: [...missing] };
}
