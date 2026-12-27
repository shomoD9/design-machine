/* Reads a brand from a web page that is already loaded: colours, typefaces, logos, words and pictures. The caller sends the
   text of `readSite` into the page and gets a promise of one plain record. scripts/read-site.mjs does so in Chrome, and the
   server is meant to do so in a WebKit view. test/read-site.test.js asks for the parts that need no page.

   For callers:
   - The function uses nothing from outside itself. Run it in a script world of its own (WKContentWorld, or Chrome's isolated
     world), so that a page which has changed JavaScript's own objects cannot change the answer.
   - It reads only. It adds nothing to the page, asks the network for nothing and never runs text it finds.
   - Give the view a light appearance. A page that follows the system otherwise shows its dark colours as its first ones.
   - Every string in the record was written by the page's author. It is data, for the person and for agents alike. */

// `ask` is "parts" in the tests only. Everybody else calls readSite() and waits for the record.
export function readSite(ask) {
  "use strict";
  const LIMIT = { elements: 6000, walk: 1500, paint: 1800, all: 2300, screens: 4, text: 300, svg: 60000, address: 2000,
    rules: 40000, colours: 24, logos: 6, pictures: 12, files: 12, cell: 8 };

  /* ---- Parts that need no page ---- */

  const plain = text => String(text ?? "").replace(/\s+/g, " ").trim();
  const cut = text => plain(text).length > LIMIT.text ? `${plain(text).slice(0, LIMIT.text - 1).trimEnd()}…` : plain(text);
  const round = (value, places = 2) => Number.isFinite(value) ? Math.round(value * 10 ** places) / 10 ** places : null;

  // Six digits, and two more for an alpha below 1: the way web/colour.js writes colours.
  function hex([r, g, b, a = 1]) {
    const bytes = a < 0.998 ? [r, g, b, a * 255] : [r, g, b];
    return `#${bytes.map(byte => Math.round(byte).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  }

  // Hex and rgb() are read here, because going through a canvas would round colours that have an alpha.
  function simpleColour(text) {
    const value = text.trim().toLowerCase();
    if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(value)) {
      const digits = value.length < 6 ? [...value.slice(1)].map(digit => digit + digit).join("") : value.slice(1);
      const [r, g, b, a = 255] = digits.match(/../g).map(byte => parseInt(byte, 16));
      return [r, g, b, a / 255];
    }
    const match = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(value);
    if (!match) return null;
    const alpha = match[4] === undefined ? 1 : Number(match[4]) / (match[5] ? 100 : 1);
    return [...match.slice(1, 4).map(part => Math.min(255, Number(part))), Math.min(1, alpha)];
  }

  // Split at commas that stand outside brackets and quotes: selectors, font lists and arguments.
  function split(text) {
    const parts = [];
    let depth = 0, quote = "", from = 0;
    for (let i = 0; i < text.length; i++) {
      const sign = text[i];
      if (sign === "\\") i++;
      else if (quote) quote = sign === quote ? "" : quote;
      else if (sign === '"' || sign === "'") quote = sign;
      else if (sign === "(" || sign === "[") depth++;
      else if (sign === ")" || sign === "]") depth--;
      else if (sign === "," && depth === 0) { parts.push(text.slice(from, i).trim()); from = i + 1; }
    }
    parts.push(text.slice(from).trim());
    return parts.filter(Boolean);
  }

  // Every word or function in a value that may be a colour. A gradient's directions are among them and fail to convert later.
  const colourWords = text => text.replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/gi, " ")
    .match(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|(?<![\w#.-])[a-z][a-z-]*(?![\w(-])/gi) ?? [];

  // Put values in the place of var(). `look` gives the text behind a name, or an empty text when there is none.
  function fill(text, look, depth = 0) {
    if (depth > 12) return "";
    let out = "", rest = text;
    for (let at = rest.search(/var\(/i); at >= 0; at = rest.search(/var\(/i)) {
      let end = at + 4;
      for (let open = 1; end < rest.length && open; end++) open += rest[end] === "(" ? 1 : rest[end] === ")" ? -1 : 0;
      const inside = rest.slice(at + 4, end - 1), comma = inside.indexOf(",");
      const name = (comma < 0 ? inside : inside.slice(0, comma)).trim(), other = comma < 0 ? "" : inside.slice(comma + 1).trim();
      out += rest.slice(0, at) + fill(plain(look(name)) || other, look, depth + 1);
      rest = rest.slice(end);
    }
    return plain(out + rest);
  }

  // Names that build tools make up: `__Inter_a1b2c3` and `__Inter_Fallback_a1b2c3` from Next.js, "Inter Fallback" from others.
  function familyName(text) {
    // Safari calls the typeface it uses when a page names none "-webkit-standard".
    const raw = text.trim().replace(/^(["'])(.*)\1$/, "$2").replace(/\\(.)/g, "$1").replace(/^-webkit-standard$/, "Times");
    const made = /^__(.+?)_[0-9a-f]{6}$/i.exec(raw);
    const name = (made ? made[1].replace(/_/g, " ") : raw).trim();
    return { raw, name: name.replace(/[ _-]fallback$/i, ""), stand: /[ _-]fallback(?:$|[ :_-])/i.test(name), made: !!made };
  }

  const SYSTEM = /^(?:system-ui|-apple-system|blinkmacsystemfont|ui-sans-serif)$/i;
  const GENERIC = /^(?:ui-serif|ui-monospace|ui-rounded|sans-serif|serif|monospace|cursive|fantasy|math|emoji|fangsong)$/i;

  // The families that an address of Google Fonts asks for, in both forms of that address.
  function googleFamilies(address) {
    try {
      const url = new URL(address);
      return url.host !== "fonts.googleapis.com" ? []
        : url.searchParams.getAll("family").flatMap(value => value.split("|")).map(one => one.split(":")[0].trim()).filter(Boolean);
    } catch { return []; }
  }

  // The first file of an @font-face rule that this century's browsers can use. Files inside the style sheet have no address.
  function fontFile(source, base) {
    const files = split(source).map(part => /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/i.exec(part)).filter(Boolean)
      .map(match => match[1] ?? match[2] ?? match[3]).filter(file => file && !/^data:/i.test(file) && !/\.(?:eot|svg)(?:[?#]|$)/i.test(file));
    return files.length ? absolute(files[0], base) : "";
  }

  function absolute(address, base) {
    // An empty address would resolve to the page itself.
    if (!plain(address)) return "";
    try {
      const url = new URL(address, base);
      return /^(?:https?|file):$/.test(url.protocol) && url.href.length <= LIMIT.address ? url.href : "";
    } catch { return ""; }
  }

  // The domain without `www` and ending. Two short last parts, as in example.co.uk, are one ending.
  function siteName(host) {
    const name = host.toLowerCase(), labels = name.replace(/^www\./, "").split(".");
    if (labels.length < 2 || /^[\d.]+$|:/.test(name)) return name;
    return labels.at(labels.length > 2 && labels.at(-1).length === 2 && labels.at(-2).length <= 3 ? -3 : -2);
  }

  // "/", "/en", "/en-gb/", "/index.html" and "/home" on the same site are its home page.
  function isHome(href, base) {
    if (!href || /^\s*#/.test(href)) return false;
    try {
      const to = new URL(href, base), here = new URL(base);
      return to.host.replace(/^www\./, "") === here.host.replace(/^www\./, "")
        && /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/?)?(?:(?:index|home)(?:\.\w+)?\/?)?$/i.test(to.pathname);
    } catch { return false; }
  }

  // An address without what only says how large the picture is, so that one picture in several sizes counts once.
  function pictureKey(address) {
    try {
      const url = new URL(address), query = [...url.searchParams].filter(([key]) => !/^(?:w|h|q|width|height|quality|dpr)$/i.test(key));
      return `${url.host}${url.pathname.replace(/[-_@]?\d+(?:x\d*|px|w)(?![a-z0-9])/gi, "")}?${query.join("&")}`.toLowerCase();
    } catch { return address; }
  }

  // Layers that ask for consent, by their own names. "cookie" alone would catch a bakery.
  const asksConsent = names => /cookie[-_ ]?(?:banner|bar|consent|notice|message|popup|dialog|modal)|consent|gdpr/i.test(names);

  /* A rule for dark pages names the state on an ancestor: `.dark .card`, `[data-theme="dark"]`. The page is not in that state
     while it is read, so the name is replaced by something that every element matches. Null when a selector names no such state. */
  function darkSelector(selector) {
    const state = /\.(?:dark|theme-dark|dark-theme|dark-mode)(?![\w\\-])|\[[\w-]+=\s*["']?dark["']?\s*\]/gi;
    // `:not(.dark)` means the light page.
    const parts = split(selector).filter(part => part.search(state) >= 0 && !/:not\([^()]*dark/i.test(part)).map(part => part.replace(state, ":where(*)"));
    return parts.length ? parts.join(", ") : null;
  }

  // Compare two places in the order of painting. A shorter key that begins the longer one is painted first.
  function lower(a, b) {
    for (let i = 0; i < a.length && i < b.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
  }

  if (ask === "parts") {
    return { cut, hex, simpleColour, split, colourWords, fill, familyName, googleFamilies, fontFile, siteName, isHome, pictureKey,
      asksConsent, darkSelector, lower };
  }

  // The one that comes up most, by what `key` says of each. Equal ones keep their order.
  function commonest(list, key, weight = () => 1) {
    const sums = new Map();
    for (const one of list) {
      const sum = sums.get(key(one)) ?? { one, count: 0 };
      sum.count += weight(one);
      sums.set(key(one), sum);
    }
    return [...sums.values()].sort((a, b) => b.count - a.count)[0]?.one;
  }

  /* ---- The page ---- */

  const started = performance.now();
  const late = limit => performance.now() - started > limit;
  const notes = [], note = text => { if (!notes.includes(text)) notes.push(text); };
  const record = { address: location.href, name: "", title: "", description: "", lang: "", scheme: "light", colours: [],
    darkColours: [], fonts: [], logos: [], pictures: [], words: { headline: "", sub: "", cta: [], nav: [] }, radius: null, notes };

  // One part that fails must not take the others with it: a page can hold anything.
  function part(name, work, other) {
    try { return work(); } catch (error) {
      note(`${name} could not be read: ${cut(error?.message ?? error)}`);
      return other;
    }
  }

  const root = document.documentElement, body = document.body, base = document.baseURI;
  const wide = innerWidth, high = innerHeight;
  // Places are counted from the top of the page, wherever it has been scrolled to.
  const deep = Math.min(LIMIT.screens * high, Math.max(high, root.scrollHeight));
  const whole = { x0: 0, y0: 0, x1: wide, y1: deep };
  const area = box => Math.max(0, box.x1 - box.x0) * Math.max(0, box.y1 - box.y0);
  const common = (a, b) => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
  const place = rect => ({ x0: rect.left + scrollX, y0: rect.top + scrollY, x1: rect.right + scrollX, y1: rect.bottom + scrollY });
  const namesOf = el => `${el.id ?? ""} ${el.getAttribute("class") ?? ""} ${el.getAttribute("aria-label") ?? ""}`;
  const meta = name => plain(document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute("content"));

  /* ---- Colours ---- */

  let pen = null;
  const converted = new Map();

  // Any CSS colour as red, green, blue and alpha, or null. A canvas that never joins the page does what is not plain rgb.
  function colour(text) {
    if (!text) return null;
    if (!converted.has(text)) converted.set(text, simpleColour(text) ?? painted(text));
    return converted.get(text);
  }

  function painted(text) {
    if (/^(?:currentcolor|inherit|initial|unset|revert|revert-layer|none|auto)$/i.test(text) || /var\(/i.test(text)) return null;
    // A pixel keeps eight bits of colour times alpha, so the alpha is taken off first and put back after.
    const alpha = /\/\s*([\d.]+)(%?)\s*\)$/.exec(text);
    const solid = alpha ? `${text.slice(0, alpha.index)})` : text;
    pen ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    // A canvas ignores what is not a colour and keeps the one before. Two different ones before tell the cases apart.
    const taken = ["#010203", "#030201"].map(before => { pen.fillStyle = before; pen.fillStyle = solid; return pen.fillStyle; });
    if (taken[0] !== taken[1]) return null;
    pen.clearRect(0, 0, 1, 1);
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return [r, g, b, alpha ? Math.min(1, Number(alpha[1]) / (alpha[2] ? 100 : 1)) : a / 255];
  }

  const coloursIn = text => colourWords(text).map(colour).filter(found => found && found[3] > 0);

  /* ---- Walking the page ---- */

  const layers = [], paints = [], texts = [], heads = [], paragraphs = [], buttons = [], links = [], marks = [], images = [], backdrops = [];
  let looked = 0, hiddenHead = null, drawn = 0, begin = 0;

  const HEADER = "header, [role=banner]", NAV = "nav, [role=navigation]";
  const headerNames = names => /(?:^|[-_\s])(?:header|masthead|nav-?bar)(?:[-_\s]|$)/i.test(names);
  const holdsPage = el => el.querySelector("main, [role=main]") || (el.textContent ?? "").length > (body.textContent ?? "").length / 2;

  // Fixed and sticky layers lie over the page: cookie banners, chat bubbles, bars that sell something. Two of them are the
  // page itself: its header, and a shell that holds everything.
  function isLayer(el, style, box, names) {
    if (el === body || el === root) return false;
    const consent = asksConsent(names), floats = /fixed|sticky/.test(style.position);
    if (consent && (floats || el.querySelector("button, a, input")) && !el.querySelector("main, [role=main]")) return true;
    if (!floats) return false;
    // A header that sticks can still stand under something else that the page begins with.
    const isTop = Math.min(box.y0 - scrollY, box.y0 - begin) <= high * 0.3 && box.y1 - box.y0 <= high * 0.45;
    if (isTop && (el.closest(HEADER) || (box.x1 - box.x0 >= wide * 0.4 && (el.matches(NAV) || headerNames(names) || el.querySelector(`${HEADER}, ${NAV}`))))) return false;
    return !holdsPage(el);
  }

  // A button by its tag, or a link that is drawn like one: a small box with a ground or a line of its own.
  function isButton(el, style, box) {
    const w = box.x1 - box.x0, h = box.y1 - box.y0;
    // A card as large as a poster can be a button to a program. Its ground is not the colour of a button.
    if (el.matches("button, [role=button], input[type=submit], input[type=button]")) return h <= 120;
    if (el.localName !== "a") return false;
    if (h < 20 || h > 90 || w < 30 || w > 460 || style.display === "inline" || parseFloat(style.paddingLeft) < 6) return false;
    if (plain(el.textContent).length > 40 || !plain(el.textContent)) return false;
    return (colour(style.backgroundColor)?.[3] ?? 0) > 0 || style.backgroundImage !== "none"
      || (parseFloat(style.borderTopWidth) > 0 && parseFloat(style.borderLeftWidth) > 0 && style.borderTopStyle !== "none")
      || /(?:^|[-_\s])(?:btn|button|cta)(?:[-_\s]|$)/i.test(namesOf(el));
  }

  // The words a person sees. `innerText` would write them in capitals where only the style sheet does, and an element hidden
  // from sight would join in.
  function say(el) {
    if (el.localName === "input") return cut(el.value);
    let out = "", steps = 0;
    const read = node => {
      if (node.nodeType === 3) out += node.data;
      if (node.nodeType !== 1 || ++steps > 400 || out.length > 2 * LIMIT.text || /^(?:script|style|template|svg)$/.test(node.localName)) return;
      const style = getComputedStyle(node), gap = /^(?:inline|contents)/.test(style.display) && node.localName !== "br" ? "" : " ";
      // Words of one pixel are there for screen readers and often repeat what is seen.
      if (style.display === "none" || style.visibility === "hidden" || (style.position === "absolute" && node.offsetWidth <= 1)) return;
      out += gap;
      node.childNodes.forEach(read);
      out += gap;
    };
    read(el);
    return cut(out);
  }

  const span = document.createRange();

  // One text node: where its letters stand, and the look they have.
  function readText(node, el, style, state) {
    span.selectNodeContents(node);
    const boxes = [...span.getClientRects()].slice(0, 200).map(rect => common(place(rect), state.clip)).filter(box => area(box) > 0);
    if (!boxes.length) return;
    const seen = boxes.reduce((all, box) => ({ x0: Math.min(all.x0, box.x0), y0: Math.min(all.y0, box.y0), x1: Math.max(all.x1, box.x1), y1: Math.max(all.y1, box.y1) }));
    const size = boxes.reduce((sum, box) => sum + area(box), 0), ink = colour(style.webkitTextFillColor || style.color);
    texts.push({ el, style, seen, order: looked, state, chars: plain(node.data).length });
    // Words filled with a picture or a gradient take their colours from the background, which is read with the box.
    if (ink && ink[3] > 0) paints.push({ key: [...state.key, 3], seen, size: size * 0.2, cover: 0, use: state.link && !state.button ? "link" : "text", el, inks: [ink] });
  }

  function readBox(el, style, box, state) {
    const seen = common(box, state.clip), size = area(seen);
    // A box cut to the shape of an icon shows less of its colour than its size says, and how much less is not known.
    if (!size || !/^(?:none)?$/.test(style.maskImage ?? style.webkitMaskImage ?? "")) return;
    const ground = colour(style.backgroundColor), image = style.backgroundImage;
    const onText = /text/.test(style.webkitBackgroundClip || style.backgroundClip || ""), use = onText ? "text" : state.button === el ? "button" : "background";
    const add = (level, inks, cover) => paints.push({ key: [...state.key, level], seen, size: onText ? size * 0.2 : size,
      cover: onText ? 0 : cover * state.opacity, use, el, inks, through: state.opacity });
    if (ground?.[3] > 0) add(0, [ground], ground[3]);
    if (image && image !== "none") {
      const stops = [...new Set(coloursIn(image).map(hex))].map(simpleColour);
      if (stops.length) add(1, stops, stops.reduce((sum, stop) => sum + stop[3], 0) / stops.length);
      const file = /url\(\s*"?([^")]+)"?\s*\)/i.exec(image)?.[1];
      if (file) {
        // It lies under a gradient of the same box. A small one that is repeated or stands in a corner leaves the ground in sight.
        if (/cover|100%/.test(style.backgroundSize)) paints.push({ key: [...state.key, 0.5], seen, size, cover: 1, picture: true, inks: [] });
        // One file that holds many drawings shows the right one only in its place.
        const sheet = /sprite/i.test(file) || /-\d/.test(style.backgroundPosition);
        if (!sheet) backdrops.push({ el, file, box, state, order: looked });
      }
    }
    readBorder(el, style, box, seen, state);
  }

  function readBorder(el, style, box, seen, state) {
    for (const side of ["Top", "Right", "Bottom", "Left"]) {
      const width = /none|hidden/.test(style[`border${side}Style`]) ? 0 : parseFloat(style[`border${side}Width`]);
      const ink = width && colour(style[`border${side}Color`]), size = width * (/Top|Bottom/.test(side) ? box.x1 - box.x0 : box.y1 - box.y0);
      if (ink?.[3] > 0) paints.push({ key: [...state.key, 2], seen, size: Math.min(size, area(seen)), cover: 0, use: "border", el, inks: [ink] });
    }
  }

  // Where an element stands in the order of painting: z-index, positioned elements over plain ones, then the document's order.
  // `path` is the stacking context it is in, `flow` the place of ordinary content there.
  function stacked(style, state, order) {
    const own = style.zIndex !== "auto", positioned = style.position !== "static";
    const context = own || /fixed|sticky/.test(style.position) || Number(style.opacity) < 1 || (style.transform && style.transform !== "none");
    if (context) {
      const path = [...state.path, own ? Number(style.zIndex) || 0 : 0, order];
      return { path, flow: [...path, 0, -1], key: [...path, -Infinity] };
    }
    const flow = positioned ? [...state.path, 0, order] : state.flow;
    return { path: state.path, flow, key: [...flow, order] };
  }

  const childrenOf = el => el.shadowRoot ? el.shadowRoot.childNodes
    : el.localName === "slot" && el.assignedNodes().length ? el.assignedNodes() : el.childNodes;

  // Look at one element and answer with the state for what is inside it, or null when nothing inside is to be read.
  function visit(el, state) {
    const style = getComputedStyle(el);
    if (style.display === "none") return null;
    const box = place(el.getBoundingClientRect()), w = box.x1 - box.x0, h = box.y1 - box.y0, names = namesOf(el);
    if (isLayer(el, style, box, names)) {
      layers.push(el);
      // A banner in the flow of the page pushes the header down, so the top is counted from under it.
      if (!/fixed|sticky|absolute/.test(style.position) && box.y0 <= begin + 10) begin = Math.max(begin, box.y1);
      return null;
    }
    // What begins under the fourth screen is left alone, and so is everything in it.
    if (box.y0 >= deep && w && h) return null;
    const next = { ...state, ...stacked(style, state, looked), opacity: state.opacity * Number(style.opacity) };
    const shown = style.visibility === "visible", head = el.localName === "h1";
    // A box of one pixel that hides what is in it keeps words for screen readers.
    const unseen = next.opacity < 0.05 || (w <= 1 && h <= 1 && /hidden|clip/.test(style.overflowX));
    if (head && (unseen || box.x1 <= 0)) hiddenHead ??= el;
    if (unseen) return null;
    if (!state.header && box.y0 < begin + 250 && h < 400 && (el.matches(HEADER) || headerNames(names)) && el !== body) next.header = el;
    if (!state.nav && el.matches(NAV)) next.nav = el;
    if (el.localName === "a" && el.hasAttribute("href")) next.link = el;
    if (!state.button && shown && isButton(el, style, box)) next.button = el;

    if (shown && el === body && colour(getComputedStyle(root).backgroundColor)?.[3] > 0) readBox(el, style, box, next);
    if (shown && el !== body) {
      const before = paints.length;
      readBox(el, style, box, next);
      const seen = common(box, state.clip), size = area(seen);
      if (next.button === el && size) {
        buttons.push({ el, style, box, order: looked, state: next, drawn: paints.slice(before).some(({ use }) => use === "button" || use === "border") });
      }
      if (next.link === el && size) links.push({ el, box, order: looked, state: next });
      if (head && size) heads.push({ el, box, order: looked });
      if (el.localName === "p" && size) paragraphs.push({ el, box, order: looked, state: next });
      if (/^(?:img|video|iframe|embed|object)$/.test(el.localName) && size) {
        // The colours behind a picture cannot be seen, and those in it belong to the picture.
        if (el.localName !== "img" || el.naturalWidth > 1) paints.push({ key: [...next.key, 1], seen, size, cover: next.opacity, picture: true, inks: [] });
        if (el.localName === "img") { images.push([el, looked]); marks.push({ el, box, state: next }); }
      }
      if (el.localName === "svg" && size) marks.push({ el, box, state: next });
      if (el.localName === "canvas") drawn += size;
    }
    // A drawing counts as one element. Its parts are read only when it is a logo.
    if (/^(?:svg|img|video|iframe|embed|object|canvas|select|textarea|script|style|noscript|template)$/.test(el.localName)) return null;
    if (el !== body && el !== root && /hidden|clip|auto|scroll/.test(style.overflowX + style.overflowY)) {
      next.clip = common(state.clip, box);
      if (!area(next.clip)) return null;
    }
    if (shown) {
      for (const node of childrenOf(el)) if (node.nodeType === 3 && /\S/.test(node.data)) readText(node, el, style, next);
    }
    return next;
  }

  function walk() {
    const start = { path: [], flow: [0, -1], key: [], opacity: 1, clip: whole };
    // Kept as a list, because a page nested thousands deep would overrun the stack of calls. The last one is looked at next.
    const waiting = [[body, start]];
    while (waiting.length) {
      if (looked >= LIMIT.elements) { note(`Only the first ${LIMIT.elements} elements were looked at.`); break; }
      if (looked % 32 === 0 && late(LIMIT.walk)) { note(`The page is slow to read: only its first ${looked} elements were looked at.`); break; }
      const [el, state] = waiting.pop();
      looked++;
      const next = visit(el, state);
      if (!next) continue;
      const inside = childrenOf(el);
      for (let i = inside.length - 1; i >= 0; i--) {
        // No more can be looked at than the limit, so a list of a hundred thousand rows is not queued whole.
        if (inside[i].nodeType === 1 && (inside.length <= LIMIT.elements || i < LIMIT.elements)) waiting.push([inside[i], next]);
      }
    }
  }

  /* What is seen of each colour. The four screens are a grid. From the front to the back, each box takes what the boxes over
     it have left in its cells. The page's own ground gets the rest. */
  function weigh() {
    const cell = Math.max(LIMIT.cell, wide / 240), across = Math.ceil(wide / cell), down = Math.ceil(deep / cell);
    const open = new Float32Array(across * down).fill(1), found = new Map();
    const add = (ink, size, use, el) => {
      if (!(size > 0)) return;
      const value = hex(ink), one = found.get(value) ?? { value, ink, size: 0, uses: new Map() };
      const by = one.uses.get(use) ?? { size: 0, most: 0, el };
      one.size += size;
      by.size += size;
      // The largest place stands for the rest when the dark value is looked up.
      if (size > by.most) Object.assign(by, { most: size, el });
      one.uses.set(use, by);
      found.set(value, one);
    };
    paints.sort((a, b) => lower(a.key, b.key));
    for (let i = paints.length - 1; i >= 0; i--) {
      if (i % 64 === 0 && late(LIMIT.paint)) { note("The page is slow to read: the shares of its colours are not exact."); break; }
      const { seen, size, cover, inks, use, el, through = 1 } = paints[i];
      const x0 = Math.min(across - 1, Math.round(seen.x0 / cell)), y0 = Math.min(down - 1, Math.round(seen.y0 / cell));
      const x1 = Math.min(across, Math.round(seen.x1 / cell)), y1 = Math.min(down, Math.round(seen.y1 / cell));
      let sum = 0, count = 0;
      for (let y = y0; y < Math.max(y1, y0 + 1); y++) for (let x = x0; x < Math.max(x1, x0 + 1); x++) {
        const at = y * across + x;
        sum += open[at];
        count++;
        // Something smaller than a cell is counted and hides nothing.
        if (cover && y < y1 && x < x1) open[at] *= 1 - Math.min(1, cover);
      }
      const part = size * sum / count / Math.max(1, inks.length);
      // A colour that is there and covered still counts for nothing, which `add` leaves out.
      inks.forEach(ink => add(ink, part * ink[3] * through, use, el));
    }
    const { ink, el, assumed } = pageGround(), rest = open.reduce((sum, left) => sum + left, 0) / open.length;
    if (assumed && rest > 0.01) note("The page states no ground and asks for a dark one. Browsers differ in it, and #121212 is Chrome's.");
    add(ink, rest * wide * deep, "background", el);
    return found;
  }

  // The root's colour, else the body's, fills the window behind everything. When the root has one, the body's is that of a box
  // like any other. Without either the browser paints its own.
  function pageGround() {
    for (const el of [root, body]) {
      const ink = colour(getComputedStyle(el).backgroundColor);
      if (ink?.[3] > 0) return { ink, el };
    }
    const scheme = getComputedStyle(root).colorScheme;
    if (/dark/.test(scheme) && (!/light/.test(scheme) || matchMedia("(prefers-color-scheme: dark)").matches)) {
      return { ink: [18, 18, 18, 1], el: body, assumed: true };
    }
    return { ink: [255, 255, 255, 1], el: body };
  }

  const USES = ["background", "text", "button", "link", "border"];

  function listColours(found) {
    const total = [...found.values()].reduce((sum, one) => sum + one.size, 0) || 1;
    // What rounds to nothing is left out, unless a button or a link has it.
    const all = [...found.values()].filter(one => one.size / total >= 0.00005 || one.uses.has("button") || one.uses.has("link")).sort((a, b) => b.size - a.size);
    // A long page can hold a hundred greys. Those of buttons and links stay, however small they are.
    const marked = all.filter(one => one.uses.has("button") || one.uses.has("link")).slice(0, LIMIT.colours / 2);
    const kept = new Set([...marked, ...all].slice(0, LIMIT.colours));
    if (all.length > kept.size) note(`${all.length - kept.size} colours with the smallest shares were left out.`);
    return all.filter(one => kept.has(one)).map(one => ({ ...one, share: one.size / total }));
  }

  const shareOf = value => round(value, 4);
  const usesOf = uses => USES.filter(use => uses.has(use));
  const over = (ink, ground) => [0, 1, 2].map(i => ink[i] * ink[3] + ground[i] * (1 - ink[3])).concat(1);
  const isDark = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.5;

  /* ---- Style sheets: typefaces and dark values ---- */

  const faces = [], rules = [], darkRules = [], shut = new Set(), googles = new Set();
  let counted = 0, darkBlock = false;

  function readRules(list, from, dark, parent) {
    for (const rule of list) {
      if (++counted > LIMIT.rules || (counted % 256 === 0 && late(LIMIT.all - 300))) { note("Only a part of the style sheets was read."); return; }
      if (rule.styleSheet !== undefined) {
        googleFamilies(rule.href ?? "").forEach(name => googles.add(name.toLowerCase()));
        if (rule.styleSheet) readSheet(rule.styleSheet, dark);
      } else if (rule.type === 5) {
        const get = name => rule.style.getPropertyValue(name);
        faces.push({ raw: familyName(get("font-family")).raw.toLowerCase(), file: fontFile(get("src"), from) });
      } else if (rule.selectorText !== undefined || (rule.style && parent)) {
        const own = rule.selectorText, inside = own && parent ? own.includes("&") ? own.replaceAll("&", `:is(${parent})`) : `:is(${parent}) ${own}` : own ?? parent;
        const night = darkSelector(inside);
        if (rule.style?.length) (dark || night ? darkRules : rules).push({ selector: night ?? inside, own: night && inside, style: rule.style });
        if (rule.cssRules?.length) readRules(rule.cssRules, from, dark, inside);
      } else if (rule.cssRules) {
        const media = rule.media?.mediaText ?? "", night = /prefers-color-scheme:\s*dark/i.test(media);
        // Rules for paper, for phones or for browsers that lack something say nothing about what is on this screen.
        if (media && !night && !matchMedia(media).matches) continue;
        if (rule.type === 12 && !CSS.supports(rule.conditionText)) continue;
        if (night) darkBlock = true;
        readRules(rule.cssRules, from, dark || night, parent);
      }
    }
  }

  function readSheet(sheet, dark) {
    if (sheet.disabled) return;
    const media = sheet.media?.mediaText ?? "", night = /prefers-color-scheme:\s*dark/i.test(media);
    if (media && !night && !matchMedia(media).matches) return;
    let list = null;
    try { list = sheet.cssRules; } catch { /* Said below: the browser keeps rules from another origin to itself. */ }
    if (!list) { if (sheet.href) shut.add(new URL(sheet.href).host); return; }
    if (night) darkBlock = true;
    readRules(list, sheet.href || base, dark || night, "");
  }

  function readSheets() {
    for (const link of document.querySelectorAll("link[href*='fonts.googleapis.com']")) googleFamilies(link.href).forEach(name => googles.add(name.toLowerCase()));
    for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])]) part("A style sheet", () => readSheet(sheet, false));
    if (shut.size) note(`Style sheets from another origin could not be read: ${[...shut].slice(0, 6).join(", ")}. Dark colours and font files in them are missing here.`);
  }

  const matches = (el, selector) => { try { return el.matches(selector); } catch { return false; } };
  const GROUND = ["background-color", "background", "background-image"];
  const PROPERTIES = { background: GROUND, button: GROUND, text: ["color"], link: ["color"], border: ["border-color", "border-top-color", "border-bottom-color", "border", "border-top", "border-bottom"] };

  /* The value that the same place takes on the dark page. The page cannot be switched, so the rule that gives an element its
     colour is found and read again with the dark variables. A rule is the right one when it gives the colour that is on
     screen now. Nothing is said about colours whose rule is not found. */
  function readDark(list) {
    const collect = from => {
      const values = new Map();
      for (const { selector, style } of from) {
        const names = [...style].filter(name => name.startsWith("--"));
        if (names.length && (matches(root, selector) || matches(body, selector))) names.forEach(name => values.set(name, plain(style.getPropertyValue(name))));
      }
      return values;
    };
    const darkVars = collect(darkRules);
    if (!darkRules.length) return [];
    if ((darkBlock && matchMedia("(prefers-color-scheme: dark)").matches) || darkRules.some(({ own }) => own && (matches(root, own) || matches(body, own)))) {
      note("The page was read in its dark look, so its first colours are the dark ones and the light ones are missing.");
      return [];
    }
    const lightVars = collect(rules);
    // Only the rules that state a colour of this kind. A large site has thousands of others.
    const stating = from => { const kept = {}; return use => kept[use] ??= from.filter(({ style }) => PROPERTIES[use].some(name => style.getPropertyValue(name))); };
    const day = stating(rules), night = stating(darkRules);
    const light = el => name => getComputedStyle(el).getPropertyValue(name);
    const dark = el => name => darkVars.get(name) ?? (/var\(/i.test(lightVars.get(name) ?? "") ? lightVars.get(name) : light(el)(name));
    const read = (style, use, look) => PROPERTIES[use].map(name => coloursIn(fill(style.getPropertyValue(name), look))).find(inks => inks.length) ?? [];
    const answer = [];
    for (const { value, share, uses } of list) for (const [use, by] of uses) {
      if (late(LIMIT.all - 150)) { note("Only a part of the dark colours was read."); return answer; }
      let ink = null;
      for (let el = by.el; el && !ink; el = el.parentElement) {
        // A gradient has several colours, and the same place in it has the dark one.
        const at = style => read(style, use, light(el)).findIndex(one => hex(one) === value);
        const rule = at(el.style) >= 0 ? el : day(use).findLast(one => matches(el, one.selector) && at(one.style) >= 0);
        const instead = night(use).findLast(one => matches(el, one.selector)) ?? rule;
        if (instead) ink = read(instead.style, use, dark(el))[rule ? at(rule.style) : 0];
        // Words take their colour from the nearest element above that states one. Nothing else is handed down.
        else if (!/text|link/.test(use) || !el.parentElement || light(el)("color") !== light(el.parentElement)("color")) break;
      }
      if (!ink?.[3]) continue;
      const size = share * by.size / [...uses.values()].reduce((sum, one) => sum + one.size, 0);
      const known = answer.find(one => one.value === hex(ink) && one.light === value);
      if (known) { known.share += size; known.uses.add(use); } else answer.push({ value: hex(ink), share: size, uses: new Set([use]), light: value });
    }
    return answer.sort((a, b) => b.share - a.share);
  }

  /* ---- Typefaces ---- */

  function readFonts() {
    const loaded = new Map(), fetched = performance.getEntriesByType("resource").map(entry => entry.name), seenFamilies = new Map();
    for (const face of document.fonts) {
      const raw = familyName(face.family).raw.toLowerCase();
      loaded.set(raw, loaded.get(raw) === "loaded" ? "loaded" : face.status);
    }
    // A name that is installed gives letters of other widths than the fallback does. Measured on a canvas, never on the page.
    const measure = document.createElement("canvas").getContext("2d");
    const width = list => { measure.font = `72px ${list}`; return measure.measureText("mmmiiiWQ@&gl10").width; };
    const installed = raw => ["monospace", "serif"].some(other => Math.abs(width(`${JSON.stringify(raw)}, ${other}`) - width(other)) > 0.01);

    function familyOf(stack) {
      if (seenFamilies.has(stack)) return seenFamilies.get(stack);
      let answer = null;
      const missing = [];
      for (const { raw, name, stand, made } of split(stack).map(familyName)) {
        const state = loaded.get(raw.toLowerCase());
        // Stand-ins made from Arial fill the time until the real file is there. They are not the brand's.
        if (stand) continue;
        if (SYSTEM.test(raw) || GENERIC.test(raw)) answer = { family: SYSTEM.test(raw) ? "system-ui" : raw.toLowerCase(), google: false, files: [] };
        else if (state === "loaded" || (state === undefined && installed(raw))) {
          const own = [...new Set(faces.filter(face => face.raw === raw.toLowerCase() && face.file).map(face => face.file))];
          const google = googles.has(name.toLowerCase()) || own.some(file => file.startsWith("https://fonts.gstatic.com/"));
          // The files this page needed come first: one family can have a file for each weight and script.
          answer = { family: name, google: state === "loaded" && google, files: own.sort((a, b) => fetched.includes(b) - fetched.includes(a)).slice(0, LIMIT.files) };
          if (made && /^[a-z]/.test(name)) note(`"${name}" is a name from the site's code. The typeface's own name is not on the page.`);
        } else { missing.push(name); continue; }
        break;
      }
      if (missing.length) note(`${[...new Set(missing)].join(", ")} ${missing.length > 1 ? "are" : "is"} named before ${answer?.family ?? "the browser's own typeface"} and not loaded here.`);
      answer ??= { family: "serif", google: false, files: [] };
      seenFamilies.set(stack, answer);
      return answer;
    }

    function look(role, { style }) {
      const size = parseFloat(style.fontSize) || 16, { family, google, files } = familyOf(style.fontFamily);
      // "normal" is up to the typeface: no number is stated then.
      const lead = parseFloat(style.lineHeight), track = parseFloat(style.letterSpacing) || 0;
      return { family, stack: cut(style.fontFamily), role, size: round(size), weight: Number(style.fontWeight) || 400, lead: round(lead / size, 3),
        track: round(track / size, 4), upper: style.textTransform === "uppercase", italic: /italic|oblique/.test(style.fontStyle), google, files };
    }

    // The look that most letters have. By area, large words in cards would win.
    const most = list => commonest(list, ({ style }) => [style.fontFamily, style.fontSize, style.fontWeight, style.fontStyle, style.lineHeight, style.textTransform].join(), ({ chars }) => chars);
    const heading = ({ el }) => el.closest("h1, h2, h3, h4, h5, h6, [role=heading]"), larger = (a, b) => parseFloat(b.style.fontSize) - parseFloat(a.style.fontSize);
    const words = texts.filter(({ state }) => !state.button && !state.nav && !state.header), plainer = words.filter(text => !heading(text));
    const running = most(plainer.filter(({ state }) => !state.link)) ?? most(plainer) ?? most(texts.filter(text => !text.state.button && !heading(text)));
    const first = heads.find(({ el }) => texts.some(text => el.contains(text.el)));
    let large = first ? most(texts.filter(text => first.el.contains(text.el))) : words.filter(heading).sort(larger)[0];
    if (!large) {
      // Many pages set their headings in plain boxes. The largest text is taken for one, and the notes say so.
      large = words.filter(({ style }) => parseFloat(style.fontSize) >= 1.3 * parseFloat(running?.style.fontSize)).sort(larger)[0];
      if (large) note("The page marks no visible heading. The heading's typeface is that of its largest text.");
    }
    const labels = texts.filter(({ state }) => state.button), label = most(labels.filter(({ state }) => buttons.some(({ el, drawn }) => drawn && el === state.button))) ?? most(labels);
    return [["heading", large], ["body", running], ["button", label]].filter(([, text]) => text).map(([role, text]) => look(role, text));
  }

  /* ---- Logos ---- */

  const SVG = "http://www.w3.org/2000/svg";
  const SHAPES = /^(?:path|rect|circle|ellipse|line|polyline|polygon|text|tspan)$/;
  const HOLDERS = /^(?:svg|g|a|symbol|defs|clipPath|mask|pattern|linearGradient|radialGradient|stop|filter|fe[A-Z]\w+|marker)$/;
  const HANDED = ["fill-rule", "clip-rule", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset",
    "font-family", "font-size", "font-weight", "font-style", "letter-spacing", "text-anchor"];

  /* An inline drawing as a file of its own. It is built anew in a document that is never shown, from the parts a drawing is
     made of, so scripts, handlers and links have no way in. The outermost element gets every value that is handed down, and
     an element inside gets one when it does not have it from the element above. */
  function alone(svg) {
    const inert = document.implementation.createHTMLDocument(""), needed = new Set(), given = new Set();
    const handed = svg.querySelector("text") ? HANDED : HANDED.slice(0, 8);
    let top = svg, parts = 0, shapes = 0, dimmed = false, lost = "";
    const named = id => svg.getRootNode().getElementById?.(id) ?? document.getElementById(id);
    const link = el => el.getAttribute("href") ?? el.getAttribute("xlink:href") ?? "";
    // A pointer to a gradient or a mask. Browsers write it with quotes, and some with the page's address.
    const pointer = text => { const id = /url\([^#)]*#([^"')]+)/i.exec(text ?? "")?.[1]; if (id) needed.add(id); return id ? `url(#${id})` : ""; };

    // An attribute's value without anything that could fetch a file. CSS reads URL(, image-set( and escaped letters as well.
    const kept = value => /url\(/i.test(value) ? pointer(value) : /\\|\/\/|\b(?:image(?:-set)?|src)\(/i.test(value) ? "" : value;

    function dress(el, to, place) {
      const style = getComputedStyle(el), above = el === top ? null : getComputedStyle(el.parentElement);
      const written = name => el.style.getPropertyValue(name) || el.getAttribute(name) || "";
      const has = name => !above || written(name) || style.getPropertyValue(name) !== above.getPropertyValue(name);
      // What <use> points to takes currentColor and variables from the place where it is used.
      const value = name => place && /var\(|currentcolor/i.test(written(name)) ? fill(written(name), place.look).replace(/currentcolor/gi, place.ink) : style.getPropertyValue(name);
      for (const name of handed) if (has(name) && !(el === svg && /^(?:nonzero|1px|butt|miter|4|none|0px)$/.test(value(name)))) to.setAttribute(name, value(name));
      for (const name of ["fill", "stroke"]) {
        if (!has(name) && !has(`${name}-opacity`)) continue;
        const ink = colour(value(name));
        to.setAttribute(name, pointer(value(name)) || (ink ? hex(ink.slice(0, 3)) : "none"));
        // Not every program reads an alpha inside a colour, so it goes into the opacity beside it. That is handed down as well.
        const alpha = round((ink?.[3] ?? 1) * Number(style.getPropertyValue(`${name}-opacity`)), 3);
        dimmed ||= alpha < 1;
        if (dimmed) to.setAttribute(`${name}-opacity`, alpha);
      }
      if (el === svg) return;
      // These belong to one part alone and are not handed down.
      if (Number(style.opacity) < 1) to.setAttribute("opacity", style.opacity);
      for (const name of ["clip-path", "mask", "filter"]) { const ref = pointer(style.getPropertyValue(name)); if (ref) to.setAttribute(name, ref); }
      if (!el.hasAttribute("transform") && /^matrix\(/.test(style.transform)) {
        const [x, y] = style.transformOrigin.split(" ").map(parseFloat);
        to.setAttribute("transform", `translate(${x} ${y}) ${style.transform} translate(${-x} ${-y})`);
      }
    }

    // `place` is where a <use> stands when `el` is part of what it points to.
    function copy(el, place) {
      if (++parts > 2000) throw new Error("it has too many parts");
      const name = el.localName, style = getComputedStyle(el), shape = SHAPES.test(name);
      if (name === "use") return copyUse(el, place);
      if (name === "image") lost = "a picture";
      if (!shape && !HOLDERS.test(name)) return null;
      if ((shape || /^(?:svg|g|a)$/.test(name)) && style.display === "none" || (shape && style.visibility === "hidden")) return null;
      // Symbols are drawn where they are used, and a copy stands there by then.
      if (name === "symbol" && place?.target !== el) return null;
      const to = inert.createElementNS(SVG, name === "a" ? "g" : name === "symbol" ? "svg" : name);
      for (const { name: key, value } of el.attributes) {
        if (!/^on|^xml|href$|:|^(?:data-.*|aria-.*|style|class|role|tabindex)$/i.test(key) && !handed.includes(key) && kept(value)) to.setAttribute(key, kept(value));
      }
      if (el.id) given.add(el.id);
      if (name !== "a" && link(el).startsWith("#")) { needed.add(link(el).slice(1)); to.setAttribute("href", link(el)); }
      if (name === "stop") {
        const ink = colour(style.stopColor) ?? [0, 0, 0, 1];
        to.setAttribute("stop-color", hex(ink.slice(0, 3)));
        if (ink[3] * Number(style.stopOpacity) < 1) to.setAttribute("stop-opacity", round(ink[3] * Number(style.stopOpacity), 3));
      } else if (!/Gradient$|^filter$|^fe/.test(name)) dress(el, to, place);
      shapes += shape;
      for (const node of el.childNodes) {
        const inside = node.nodeType === 1 ? copy(node, place) : node.nodeType === 3 && /^t/.test(name) ? inert.createTextNode(node.data) : null;
        if (inside) to.append(inside);
      }
      return to;
    }

    function copyUse(use, place) {
      const what = link(use).startsWith("#") && named(link(use).slice(1));
      if (!what) { lost = "a drawing from another file"; return null; }
      // A drawing that uses itself would never end.
      for (let at = place; at; at = at.outer) if (at.target === what) return null;
      const to = inert.createElementNS(SVG, "g"), get = name => use.getAttribute(name), here = getComputedStyle(use);
      dress(use, to, place);
      if (get("transform")) to.setAttribute("transform", get("transform"));
      if (get("x") || get("y")) to.setAttribute("transform", `${to.getAttribute("transform") ?? ""} translate(${parseFloat(get("x")) || 0} ${parseFloat(get("y")) || 0})`.trim());
      const ink = place && here.color === getComputedStyle(use.parentElement).color ? place.ink : here.color;
      const inside = copy(what, { target: what, outer: place, ink, look: place?.look ?? (name => here.getPropertyValue(name)) });
      if (!inside) return null;
      if (/^(?:symbol|svg)$/.test(what.localName)) for (const side of ["width", "height"]) inside.setAttribute(side, get(side) ?? what.getAttribute(side) ?? "100%");
      to.append(inside);
      return to;
    }

    const out = copy(svg, null), rect = svg.getBoundingClientRect();
    if (!out || !shapes) return { text: "", lost };
    // Gradients and masks may stand in another drawing on the page, and can point to further ones. The set grows meanwhile.
    for (const id of needed) {
      top = given.has(id) ? null : named(id);
      const what = top && copy(top, null);
      if (what) out.prepend(inert.createElementNS(SVG, "defs")), out.firstChild.append(what);
    }
    if (!out.hasAttribute("viewBox")) out.setAttribute("viewBox", `0 0 ${round(svg.width.baseVal.value || rect.width)} ${round(svg.height.baseVal.value || rect.height)}`);
    out.setAttribute("width", round(rect.width));
    out.setAttribute("height", round(rect.height));
    return { text: new XMLSerializer().serializeToString(out), lost };
  }

  // What lies behind a place, as one solid colour. Null when it is a picture, whose colours are not known.
  function groundAt(el, box, key) {
    const x = (box.x0 + box.x1) / 2, y = (box.y0 + box.y1) / 2;
    let ground = pageGround().ink;
    if (!key || y >= deep) {
      // The footer is mostly under the fourth screen, where nothing was painted. The elements around it tell the ground.
      for (let at = el.parentElement; at; at = at.parentElement) {
        const style = getComputedStyle(at), ink = colour(style.backgroundColor);
        if (/url\(/.test(style.backgroundImage)) return null;
        if (ink?.[3] === 1) return hex(ink);
      }
      return hex(ground);
    }
    for (const { cover, key: own, seen, picture, inks } of paints) {
      if (!cover || lower(own, key) >= 0 || seen.x0 > x || seen.x1 < x || seen.y0 > y || seen.y1 < y) continue;
      ground = picture ? null : ground || inks[0][3] === 1 ? over(inks[0], ground ?? inks[0]) : null;
    }
    return ground && hex(ground);
  }

  // Whether the element, or a box around it that holds little else, calls itself a logo.
  function saysLogo(el) {
    let text = `${(el.getAttribute("src") ?? "").slice(0, 300)} ${el.getAttribute("alt")} ${el.querySelector("title")?.textContent}`;
    for (let at = el, i = 0; at && i < 4 && (!i || at.querySelectorAll("svg, img").length <= 3); at = at.parentElement, i++) text += ` ${namesOf(at)}`;
    return /logo|wordmark/i.test(text);
  }

  function logoFrom({ el, box, state, file }, where) {
    const w = box.x1 - box.x0, h = box.y1 - box.y0, ground = groundAt(el, box, state?.key);
    if (el.localName === "svg") {
      const { text, lost } = alone(el);
      if (lost) note(`A logo in the ${where} takes in ${lost}, which is missing here.`);
      if (!text) return null;
      if (text.length > LIMIT.svg) { note(`A logo in the ${where} was left out: its SVG has ${Math.round(text.length / 1000)} KB.`); return null; }
      return { src: null, w: round(w), h: round(h), type: "svg", where, svg: text, ground };
    }
    const address = file ?? (el.currentSrc || el.src || "");
    // A picture written into the page is its own address. One from another place needs one that fits the record.
    const src = /^data:image\//i.test(address) && address.length <= LIMIT.svg ? address : absolute(address, base);
    if (!src) { if (address) note(`A logo in the ${where} was left out: its picture has no address that could be used.`); return null; }
    return { src, w: el.naturalWidth || round(w), h: el.naturalHeight || round(h), type: "img", where, svg: null, ground };
  }

  function readLogos(name) {
    const fits = ({ box }) => { const w = box.x1 - box.x0, h = box.y1 - box.y0; return w >= 12 && h >= 12 && h <= 300 && !(w > wide * 0.6 && h > 200); };
    const best = (list, count, where) => list.filter(fits).map(one => {
      const link = one.el.closest("a[href]"), home = !!link && isHome(link.getAttribute("href"), base), says = saysLogo(one.el);
      const called = !!name && `${one.el.getAttribute("alt")} ${one.el.getAttribute("aria-label")} ${link?.getAttribute("aria-label")}`.toLowerCase().includes(name.toLowerCase());
      // A footer also holds the marks of licences, shops and partners, so there the word "logo" alone is not enough.
      return { ...one, score: home || called || (says && where === "header") ? home * 2 + says * 2 + called + (one.el.localName === "svg") * 0.5 : 0 };
    }).filter(({ score }) => score).sort((a, b) => b.score - a.score || area(b.box) - area(a.box)).slice(0, count).map(one => part("A logo", () => logoFrom(one, where)));
    const written = backdrops.map(one => ({ ...one, file: absolute(one.file, base) }));
    const top = best([...marks, ...written].filter(({ state, box }) => state.header || box.y0 < begin + 250), 2, "header");
    const low = [...document.querySelectorAll("footer, [role=contentinfo]")].slice(-3).flatMap(footer => [...footer.querySelectorAll("svg, img")].slice(0, 40))
      .filter(el => !layers.some(layer => layer.contains(el))).map(el => ({ el, box: place(el.getBoundingClientRect()), state: marks.find(mark => mark.el === el)?.state }));
    const bottom = best(low, 1, "footer");
    // The largest first, and a drawing before all, because it has every size.
    const icons = [...document.querySelectorAll("link[rel*=icon][href]")].map(link => {
      const size = Math.max(0, ...(link.getAttribute("sizes") ?? "").split(/\s+/).map(one => parseInt(one, 10) || 0)), drawing = /svg/i.test(link.type + link.href);
      return { rel: link.rel, src: absolute(link.href, base), size: size || null, rank: drawing ? 1e6 : size };
    }).filter(({ src }) => src).sort((a, b) => b.rank - a.rank);
    const head = [icons.find(({ rel }) => !/apple|mask/i.test(rel)), icons.find(({ rel }) => /apple/i.test(rel))].filter(Boolean)
      .map(({ src, size }) => ({ src, w: size, h: size, type: "icon", where: "head", svg: null, ground: null }));
    const shared = absolute(meta("og:image") || meta("og:image:url"), base);
    if (shared) head.push({ src: shared, w: Number(meta("og:image:width")) || null, h: Number(meta("og:image:height")) || null, type: "og", where: "head", svg: null, ground: null });

    const all = [...top, ...bottom, ...head].filter(Boolean);
    return all.filter((logo, i) => all.findIndex(one => logo.src ? one.src === logo.src : one.svg === logo.svg) === i).slice(0, LIMIT.logos);
  }

  /* ---- Pictures ---- */

  function readPictures(logos) {
    const taken = new Set(logos.filter(logo => logo.type === "img").map(logo => pictureKey(logo.src))), found = new Map();
    let boxed = 0;
    const add = (address, w, h, alt, order, guessed) => {
      const src = absolute(address, base), key = pictureKey(src);
      // A pixel that counts visitors is one pixel wide, or stretched from one.
      if (!src || w < 300 || h < 40 || taken.has(key) || (found.get(key)?.w ?? 0) >= w) return;
      found.set(key, { src, w: Math.round(w), h: Math.round(h), alt: cut(alt), order: found.get(key)?.order ?? order, guessed });
    };
    // Pictures under the fourth screen come after those that were met on the way.
    const all = new Map([...[...document.images].slice(0, 600).map((img, i) => [img, LIMIT.elements + i]), ...images]);
    for (const [img, order] of all) {
      if (late(LIMIT.all - 100)) { note("Only a part of the pictures was read."); break; }
      if (layers.some(layer => layer.contains(img))) continue;
      const rect = img.getBoundingClientRect(), address = img.currentSrc || img.src;
      if (!rect.width || !rect.height || getComputedStyle(img).visibility === "hidden") continue;
      if (img.naturalWidth) add(address, img.naturalWidth, img.naturalHeight, img.alt, order, false);
      else add(address, rect.width, rect.height, img.alt, order, true);
    }
    for (const { el, file, box, order } of backdrops) add(file, box.x1 - box.x0, box.y1 - box.y0, el.getAttribute("aria-label") ?? "", order, true);
    const list = [...found.values()].sort((a, b) => a.order - b.order).slice(0, LIMIT.pictures).map(({ order, guessed, ...picture }) => { boxed += guessed; return picture; });
    if (found.size > list.length) note(`${found.size - list.length} pictures further down were left out.`);
    if (boxed) note(`Pictures whose size is only that of the box they stand in, because they fill a background or had not loaded: ${boxed}.`);
    return list;
  }

  /* ---- Words ---- */

  function readName() {
    const direct = meta("og:site_name") || meta("application-name") || meta("apple-mobile-web-app-title");
    if (direct) return cut(direct);
    const wanted = /Organization$|Business$|^(?:WebSite|Brand|Store)$/;
    for (const script of [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0, 10)) {
      if (script.textContent.length > 200000) continue;
      try {
        const data = JSON.parse(script.textContent), things = [data].flat().flatMap(one => [one, ...[one?.["@graph"] ?? []].flat()]);
        const named = things.find(one => [one?.["@type"]].flat().some(type => wanted.test(type)) && typeof one.name === "string" && plain(one.name));
        if (named) return cut(named.name);
      } catch { /* Many pages hold broken JSON. The next one may be whole. */ }
    }
    note("The page does not say its name. The one here comes from its address.");
    return siteName(location.hostname) || cut(document.title);
  }

  function readWords() {
    const after = (first, one) => one.order > first.order && one.box.y0 >= first.box.y0 - 5 && one.box.y0 - first.box.y1 < high / 4;
    let first = heads.find(({ el }) => say(el)), headline = first ? say(first.el) : "";
    if (!first) {
      const large = texts.filter(({ seen, chars, state }) => seen.y0 < high && chars > 1 && !state.button && !state.nav && !state.header)
        .sort((a, b) => parseFloat(b.style.fontSize) - parseFloat(a.style.fontSize))[0];
      const hidden = cut(hiddenHead?.textContent);
      note(hidden ? "The page's h1 is hidden from sight. The headline is its text."
        : large ? "The page has no h1. The headline is the largest text on its first screen." : "No headline was found.");
      if (large) first = { el: large.el, box: large.seen, order: large.order };
      headline = hidden || (large ? say(large.el) : "");
    }
    // A paragraph under the headline, else any longer text there, which many pages put in a plain box.
    const under = first && [...paragraphs, ...texts.map(text => ({ ...text, box: text.seen }))].find(one => after(first, one) && !first.el.contains(one.el)
      && !one.state.button && !one.state.nav && !one.state.link && say(one.el).length >= 15 && !headline.includes(say(one.el)));

    // Buttons that open a menu, a list or a search belong to the page's workings.
    const works = el => el.matches("[aria-expanded], [aria-haspopup], [aria-pressed], [role=tab]") || el.closest("[role=search], [role=tablist]");
    const fits = (text, most) => text.length > 1 && text.length <= most && !/^(?:search|menu|more|close)$/i.test(text);
    const asks = buttons.filter(({ el, drawn }) => drawn && fits(say(el), 40) && !works(el)).sort((a, b) => !!a.state.header - !!b.state.header);
    const items = [...links, ...buttons.filter(({ el }) => el.localName !== "a")].sort((a, b) => a.order - b.order)
      .filter(({ el }) => fits(say(el), 30) && !asks.some(ask => ask.el === el) && !el.closest("[role=search]") && !(el.querySelector("svg, img") && isHome(el.getAttribute("href"), base)));
    const inNav = items.filter(({ state, box }) => state.nav && box.y0 < high), inBoth = inNav.filter(({ state }) => state.header);
    const nav = [inBoth, inNav, items.filter(({ state }) => state.header)].find(list => list.length > 1) ?? inNav;
    const texted = (list, count) => [...new Set(list.map(({ el }) => say(el)))].slice(0, count);
    return { headline, sub: under ? say(under.el) : "", cta: texted(asks, 3), nav: texted(nav, 8) };
  }

  // The corner that the most buttons have, as the style sheet states it: 9999 is a pill. Round buttons that hold only an arrow
  // are common beside others, so only those with words count, and those of the page come before those of its header.
  function readRadius() {
    const corners = buttons.filter(({ el, drawn }) => drawn && say(el)).sort((a, b) => !!a.state.header - !!b.state.header).map(({ style, box }) => {
      const value = style.borderTopLeftRadius, size = parseFloat(value) || 0;
      return round(Math.min(9999, /%/.test(value) ? size / 100 * (box.y1 - box.y0) : size));
    });
    return commonest(corners, corner => corner) ?? null;
  }

  /* ---- The record ---- */

  // Typefaces that are on their way change what is seen. A page that never ends loading is not waited for.
  const fonts = document.fonts?.status === "loading" ? Promise.race([document.fonts.ready, new Promise(done => setTimeout(done, 400))]) : Promise.resolve();
  return fonts.catch(() => {}).then(() => {
    part("The page's own words", () => {
      record.title = cut(document.title);
      record.description = cut(meta("description") || meta("og:description"));
      record.lang = plain(root.getAttribute("lang")).slice(0, 35);
      record.name = readName();
    });
    if (!body) { note("The page has no body."); return record; }
    part("The page", walk);
    if (layers.length) note(`${layers.length} ${layers.length > 1 ? "layers" : "layer"} over the page ${layers.length > 1 ? "were" : "was"} left out, such as a cookie banner or a chat bubble.`);
    if (drawn > wide * high / 4) note("A large part of the page is drawn by a program. Its colours are not read.");
    const found = part("The colours", () => listColours(weigh()), []);
    record.colours = found.map(({ value, share, uses }) => ({ value, share: shareOf(share), uses: usesOf(uses) }));
    const largest = found.filter(({ uses }) => uses.has("background")).sort((a, b) => b.uses.get("background").size - a.uses.get("background").size)[0];
    if (largest) record.scheme = isDark(over(largest.ink, [255, 255, 255, 1])) ? "dark" : "light";
    record.words = part("The words", readWords, record.words);
    record.logos = part("The logos", () => readLogos(record.name), []);
    record.pictures = part("The pictures", () => readPictures(record.logos), []);
    record.radius = part("The corners", readRadius, null);
    part("The style sheets", readSheets);
    record.fonts = part("The typefaces", readFonts, []);
    record.darkColours = part("The dark colours", () => readDark(found), []).map(one => ({ ...one, share: shareOf(one.share), uses: usesOf(one.uses) }));
    return record;
  }).catch(error => { note(`The page could not be read: ${cut(error?.message ?? error)}`); return record; });
}
