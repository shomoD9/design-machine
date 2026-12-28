// Desma's picture: a blank page as large as a building, standing in a field made of points, and somebody small in
// front of it. The page is the only light. home.js shows it with the page in the shape of the size a person points at, and
// other files show it where there is nothing yet. The app's icon and the site's pictures are drawn from it too. Everything
// is worked out in two WebGL passes: how bright each place is, then a point wherever there is light.

// How bright each place is. The ground is a height field that a ray walks along. Red holds the brightness, green the figure,
// blue the face of the page, so that the second pass can leave the page clean. FIGX is where the figure stands.
const LIGHT = `precision highp float;
uniform vec2 R, PAGE; uniform float X, Y, Z, T, AT, LOW, FIGX;
const float PZ = 17., SIZE = .72; // The sheet stands this far away, and the person is this much of 0.62 m tall.
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
// Long dunes that lie flat where the page stands, so that it has a floor.
float ground(vec2 p){
  float far = smoothstep(2.5, 15., abs(p.x - AT) + max(0., p.y - PZ) * .8);
  float a = n(p * vec2(.085, .16) + vec2(3.1, 7.7)), b = n(p * vec2(.21, .42) + 19.);
  return (pow(a, 1.6) * 4.6 + b * .85) * far + n(p * vec2(.5, 1.1)) * .1 - .35 * far;
}
vec3 up(vec2 p){ vec2 e = vec2(.03, 0.); return normalize(vec3(ground(p - e.xy) - ground(p + e.xy), 2. * e.x, ground(p - e.yx) - ground(p + e.yx))); }
// Light from a glowing sheet, taken as nine lamps on its face.
float lit(vec3 q, vec3 nn){
  float s = 0.;
  for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) {
    vec3 l = vec3(AT + (float(i) - 1.) * PAGE.x * .33, (float(j) + .5) / 3. * PAGE.y, PZ) - q; float d2 = dot(l, l); vec3 v = l / sqrt(d2);
    s += max(0., dot(nn, v)) * max(0., v.z * .9 + .1) / (1. + d2 * .11);
  }
  return s * PAGE.x * PAGE.y / 9.;
}
void main(){
  vec2 uv = (gl_FragCoord.xy - .5 * R) / R.y; vec3 ro = vec3(X, 1.35 + Y, 0.), rd = normalize(vec3(uv.x, uv.y + LOW, Z));
  float t = .4, hit = -1.; for (int i = 0; i < 150; i++) { vec3 q = ro + rd * t; float d = q.y - ground(q.xz); if (d < .002 * t) { hit = t; break; } t += max(.012, d * .42); if (t > 95.) break; }
  // The page is upright and faces us, so where a ray meets it is one division.
  float tp = (PZ - ro.z) / rd.z; vec3 p = ro + rd * tp; float px = 1.2 * tp / R.y / Z, inx = smoothstep(px, 0., abs(p.x - AT) - PAGE.x * .5), iny = smoothstep(px, 0., p.y - PAGE.y) * step(0., p.y + .2);
  bool front = hit < 0. || tp < hit; float page = front ? inx * iny : 0., b = 0.;
  if (hit > 0.) {
    vec3 q = ro + rd * hit, nn = up(q.xz); float own = lit(q, nn);
    // Behind the page there is no light from it, only what the air scatters.
    own *= smoothstep(PZ + .2, PZ - .6, q.z);
    // The figure takes the light away from the ground on our side of it, in a wedge that widens and softens.
    vec2 f = vec2(AT + FIGX, PZ - 4.6), away = normalize(f - vec2(AT, PZ)), g = q.xz - f; float along = dot(g, away), side = abs(g.x * away.y - g.y * away.x);
    own *= 1. - T * .82 * smoothstep(0., .1, along) * smoothstep(.075 + along * .05, .015 + along * .015, side) * smoothstep(8., .6, along);
    // Wind has drawn ripples in the sand. They run across our view and fade before they get finer than the points.
    float wind = sin(q.z * 9. + n(q.xz * vec2(.7, .35)) * 11. + q.x * 1.3), near = exp(-hit * .09);
    float air = exp(-hit * .05), slope = clamp(dot(nn, normalize(vec3(-.35, .55, -.75))), 0., 1.);
    b = own * .66 * mix(.5, 1., air) * (1. + wind * .34 * near) + .012 + .05 * (1. - air) * slope + .03 * pow(slope, 3.);
    // Ridges catch the last of it.
    b += .07 * pow(1. - max(0., dot(nn, -rd)), 5.) * smoothstep(70., 12., hit);
  } else {
    // The sky holds a little haze over the ground, and the glow of the sheet around it.
    b = .17 * exp(-max(0., rd.y) * 6.) + .012;
    vec2 c = vec2(max(0., abs(p.x - AT) - PAGE.x * .5), max(0., abs(p.y - PAGE.y * .5) - PAGE.y * .5)); b += .26 * exp(-length(c) * .75) + .13 * exp(-length(c) * .2);
  }
  b = mix(b, 1., page);
  // Somebody, about as tall as a person beside a house: a head and a body that narrows to the ground.
  float tf = (PZ - 4.6 - ro.z) / rd.z; vec2 f = (ro + rd * tf).xy - vec2(AT + FIGX, ground(vec2(AT + FIGX, PZ - 4.6))); float pf = 1.2 * tf / R.y / Z; f /= SIZE; pf /= SIZE;
  float body = length(vec2(f.x, max(0., abs(f.y - .24) - .16))) - mix(.05, .085, smoothstep(.05, .42, f.y)), head = length(f - vec2(0., .56)) - .062;
  float man = smoothstep(pf, -pf, min(body, head)) * (hit < 0. || tf < hit + .4 ? T : 0.);
  gl_FragColor = vec4(sqrt(clamp(b, 0., 1.)), man, page, 1.);
}`;

// A point wherever there is light: each small square of the picture has one point, a little off its middle, and it shows when
// the light there is stronger than the square's own chance number. Two finer sets fill the brightest places.
const POINTS = `precision highp float;
uniform sampler2D L; uniform vec2 R; uniform float D, SEED, MELT, OPEN, EDGE; uniform vec3 GROUND, POINT, DEEP, SHEET, SOMEBODY, PAGE;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// A square's chance number, pushed away from its neighbours' numbers. Points then keep a distance and never clump.
float even(vec2 c){ float m = h(c), a = h(c + vec2(1, 0)) + h(c - vec2(1, 0)) + h(c + vec2(0, 1)) + h(c - vec2(0, 1)), b = h(c + 1.) + h(c - 1.) + h(c + vec2(1, -1)) + h(c + vec2(-1, 1)); return clamp(.5 + (m - (a * 2. + b) / 12.) * .92, 0., 1.); }
float pts(vec2 px, float cell, float seed, float gain, float lift){
  vec2 id = floor(px / cell); float s = 0.;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = id + vec2(i, j), o = vec2(h(c + seed), h(c + seed + 17.3)), at = (c + .5 + (o - .5) * .8) * cell; vec4 l = texture2D(L, at / R);
    float b = l.r * l.r * (MELT > 0. ? smoothstep(0., MELT, at.y / R.y) : 1.); if (l.b > .5) b = 0.;
    float on = step(even(c + seed + 41.7) + .012, pow(clamp(b * gain - lift, 0., 1.), .8)), r = cell * mix(.27, .42, h(c + seed + 5.1)) * mix(.78, 1.1, clamp(b * 1.4, 0., 1.));
    s = max(s, on * smoothstep(r + .55, r - .55, length(px - at)));
  }
  return s;
}
// Where the picture's ground gives way to the page under it: grains of the ground that shrink and thin out downwards, so there is
// no line and no smooth fade. 1 is ground, 0 is the page. EDGE is the part of the height it takes, and the shore rolls a little.
float shore(vec2 px){
  float roll = -sin(px.x / R.x * 6.3 - .25) * .2 - sin(px.x / R.x * 15. + 1.) * .05 - .04, s = 0., cell = 1.5 * D; vec2 id = floor(px / cell);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = id + vec2(i, j), o = vec2(h(c + 3.7), h(c + 23.1)), at = (c + .5 + (o - .5) * .7) * cell; float y = at.y / (R.y * EDGE) + roll * (1. - at.y / (R.y * EDGE)), t = clamp((y - .04) / .92, 0., 1.);
    s = max(s, step(mix(even(c + 71.3), h(c + 71.3), .6) * .97 + .02, pow(t, 1.7)) * smoothstep(.55, -.55, length(px - at) - cell * mix(.36, 1.1, t * t * t)));
  }
  return s;
}
void main(){
  vec2 px = gl_FragCoord.xy; vec4 l = texture2D(L, px / R); float b = l.r * l.r;
  float s = max(pts(px, 1.9 * D, SEED, 1.2, 0.), max(pts(px, 1.35 * D, SEED + 90., .9, .1), pts(px, 1.05 * D, SEED + 200., .85, .32)));
  // Points far from the light are the deeper of the two inks.
  vec3 ink = mix(DEEP, POINT, smoothstep(.05, .42, b)), c = mix(GROUND, ink, s); if (EDGE > 0. && px.y < R.y * EDGE) c = mix(PAGE, c, shore(px));
  c = mix(c, SHEET, smoothstep(.35, .65, l.b)); float a = 1. - OPEN * smoothstep(.35, .65, l.b) * (1. - l.g); gl_FragColor = vec4(mix(c, SOMEBODY, l.g) * a, a);
}`;

// The inks. `night` is what the app opens in. `blue` is the light look, the icon, the site and anything printed.
export const INKS = {
  night: { ground: "#0A0C20", point: "#C3C9FF", deep: "#3B47F5", sheet: "#FBFBFF", somebody: "#FF4B1F" },
  blue: { ground: "#1620C4", point: "#F3F4FF", deep: "#7E8BFF", sheet: "#FFFFFF", somebody: "#FF4B1F" },
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// One context draws every scene and each canvas keeps a copy, because a page may hold only a few contexts.
let gl = null, light, points, target, texture;
function program(code) {
  const p = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, "attribute vec2 a; void main(){ gl_Position = vec4(a, 0, 1); }"], [gl.FRAGMENT_SHADER, code]]) {
    const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, "a"); gl.linkProgram(p); return p;
}
function ready() {
  if (gl && !gl.isContextLost()) return;
  gl = document.createElement("canvas").getContext("webgl", { antialias: false, preserveDrawingBuffer: true }); light = program(LIGHT); points = program(POINTS);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture); target = gl.createFramebuffer();
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
}
function run(p, values) {
  gl.useProgram(p); for (const [name, v] of Object.entries(values)) { const u = gl.getUniformLocation(p, name); if (Array.isArray(v)) gl[`uniform${v.length}fv`](u, v); else gl.uniform1f(u, v); }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// The page stands FAR away and the person NEAR, as in LIGHT. A wide page is as large in area as a tall one, so that no size
// looks more important than another.
const FAR = 17, NEAR = 12.4, EYE = 1.35, height = (tall, page) => Math.sqrt(tall * tall * 0.8 / page);
// Where the page is in the finished picture, in CSS pixels, so that home.js can put a button exactly on it.
export function sheetAt(w, t, { page = 0.8, tall = 6.4, at = 0, low = 0.12, zoom = 1.55, high = 0, eye = 0 } = {}) {
  const up = height(tall, page), k = zoom / FAR * t, y = (metres) => t / 2 - (metres - EYE - high) * k + low * t;
  return { x: w / 2 + (at - eye - up * page / 2) * k, y: y(up), w: up * page * k, h: up * k };
}
// `at` for a page whose middle should stand this far across the picture, 0 to 1.
export const across = (w, t, part, zoom = 1.55) => (part - 0.5) * w / t * FAR / zoom;

/* Draws the scene into `to`, a canvas, `w` by `t` CSS pixels at `d` device pixels each.
   `page` is the sheet's width over its height, `tall` how large it is in metres of that world, `at` how far right of the
   middle it stands, `low` how far we look up, `zoom` how close we are, `eye` how far right we stand, `figure` where along the page the person seems to
   stand, from -1 at its left edge to 1 at its right, or null for nobody. `melt` is the part of the height, from the bottom, over which the
   points thin out into the ground below. `open` leaves the page see-through, so
   that something behind the canvas shows on it and the person still stands in front. Over the lowest `edge` of the height the
   ground breaks up into grains and gives way to `under`, the colour of what follows the picture. */
export function paint(to, w, t, { inks = INKS.night, page = 0.8, tall = 6.4, at = 0, low = 0.12, zoom = 1.55, high = 0, eye = 0, figure = 0.5, melt = 0, open = false, edge = 0, under = inks.ground, seed = 3, d = Math.min(2, globalThis.devicePixelRatio || 1) } = {}) {
  ready(); const W = Math.round(w * d), H = Math.round(t * d), c = gl.canvas; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } gl.viewport(0, 0, W, H);
  const up = height(tall, page), stands = figure == null ? 0 : eye + (NEAR / FAR) * (at + figure * up * page * 0.5 - eye) - at, i = Object.fromEntries(["ground", "point", "deep", "sheet", "somebody"].map((k) => [k.toUpperCase(), rgb(inks[k])]));
  gl.bindTexture(gl.TEXTURE_2D, texture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  run(light, { R: [W, H], PAGE: [up * page, up], X: eye, Y: high, Z: zoom, T: figure == null ? 0 : 1, AT: at, LOW: low, FIGX: stands });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); run(points, { R: [W, H], D: 0.45 + d * 0.55, SEED: seed, MELT: melt, OPEN: open ? 1 : 0, EDGE: edge, PAGE: rgb(under), ...i });
  to.width = W; to.height = H; to.getContext("2d").drawImage(c, 0, 0);
}
