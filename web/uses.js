// The pages that show a brand in use: a website, an app, a poster, a post, a slide, cards, an icon and a header.
// brandpage.js draws them under the brand's name and the exported kit gets them as pictures. dress() in dress.js puts a brand
// on them: "@primary" and the like stand for its colours, "@heading" and "@body" for its type, "@logo" for its logo, and
// words in braces for what it says. A question mark, as in "{tagline?}", means nothing is shown when the brand has none. Everything on them is an ordinary element, so a page can be opened and changed.
import { KINDS } from "./kinds.js";

// One element with every control of its kind filled in. A token stands where a value would.
const el = (id, kind, name, x, y, w, h, p) => ({ id, kind, name, x, y, w, h, r: 0, o: 1, blend: "normal", lock: false, hide: false, group: null, fx: [], p: { ...Object.fromEntries(KINDS[kind].params.map((q) => [q.id, q.value])), ...p } });
const box = (id, name, x, y, w, h, fill, radius = 0) => el(id, "shape", name, x, y, w, h, { fill, radius });
const logo = (x, y, w, h, src = "@logo") => el("logo", "image", "Logo", x, y, w, h, { src, fit: "contain" });
// The large words fill their box, however many there are. The small ones keep their size.
const big = (id, words, x, y, w, h, color, p) => el(id, "text", "Headline", x, y, w, h, { text: words, font: "@heading", color, fit: true, size: 120, lead: 1, ...p });
const small = (id, words, x, y, w, h, size, color, p) => el(id, "text", words.replace(/[{}]/g, ""), x, y, w, h, { text: words, font: "@body", color, size, lead: 1.4, ...p });
const use = (id, name, w, h, bg, els) => ({ id, name, page: { id: `use-${id}`, name, w, h, bg, els } });

export const USES = [
  use("website", "Website", 1440, 960, "@background", [
    el("name", "text", "Name", 56, 44, 700, 40, { text: "{name}", font: "@heading", color: "@text", size: 30, lead: 1.2 }),
    box("button", "Button", 1216, 34, 168, 56, "@primary", 10), small("cta", "{cta}", 1216, 50, 168, 24, 17, "@on-primary", { align: "center", weight: 600 }),
    big("tagline", "{tagline}", 56, 300, 700, 380, "@text", { valign: "bottom" }), small("about", "{about?}", 56, 724, 560, 160, 22, "@muted"),
    box("ground", "Picture ground", 836, 124, 604, 836, "@logo-ground"), logo(956, 292, 364, 500)]),
  use("app", "App", 1080, 2160, "@primary", [
    el("name", "text", "Name", 84, 150, 912, 66, { text: "{name}", font: "@heading", color: "@on-primary", size: 50, lead: 1.2 }),
    big("tagline", "{tagline}", 84, 620, 912, 900, "@on-primary", { valign: "bottom" }), small("about", "{about?}", 84, 1572, 860, 210, 40, "@on-primary"),
    box("button", "Button", 84, 1880, 912, 150, "@background", 40), small("cta", "{cta}", 84, 1926, 912, 60, 42, "@text", { align: "center", weight: 600 })]),
  use("poster", "Poster", 1240, 1754, "@background", [
    big("tagline", "{tagline}", 84, 84, 1072, 860, "@primary", { valign: "top" }),
    box("ground", "Logo ground", 0, 1110, 1240, 644, "@logo-ground"), logo(240, 1212, 760, 440),
    small("site", "{site?}", 84, 1010, 1072, 44, 30, "@text")]),
  use("post", "Post", 1080, 1080, "@primary", [
    small("name", "{name}", 76, 72, 928, 48, 34, "@on-primary", { weight: 600 }), big("tagline", "{tagline}", 76, 300, 928, 704, "@on-primary", { valign: "bottom" })]),
  use("slide", "Slide", 1920, 1080, "@background", [
    box("ground", "Logo ground", 0, 0, 800, 1080, "@logo-ground"), logo(160, 260, 480, 560),
    big("name", "{name}", 900, 120, 920, 420, "@text", { valign: "top" }), small("about", "{about?}", 900, 760, 760, 200, 36, "@muted")]),
  use("card", "Card", 1050, 600, "@background", [
    el("name", "text", "Name", 72, 68, 906, 80, { text: "{name}", font: "@heading", color: "@text", size: 58, lead: 1.15 }),
    small("tagline", "{tagline?}", 72, 408, 700, 84, 28, "@muted", { valign: "bottom" }), small("site", "{site?}", 72, 500, 906, 40, 28, "@primary")]),
  use("card-back", "Card, back", 1050, 600, "@logo-ground", [logo(325, 130, 400, 340)]),
  use("icon", "App icon", 1024, 1024, "@background", [box("ground", "Logo ground", 112, 112, 800, 800, "@logo-ground", 180), logo(262, 262, 500, 500, "@icon")]),
  use("header", "Header", 1500, 500, "@primary", [big("tagline", "{tagline}", 72, 64, 1356, 300, "@on-primary", { valign: "top" }), small("site", "{site?}", 72, 400, 1356, 36, 24, "@on-primary")]),
];
