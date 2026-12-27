// The design a new editor opens with: an invented event, as a poster and a second page, made only of things from the
// panels so every part of it can be picked up and changed. editor.js calls sample(KINDS) when nothing is saved yet.
const el = (kind, id, name, x, y, w, h, p, more = {}) => ({ id, kind, name, x, y, w, h, r: 0, o: 1, blend: "normal", lock: false, hide: false, group: null, p, fx: [], ...more });

export function sample(KINDS) {
  // Every element carries all its kind's controls, filled from the kind where the design does not set them.
  const full = (e) => ({ ...e, p: { ...Object.fromEntries(KINDS[e.kind].params.map((q) => [q.id, q.value])), ...e.p } });
  const ink = "#F2E8D0", blue = "#1F3FA8", red = "#C8381F", sans = { font: "Hanken Grotesk", weight: 500, color: ink, size: 27, lead: 1.35 };
  const grain = [{ id: "g1", kind: "grain", on: true, p: { amount: 0.14, size: 1, seed: 4 } }];
  return {
    v: 1, id: "main", name: "Slow Tide", kinds: { ...KINDS }, comments: [],
    pages: [
      { id: "poster", name: "Poster", w: 1080, h: 1350, bg: blue, els: [
        el("engraved", "moon", "Moon", 236, 72, 608, 608, { ink, lines: 62, light: 322, depth: 0.95, hand: 0.2, bright: true }, { fx: grain }),
        el("tide", "water", "Water", 0, 566, 1080, 330, { ink, ground: blue, lines: 26, swell: 0.75, reach: 0.4, weight: 0.62, near: 0.8, seed: 7 }),
        el("text", "title", "Title", 58, 888, 980, 300, { ...sans, text: "Slow Tide", font: "Instrument Serif", weight: 400, size: 300, lead: 0.9, track: -0.03 }),
        el("text", "what", "What", 66, 1218, 310, 110, { ...sans, text: "An evening of ambient music, lying down" }),
        el("text", "when", "When", 400, 1218, 350, 110, { ...sans, text: "Saturday 16 January 2027\n8 pm to midnight" }),
        el("text", "where", "Where", 806, 1218, 220, 110, { ...sans, text: "The Courtyard\nBangalore" }),
      ].map(full) },
      { id: "story", name: "Story", w: 1080, h: 1920, bg: red, els: [
        el("contours", "sand", "Sand", 0, 520, 1080, 1080, { ink, levels: 26, zoom: 1.7, weight: 2.6, strong: 5, seed: 12 }, { fx: grain }),
        el("text", "title2", "Title", 62, 120, 956, 410, { ...sans, text: "Bring\na blanket", font: "Instrument Serif", weight: 400, size: 214, lead: 0.9, track: -0.02 }),
        el("text", "when2", "When", 66, 1690, 480, 110, { ...sans, size: 36, text: "Slow Tide\nSaturday 16 January, 8 pm" }),
        el("text", "where2", "Where", 640, 1690, 374, 110, { ...sans, size: 36, text: "The Courtyard\nBangalore", align: "right" }),
      ].map(full) },
    ],
    folders: [{ id: "tidekit", name: "Slow Tide", items: [
      { id: "i1", type: "color", name: "Night blue", data: { value: blue } }, { id: "i2", type: "color", name: "Lamp", data: { value: ink } }, { id: "i3", type: "color", name: "Brick", data: { value: red } },
      { id: "i4", type: "font", name: "Instrument Serif", data: { value: "Instrument Serif" } }, { id: "i5", type: "font", name: "Hanken Grotesk", data: { value: "Hanken Grotesk" } }, { id: "i6", type: "kind", name: "Tide lines", data: { kind: "tide" } },
    ] }],
  };
}
