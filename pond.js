/*
 * ASCII Koi: a koi pond drawn in character cells.
 *
 * Each koi is a chain of spine nodes that trails its head, plus a travelling
 * body wave. Every character cell is sampled against the nearest point on the
 * spine (with sub-samples for soft edges), classified as body, fin, eye or
 * barbel, coloured by the fish's markings, and shaded by a light from the
 * upper left: light skin gets sparse glyphs, shadowed skin dense ones. Koi cast
 * a shadow on the pond floor and leave a short wake.
 *
 * Left click: a black cat paw reaches in from the nearer edge, dips, hooks the
 * water back in two tugs and flicks out with a spray of drops. The koi scatter;
 * a moment later the curious ones swim back to look.
 * Right click (or a long press): a handful of fish food. The pellets land with
 * small rings and float; the hungry koi rise and race over to eat them.
 *
 * The simulation only moves forward in fixed steps from time, so the same
 * events give the same pond. A page runs it live (start); a film seeks it to
 * any time (seek) and gets the same frame every time.
 *
 * Technique informed by stackedlol/ascii-sharks (MIT) and daoho.dev; the code
 * is written for this project. MIT licence.
 */
(function (global) {
  "use strict";

  /* ── small maths ── */
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const sstep = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
  const lerp = (a, b, e) => a + (b - a) * e;
  const h2 = (a, b) => { let x = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1); x = Math.imul(x ^ (x >>> 15), 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
  const noise = (x, y, seed) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = sstep(0, 1, x - xi), v = sstep(0, 1, y - yi);
    const a = h2(xi + seed * 131, yi), b = h2(xi + 1 + seed * 131, yi), c = h2(xi + seed * 131, yi + 1), d = h2(xi + 1 + seed * 131, yi + 1);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  };
  const rgb = hex => { const m = String(hex).trim().match(/^#?([0-9a-f]{6})$/i); const n = m ? parseInt(m[1], 16) : 0; return [n >> 16, (n >> 8) & 255, n & 255]; };
  const mixC = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const pack = c => (clamp(c[0] | 0, 0, 255) << 16) | (clamp(c[1] | 0, 0, 255) << 8) | clamp(c[2] | 0, 0, 255);
  const css = n => `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})`;
  const MONO = `"Geist Mono", ui-monospace, Menlo, monospace`;

  /* Deterministic randomness, so the pond looks the same on every load. */
  function seeded(str) {
    let h = 2166136261;
    for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  }

  /* ── koi body, as fractions of length: s runs from snout (0) to tail tip (1) ── */
  const BODY_END = 0.76;
  const halfW = s => s < 0.1 ? 0.118 * Math.pow(Math.sin(s / 0.1 * Math.PI / 2), 0.6)
    : s < 0.3 ? 0.118 + 0.02 * sstep(0.1, 0.3, s)
    : 0.03 + 0.108 * (1 - sstep(0.3, BODY_END, s));
  const tailW = s => 0.028 + 0.165 * Math.pow(sstep(0.72, 1, s), 0.85);
  const hit = { kind: 0, across: 0, rs: 1, ra: 0 };
  /* fin: an ellipse leaning back (by the angle whose cosine and sine are ca, sa) from a root on the body's edge, ra out from the spine */
  function fin(s, a, rootS, ra, ca, sa, reach, width) {
    const ds = s - rootS, da = a - ra;
    const along = ds * ca + da * sa - reach, perp = -ds * sa + da * ca;
    if ((along / reach) ** 2 + (perp / width) ** 2 > 1) return false;
    hit.kind = 2; hit.rs = ds; hit.ra = da;
    return true;
  }
  /* where the two fins are rooted, and the lean of the second; the first leans by the koi's flare (see finLean) */
  const ROOT1 = halfW(0.2) * 0.85, ROOT2 = halfW(0.47) * 0.85, COS2 = Math.cos(0.75), SIN2 = Math.sin(0.75);
  const finLean = flare => 0.9 + 0.45 * (flare - 1);
  /* 1 body, 2 fin, 3 eye, 4 ridge, 5 barbel; ca, sa: the cosine and sine of finLean(flare) */
  function classify(s, a, past, flare, ca, sa, ahead, lateral) {
    hit.kind = 0; hit.across = 1; hit.rs = 1; hit.ra = 0;
    if (ahead > 0) {
      if (ahead < 0.05 && Math.abs(lateral - (0.042 + ahead * 0.75)) < 0.015) { hit.kind = 5; return true; }
      return false;
    }
    const w = halfW(s);
    if (s <= BODY_END && a <= w) {
      hit.across = a / w;
      hit.kind = s > 0.056 && s < 0.084 && hit.across > 0.5 && hit.across < 0.78 ? 3 : s > 0.3 && s < 0.6 && hit.across < 0.13 ? 4 : 1;
      return true;
    }
    if (s > 0.7 && past <= 0) {
      const tw = tailW(s) * flare;
      if (a <= tw && s <= 0.88 + 0.12 * (a / tw)) { hit.kind = 2; hit.rs = 1; hit.ra = (a / tw) * 0.8; return true; }
    }
    return fin(s, a, 0.2, ROOT1, ca, sa, 0.07 * flare, 0.038) || fin(s, a, 0.47, ROOT2, COS2, SIN2, 0.038, 0.019);
  }

  /* ── markings: kohaku (red saddles), sanke (plus black spots), tancho (red crown) ── */
  function markings(variety, seed) {
    const r = j => h2(seed, j);
    if (variety === "tancho") return { red: [{ s: 0.1, v: 0, rs: 0.052, rv: 0.06 }], black: [] };
    const red = [];
    if (r(1) < 0.85) red.push({ s: 0.09, v: (r(2) - 0.5) * 0.03, rs: 0.05 + r(3) * 0.03, rv: 0.1 });
    /* Saddles of uneven length step from side to side, with white between them and on the flanks, so no koi reads as one solid colour or as stripes. */
    const n = r(4) < 0.25 ? 3 : 2, GAP = 0.05, w = [];
    for (let j = 0; j < n; j++) w.push(0.5 + r(30 + j));
    const unit = (0.45 - GAP * (n - 1)) / w.reduce((a, b) => a + b);
    let at = 0.23;
    for (let j = 0; j < n; j++) {
      const rs = unit * w[j] / 2;
      red.push({ s: at + rs, v: (j % 2 ? 1 : -1) * (0.022 + r(20 + j) * 0.018), rs: rs * 0.95, rv: 0.065 + rs * 0.3 + r(40 + j) * 0.02 });
      at += rs * 2 + GAP;
    }
    const black = [];
    if (variety === "sanke") for (let j = 0; j < 4 + Math.floor(r(50) * 3); j++) black.push({ s: 0.25 + r(60 + j) * 0.42, v: (r(70 + j) - 0.5) * 0.15, rs: 0.021, rv: 0.025 });
    return { red, black };
  }
  const inPatch = (m, s, vn, wob) => ((s - m.s) / m.rs) ** 2 + ((vn - m.v) / m.rv) ** 2 < 1 + wob;
  function skin(f, s, vn, across) {
    if (across > 0.9 || s > 0.74) return 0;
    const wob = (noise(s * 13 + f.seed, vn * 28, f.seed) - 0.5) * 0.65;
    for (const m of f.marks.black) if (inPatch(m, s, vn, wob)) return 2;
    for (const m of f.marks.red) if (inPatch(m, s, vn, wob)) return 1;
    return 0;
  }

  /*
   * Fourteen koi, each in one of four colour schemes taken in turn: orange,
   * vermilion, gold and sakura. All patterned: kohaku and sanke, with one tancho.
   */
  const VARIETY = ["kohaku", "sanke", "kohaku", "sanke", "kohaku", "sanke", "kohaku", "sanke", "kohaku", "tancho", "sanke", "kohaku", "sanke", "kohaku"];
  const COLOURS = ["course", "vermilion", "gold", "sakura"];
  /* the most one joint of a koi turns from the one in front of it, in radians */
  const BEND = 0.42;
  /* More koi in a bigger pond, by width or by area, up to `most` (opts.most; fourteen unless a host asks for more). */
  const room = (w, h, most) => clamp(Math.max(w / 210, w * h / 85000), 3, most);
  /* the i-th koi's variety: the fourteen above, then kohaku and sanke in turn (still one tancho) */
  const varietyOf = i => i < VARIETY.length ? VARIETY[i] : (i % 2 ? "sanke" : "kohaku");

  /*
   * The paw's keyframes [time, value, ease into it]: o eases out, i eases in,
   * l is linear, anything else eases both ways.
   */
  const EASE = { o: u => 1 - (1 - u) ** 2.2, i: u => u ** 2.2, l: u => u };
  function track(a, keys) {
    if (a <= keys[0][0]) return keys[0][1];
    for (let j = 1; j < keys.length; j++) {
      const [t1, v1, e] = keys[j];
      if (a > t1) continue;
      const [t0, v0] = keys[j - 1], u = (a - t0) / (t1 - t0);
      return v0 + (v1 - v0) * (EASE[e] || (x => x * x * (3 - 2 * x)))(u);
    }
    return keys[keys.length - 1][1];
  }
  const DIP = 0.24, PULL = 0.42, FLICK = 0.72, SHAKE = 0.78, END = 1.25, RING_LIFE = 2.6, DROP_LIFE = 1.2;
  /* The whole catch, channel by channel (time in seconds): in a little past the spot, dip, curl, tug, tug, flick, away. */
  const BACK = [[0, 70], [0.17, -4, "o"], [DIP, 0], [PULL, 0, "l"], [0.52, 13], [0.57, 12], [0.68, 27], [FLICK, 29], [END, 84, "i"]];
  const HIGH = [[0, 0.5], [0.17, 0.15, "o"], [DIP, 0, "i"], [FLICK - 0.02, 0, "l"], [0.86, 0.6, "o"], [END, 1.05]];
  const SWAY = [[0, 0.06], [0.17, -0.02, "o"], [0.3, 0], [0.52, 0.03], [0.68, -0.03], [FLICK, 0], [END, 0]];
  const CURL = [[0, 0], [0.27, 0.05], [0.38, 1, "o"], [0.52, 1, "l"], [0.56, 0.75], [0.6, 1], [FLICK, 1, "l"], [0.95, 0.5], [END, 0.3]];
  const SINK = [[0.2, 0], [0.3, 1, "o"], [0.68, 1, "l"], [FLICK + 0.04, 0, "o"]];
  const SQUASH = [[0, -0.12], [0.17, -0.18, "l"], [0.22, 0.2, "o"], [0.3, 0], [0.44, 0.12], [0.52, -0.1], [0.58, 0.1], [0.68, -0.12], [FLICK, -0.2], [0.86, 0.05], [END, 0]];
  const SEEN = [[0, 0], [0.06, 1, "o"], [1.1, 1, "l"], [END, 0]];
  /* the leg's radius, the round hand's radius, and where the four toes sit around its tip (radians) */
  const LEG = 8.4, HAND = 10, TOES = [-1.12, -0.38, 0.38, 1.12];
  /* Fish food: how long a pellet floats before it sinks out of sight, and how long it takes to sink. */
  const FLOAT = 16, SINKING = 2.5;
  const STEP = 1 / 60;

  /*
   * The graphics card as the brush. The pond still decides every cell itself,
   * exactly as before: its tile, its glyph, their colours, the shadow on it,
   * the water's own mark. What changes is who lays the paint. A frame was some
   * five thousand canvas calls; here the cell arrays go up as small textures
   * and one shader pass colours every pixel. It finds the pixel's cell (the
   * edges come from the same sums, snapped to whole device pixels), lays down
   * water, shadow and tile, and takes the glyph's coverage from an atlas that
   * a 2D canvas drew, at the size, the sub-pixel place and the weight it would
   * have drawn it with on the pond. The picture is then copied into the pond's
   * own canvas, which stays an ordinary 2D canvas for the paw, the food and
   * anyone who reads it.
   *
   * Painter(host) returns null where there is no WebGL 2 or the canvas is a
   * stand-in; fit() returns false at a zoom whose cells never repeat on the
   * pixel grid; paint() returns null once the context is lost. In each case
   * the pond paints the cells itself, as it always did.
   */
  const GLYPHS = Array.from({ length: 94 }, (_, j) => 33 + j).concat(183, 176);
  /*
   * A browser draws a glyph heavier or lighter by the colour of the ink (white
   * text comes out bolder than black), in a few steps. Which step a colour gets
   * differs from one system to the next, so ask the browser: draw one glyph in
   * each of 512 inks (three bits a channel, as fine as it tells them apart) and
   * group the inks whose glyph comes out the same. Returns { of, inks }: the
   * weight each of the 512 gets, and one ink of each weight.
   */
  let WEIGHTS = null;
  function weights() {
    if (WEIGHTS) return WEIGHTS;
    const c = document.createElement("canvas");
    c.width = c.height = 24;
    const x = c.getContext("2d", { willReadFrequently: true }), of = new Uint8Array(512), seen = new Map(), inks = [];
    x.font = `600 16px ${MONO}`; x.textAlign = "center"; x.textBaseline = "middle";
    for (let j = 0; j < 512; j++) {
      const ink = `rgb(${(j & 7) * 32 + 16},${((j >> 3) & 7) * 32 + 16},${(j >> 6) * 32 + 16})`;
      x.clearRect(0, 0, 24, 24); x.fillStyle = ink; x.fillText("@", 12, 12);
      const d = x.getImageData(0, 0, 24, 24).data;
      let h = 0;
      for (let i = 3; i < d.length; i += 4) h = (h * 31 + d[i]) | 0;
      if (!seen.has(h)) { seen.set(h, inks.length); inks.push(ink); }
      of[j] = seen.get(h);
    }
    return WEIGHTS = { of, inks };
  }
  const VERT = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`;
  const FRAG = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;
uniform vec2 size, cell;
uniform ivec2 grid, phase, slot;
uniform vec3 water, shadow, speck;
uniform sampler2D colEdge, rowEdge, tile, tileA, ink, inkA, shade, markA, atlas;
uniform usampler2D inkCode, markCode, weight;
out vec4 o;
/* the cell a pixel is in: a first guess from the pitch, put right by the snapped edges */
int find(sampler2D edges, float p, float pitch, int n, out vec4 e) {
  int j = clamp(int(floor((p + 0.5) / pitch)), 0, n - 1);
  e = texelFetch(edges, ivec2(j, 0), 0);
  if (p < e.x && j > 0) e = texelFetch(edges, ivec2(--j, 0), 0);
  else if (p >= e.y && j < n - 1) e = texelFetch(edges, ivec2(++j, 0), 0);
  return j;
}
void main() {
  float x = floor(gl_FragCoord.x), y = floor(size.y - gl_FragCoord.y);
  vec4 ex, ey;
  int c = find(colEdge, x, cell.x, grid.x, ex), r = find(rowEdge, y, cell.y, grid.y, ey);
  ivec2 at = ivec2(c, r);
  vec3 col = water;
  float s = texelFetch(shade, at, 0).r, t = texelFetch(tileA, at, 0).r, g = texelFetch(inkA, at, 0).r;
  if (s > 0.0) col = mix(col, shadow, min(s, 1.0));
  if (t > 0.0 && x >= ex.z && x < ex.w && y >= ey.z && y < ey.w) col = mix(col, texelFetch(tile, at, 0).bgr, min(t, 1.0));
  uint code = 32u; vec3 paint = speck; float a = 0.0;
  if (g > 0.0) { code = texelFetch(inkCode, at, 0).r; paint = texelFetch(ink, at, 0).bgr; a = g; }
  else if (!(t > 0.0)) { a = texelFetch(markA, at, 0).r; code = texelFetch(markCode, at, 0).r; }
  if (a > 0.0 && code != 32u) {
    int k = code < 127u ? int(code) - 32 : code == 183u ? 95 : code == 176u ? 96 : 0;
    ivec2 in_ = ivec2(int(x - floor(float(c) * cell.x)), int(y - floor(float(r) * cell.y)));
    ivec3 q = ivec3(paint * 255.0 + 0.5) >> 5;
    int ph = int(texelFetch(weight, ivec2(q.r + q.g * 8 + q.b * 64, 0), 0).r) * phase.x * phase.y + c % phase.x + (r % phase.y) * phase.x;
    col = mix(col, paint, texelFetch(atlas, ivec2(k * slot.x + in_.x, ph * slot.y + in_.y), 0).a * min(a, 1.0));
  }
  o = vec4(col, 1.0);
}`;
  function Painter(host) {
    if (typeof document === "undefined" || typeof HTMLCanvasElement === "undefined" || !(host instanceof HTMLCanvasElement)) return null;
    const cv = document.createElement("canvas");
    const gl = cv.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
    if (!gl) return null;
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const U = name => gl.getUniformLocation(prog, name);
    /* the kinds of texture: [internal format, format, type]. Each texture keeps its own unit, bound once. */
    const KIND = {
      rgb: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], one: [gl.R32F, gl.RED, gl.FLOAT],
      code: [gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT], four: [gl.RGBA32F, gl.RGBA, gl.FLOAT], byte: [gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE]
    };
    const CELLS = [["tile", "rgb"], ["tileA", "one"], ["ink", "rgb"], ["inkA", "one"], ["inkCode", "code"], ["shade", "one"], ["markA", "one"], ["markCode", "code"]];
    const UNITS = [...CELLS.map(c => c[0]), "colEdge", "rowEdge", "atlas", "weight"];
    UNITS.forEach((name, j) => gl.uniform1i(U(name), j));
    const made = [];
    const texture = (unit, w, h, kind) => {
      if (made[unit]) gl.deleteTexture(made[unit]);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, made[unit] = gl.createTexture());
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      if (kind) gl.texStorage2D(gl.TEXTURE_2D, 1, KIND[kind][0], w, h);
    };
    const fill = (unit, w, h, kind, data) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, KIND[kind][1], KIND[kind][2], data); };
    const W = weights();
    texture(11, 512, 1, "byte"); fill(11, 512, 1, "byte", W.of);
    let ok = false, stale = true, G = null;
    /* a web font that arrives later changes the glyphs: draw the atlas again */
    document.fonts?.addEventListener?.("loadingdone", () => { stale = true; });

    /* how many cells until the grid falls on the same fraction of a pixel again (1 at a whole zoom), or 0 if not within eight */
    const period = v => { for (let n = 1; n <= 8; n++) if (Math.abs(n * v - Math.round(n * v)) < 1e-6) return n; return 0; };
    /* for each column or row, in device pixels: where the cell starts and ends, then where its tile does */
    const edges = (n, step, gap, dpr) => {
      const e = new Float32Array(n * 4);
      for (let j = 0; j < n; j++) e.set([Math.round(j * step * dpr), Math.round((j * step + step) * dpr), Math.round((j * step + gap) * dpr), Math.round((j * step + step - gap) * dpr)], j * 4);
      return e;
    };
    /* g: { cols, rows, cw, ch, dpr, gap, font }, with the host canvas already at its size */
    function fit(g) {
      const px = period(g.cw * g.dpr), py = period(g.ch * g.dpr), most = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      const sw = Math.ceil(g.cw * g.dpr) + 1, sh = Math.ceil(g.ch * g.dpr) + 1, n = GLYPHS.length + 1;
      ok = false;
      if (gl.isContextLost() || !px || !py || !host.width || !host.height || Math.max(host.width, host.height, n * sw, W.inks.length * px * py * sh, g.cols, g.rows) > most) return false;
      cv.width = host.width; cv.height = host.height;
      if (gl.drawingBufferWidth !== cv.width || gl.drawingBufferHeight !== cv.height) return false;
      gl.viewport(0, 0, cv.width, cv.height);
      /* the glyphs only change with their size or their place on the pixel grid, not with the window */
      if (!G || G.cw !== g.cw || G.ch !== g.ch || G.dpr !== g.dpr || G.font !== g.font) stale = true;
      G = { ...g, px, py, sw, sh, n };
      CELLS.forEach(([, kind], j) => texture(j, g.cols, g.rows, kind));
      texture(8, g.cols, 1, "four"); fill(8, g.cols, 1, "four", edges(g.cols, g.cw, g.gap, g.dpr));
      texture(9, g.rows, 1, "four"); fill(9, g.rows, 1, "four", edges(g.rows, g.ch, g.gap, g.dpr));
      gl.uniform2f(U("size"), cv.width, cv.height);
      gl.uniform2f(U("cell"), g.cw * g.dpr, g.ch * g.dpr);
      gl.uniform2i(U("grid"), g.cols, g.rows);
      gl.uniform2i(U("phase"), px, py);
      gl.uniform2i(U("slot"), sw, sh);
      return ok = true;
    }
    /* Every glyph once for each weight and each place a cell can fall on the pixel grid, drawn by the 2D canvas just as the pond would draw it there. */
    function drawAtlas() {
      const { cw, ch, dpr, px, py, sw, sh, n } = G, a = document.createElement("canvas");
      a.width = n * sw; a.height = W.inks.length * px * py * sh;
      const c = a.getContext("2d"), frac = v => v - Math.floor(v);
      c.font = G.font; c.textAlign = "center"; c.textBaseline = "middle";
      W.inks.forEach((ink, w) => { for (let v = 0; v < py; v++) for (let u = 0; u < px; u++) GLYPHS.forEach((code, j) => {
        const x = (j + 1) * sw, y = ((w * py + v) * px + u) * sh;
        c.fillStyle = ink;
        c.save();
        c.setTransform(1, 0, 0, 1, 0, 0); c.beginPath(); c.rect(x, y, sw, sh); c.clip();
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.fillText(String.fromCharCode(code), (x + frac(u * cw * dpr)) / dpr + cw / 2, (y + frac(v * ch * dpr)) / dpr + ch / 2);
        c.restore();
      }); });
      texture(10);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, a);
      stale = false;
    }
    const rgb3 = (name, n) => gl.uniform3f(U(name), (n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
    /* cells: the pond's arrays in the order of CELLS (colours as bytes); water, shadow and speck as packed colours. Returns the canvas holding the picture. */
    function paint(cells, water, shadow, speck) {
      if (!ok || gl.isContextLost()) return null;
      if (stale) drawAtlas();
      CELLS.forEach(([, kind], j) => fill(j, G.cols, G.rows, kind, cells[j]));
      rgb3("water", water); rgb3("shadow", shadow); rgb3("speck", speck);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return cv;
    }
    return { fit, paint, get ready() { return ok && !gl.isContextLost(); } };
  }

  /*
   * createPond({ canvas, palette, width?, height?, dpr?, dim?, reduce?, most?, gpu? })
   * palette() returns the colours: { water, ink, accent, koiLight, koiDark, dark }
   * dim() returns the title's box in canvas pixels, or null: the koi fade under it, and the letters take on their colour.
   * gpu: false keeps the graphics card out of it (see Painter); the picture is the same either way.
   */
  function createPond(opts) {
    const canvas = opts.canvas, ctx = canvas.getContext("2d");
    const brush = opts.gpu === false ? null : Painter(canvas);
    const reduce = !!opts.reduce;
    const MOST = Math.max(3, Math.round(opts.most || VARIETY.length));
    const N = 10, RAMP = " .:-=+*#%@", SUB = [0.25, 0.25, 0.75, 0.25, 0.25, 0.75, 0.75, 0.75];
    let vw = 0, vh = 0, dpr = 1, cw = 10, ch = 13, cols = 0, rows = 0, K = 1.85;
    let t = 0, simT = 0, paused = false;
    let P = null;
    let tileRGB, tileA, glyphRGB, glyphA, glyphCode, shade, wake, wakeTmp, tintRGB, tintA;
    /* for the painter: the water's mark on each cell, and the arrays it takes, in its order */
    let markA, markCode, cells, painted = false;
    const touched = [];
    let fish = [];
    let pads = [];
    let regrowAt = -1;
    const paws = [], rings = [], drops = [], food = [], bubbles = [], collapses = [];
    /* events for a film: { at, fn } run when the simulation passes them */
    const plan = [];
    let planAt = 0;
    /* Caustics: two drifting noise fields; where they meet, light gathers in a thin moving net, as on a pool floor. */
    const caus = (x, y) => 1 - Math.min(1, Math.abs(noise(x / 46 + t * 0.21, y / 46 - t * 0.13, 7) - noise(x / 39 - t * 0.17, y / 52 + t * 0.19, 11)) * 5.5);

    function makeFish() {
      fish = Array.from({ length: MOST }, (_, i) => varietyOf(i)).map((variety, i) => {
        const r = seeded("koi" + i);
        const right = i % 2 === 0, a = right ? (r() - 0.5) * 0.3 : Math.PI + (r() - 0.5) * 0.3;
        const L0 = 128 + r() * 52, seg = L0 / (N - 1);
        const nodes = new Float32Array(N * 2);
        for (let j = 0; j < N; j++) { nodes[j * 2] = -Math.cos(a) * seg * j; nodes[j * 2 + 1] = -Math.sin(a) * seg * j; }
        const seed = i * 97 + 13;
        return {
          variety, colour: COLOURS[i % 4], seen: 1, seed, marks: markings(variety, seed), a, nodes, seg, L0,
          cruise: 24 + r() * 12, nx: (i * 0.38 + 0.15) % 1, ny: 0.22 + r() * 0.56, depth: 0.35 + r() * 0.65, phase: r() * 6.28,
          beat: 0.5, turn: 0, flee: 0, fleeA: 0, seekX: 0, seekY: 0, seekFrom: 0, seekUntil: 0,
          /* feeding: how keen, how far it notices food, when it may eat again, how close to the surface */
          appetite: h2(seed, 5), fullUntil: 0, rise: 0, kick: 0, meal: null
        };
      });
    }

    function spawnPad(existing, regrow = null) {
      const w = Math.max(1, vw), h = Math.max(1, vh), k = K;
      const box = opts.dim ? opts.dim() : null;
      const cw0 = Math.min(w * 0.62, 760), ch0 = Math.min(h * 0.42, 340);
      const cLeft = box ? Math.min(box.left, (w - cw0) / 2) : (w - cw0) / 2;
      const cRight = box ? Math.max(box.right, (w + cw0) / 2) : (w + cw0) / 2;
      const cTop = box ? Math.min(box.top, (h - ch0) / 2) : (h - ch0) / 2;
      const cBottom = box ? Math.max(box.bottom, (h + ch0) / 2) : (h + ch0) / 2;

      const r0 = 33 + Math.random() * 5;
      const R = r0 * k;
      let best = null, bestScore = -Infinity;
      for (let attempt = 0; attempt < 48; attempt++) {
        const nx = 0.09 + Math.random() * 0.82;
        const ny = 0.11 + Math.random() * 0.78;
        const px = nx * w, py = ny * h;
        const clockD = Math.hypot(Math.max(cLeft - px, 0, px - cRight), Math.max(cTop - py, 0, py - cBottom)) - R;
        let padD = Infinity;
        for (const other of existing) {
          const d = Math.hypot(px - other.nx * w, py - other.ny * h) - (R + other.r0 * k);
          if (d < padD) padD = d;
        }
        const margin = Math.min(px - R, w - px - R, py - R, h - py - R);
        const score = Math.min(clockD - 24 * k, padD - 32 * k, margin);
        if (score > bestScore) { bestScore = score; best = { nx, ny }; }
        if (clockD > 24 * k && padD > 36 * k && margin > 8) break;
      }
      const rot = Math.random() * Math.PI * 2;
      const flower = Math.random() < 0.55 ? {
        color: Math.floor(Math.random() * 5),
        petals: 6 + Math.floor(Math.random() * 3),
        rot: Math.random() * Math.PI * 2,
        scale: 0.42 + Math.random() * 0.07,
        ang: rot + Math.PI + (Math.random() - 0.5) * 0.9,
        off: 0.08 + Math.random() * 0.13
      } : null;
      return {
        nx: best.nx, ny: best.ny, r0, rot,
        seed: Math.floor(Math.random() * 1e6),
        phase: Math.random() * Math.PI * 2,
        flower,
        wobble: { born: -99, power: 0, centerBias: 0, ix: 0, iy: 0, px: 0, py: 0, rotDir: 1 },
        lastClick: -99,
        sinking: null,
        collapsing: false,
        regrow
      };
    }

    /* 1–3 lily pads at random positions per tab, avoiding the center clock area and each other. */
    function makePads() {
      pads = [];
      regrowAt = -1;
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) pads.push(spawnPad(pads));
    }

    function size(w, h) {
      dpr = opts.dpr ? opts.dpr() : Math.min(4, global.devicePixelRatio || 1);
      vw = w; vh = h;
      cw = clamp(Math.round(vw / 150), 7, 10); ch = cw + 3; K = 1.85 * clamp(vw / 1000, 0.62, 1);
      canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
      cols = Math.ceil(vw / cw); rows = Math.ceil(vh / ch);
      const n = cols * rows;
      tileRGB = new Uint32Array(n); tileA = new Float32Array(n); glyphRGB = new Uint32Array(n); glyphA = new Float32Array(n);
      glyphCode = new Uint16Array(n); shade = new Float32Array(n); wake = new Float32Array(n); wakeTmp = new Float32Array(n);
      tintRGB = new Uint32Array(n); tintA = new Float32Array(n);
      touched.length = 0;
      painted = !!brush && brush.fit({ cols, rows, cw, ch, dpr, gap: cw * 0.05, font: `600 ${Math.round(ch * 0.74)}px ${MONO}` });
      if (painted) { markA = new Float32Array(n); markCode = new Uint16Array(n); cells = [new Uint8Array(tileRGB.buffer), tileA, new Uint8Array(glyphRGB.buffer), glyphA, glyphCode, shade, markA, markCode]; }
    }
    const count = () => Math.round(room(vw, vh, MOST));
    const headX = f => f.nx * vw, headY = f => f.ny * vh;

    function stamp(x, y, rad, amt) {
      const c = Math.floor(x / cw), r = Math.floor(y / ch);
      for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
        const cc = c + dc, rr = r + dr, d = Math.hypot(dc, dr * ch / cw);
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows || d > rad) continue;
        wake[rr * cols + cc] = Math.min(1, wake[rr * cols + cc] + amt * (1 - d / (rad + 1)));
      }
    }

    /* The nearest pellet this koi can see; pellets other koi already chose count as farther, so the shoal spreads out over the food. */
    function mealFor(f, list, hx, hy) {
      if (f.appetite < 0.18 || t < f.fullUntil) return null;
      let best = null, bd = (240 + 320 * f.appetite) * K;
      for (const p of list) {
        const d = Math.hypot(p.x - hx, p.y - hy) + p.claim * 60 * K;
        if (d < bd) { bd = d; best = p; }
      }
      if (best) best.claim++;
      return best;
    }

    function eat(p, f) {
      p.eaten = t;
      f.fullUntil = t + 0.3 + 0.5 * h2(f.seed, Math.round(t * 10));
      f.kick = 1;
      rings.push({ x: p.x, y: p.y, born: t, k: K * 0.7, small: true });
      stamp(p.x, p.y, 1, 0.6);
      for (let j = 0; j < 3; j++) bubbles.push({ x: p.x + (h2(p.seed, j) - 0.5) * 14 * K, y: p.y + (h2(p.seed, j + 9) - 0.5) * 10 * K, born: t + j * 0.09 });
    }

    function step(dt) {
      const zw = Math.max(1, vw), zh = Math.max(1, vh), k = K;
      const maxTilt = 1.0, yLo = 0.14, yHi = 1 - yLo;
      const menu = food.filter(p => p.eaten < 0 && t > p.land - 0.25 && t - p.land < FLOAT);
      for (const p of menu) p.claim = 0;
      const n = count();
      fish.forEach((f, i) => {
        /* A koi that comes or goes as the window is resized fades over half a second. */
        const want = i < n ? 1 : 0;
        f.seen = clamp(f.seen + Math.sign(want - f.seen) * dt * 2, Math.min(f.seen, want), Math.max(f.seen, want));
        const right = Math.cos(f.a) > 0, base = right ? 0 : Math.PI;
        f.beat = 0.5 + 0.5 * Math.sin(t * 0.45 + f.seed);
        let turn = Math.sin(t * 0.29 + f.seed) * 0.32 + Math.sin(t * 0.11 + f.seed * 1.7) * 0.22;
        if (f.ny < yLo) turn += right ? 0.7 : -0.7;
        if (f.ny > yHi) turn += right ? -0.7 : 0.7;
        const tilt = Math.atan2(Math.sin(f.a - base), Math.cos(f.a - base));
        if (Math.abs(tilt) > maxTilt) turn -= Math.sign(tilt) * 1.4;
        f.turn = lerp(f.turn, turn, Math.min(1, dt * 2));
        const hx = headX(f), hy = headY(f);
        /* A paw hit the water: dart away from it. Food: rise and race to it. Later the curious ones swim back to look. */
        let hurry = 1;
        f.meal = null;
        if (f.flee > 0.02) {
          const d = Math.atan2(Math.sin(f.fleeA - f.a), Math.cos(f.fleeA - f.a));
          f.turn = lerp(f.turn, clamp(d * 5, -4, 4), Math.min(1, dt * 8 * f.flee));
          hurry = 1 + 2.6 * f.flee;
          f.flee *= Math.exp(-1.3 * dt);
        } else if (menu.length && (f.meal = mealFor(f, menu, hx, hy))) {
          const p = f.meal, dist = Math.hypot(p.x - hx, p.y - hy);
          const d = Math.atan2(Math.sin(Math.atan2(p.y - hy, p.x - hx) - f.a), Math.cos(Math.atan2(p.y - hy, p.x - hx) - f.a));
          f.turn = lerp(f.turn, clamp(d * 3.6, -3.4, 3.4), Math.min(1, dt * 7));
          /* fast from afar, slower close in so it can turn onto the pellet */
          hurry = 1.2 + 1.3 * clamp(dist / (150 * k), 0, 1) * (Math.abs(d) < 1.1 ? 1 : 0.45);
          f.rise = Math.min(1, f.rise + dt * 1.6);
        } else if (t > f.seekFrom && t < f.seekUntil) {
          if (Math.hypot(f.seekX - hx, f.seekY - hy) < 26 * k) f.seekUntil = 0;
          else {
            const d = Math.atan2(Math.sin(Math.atan2(f.seekY - hy, f.seekX - hx) - f.a), Math.cos(Math.atan2(f.seekY - hy, f.seekX - hx) - f.a));
            f.turn = lerp(f.turn, clamp(d * 2.6, -2.4, 2.4), Math.min(1, dt * 3));
            hurry = 1.4;
          }
        }
        if (!f.meal) f.rise = Math.max(0, f.rise - dt * 0.3);
        hurry *= 1 + 0.9 * f.kick;
        f.kick *= Math.exp(-3.5 * dt);
        f.a += f.turn * dt;
        const speed = f.cruise * (0.65 + 0.7 * f.beat) * hurry;
        const dx = Math.cos(f.a) * speed * dt, dy = Math.sin(f.a) * speed * dt;
        f.nx += dx * k / zw;
        f.ny += dy * k / zh;
        /*
         * The head stays at the origin; the rest of the chain trails it. No joint
         * bends further than BEND, so a startled koi curls into a C and the tail
         * swings round after the head instead of folding the body over itself.
         */
        const nd = f.nodes;
        for (let j = 1; j < N; j++) { nd[j * 2] -= dx; nd[j * 2 + 1] -= dy; }
        let bx = -Math.cos(f.a), by = -Math.sin(f.a);
        for (let j = 1; j < N; j++) {
          const px = nd[(j - 1) * 2], py = nd[(j - 1) * 2 + 1];
          let vx = nd[j * 2] - px, vy = nd[j * 2 + 1] - py;
          const d = Math.hypot(vx, vy) || 1; vx /= d; vy /= d;
          const bend = Math.atan2(bx * vy - by * vx, bx * vx + by * vy);
          if (Math.abs(bend) > BEND) { const r = Math.sign(bend) * BEND, c = Math.cos(r), s = Math.sin(r); vx = bx * c - by * s; vy = bx * s + by * c; }
          nd[j * 2] = px + vx * f.seg; nd[j * 2 + 1] = py + vy * f.seg;
          bx = vx; by = vy;
        }
        f.phase += dt * (2.6 + 5 * f.beat) * (1 + 0.6 * f.kick);
        const m = (f.L0 * k * 1.45) / zw;
        if (f.nx > 1 + m) f.nx = -m;
        if (f.nx < -m) f.nx = 1 + m;
        /* the mouth reaches the pellet: one gulp */
        if (f.meal && Math.hypot(f.meal.x - headX(f), f.meal.y - headY(f)) < 14 * k) eat(f.meal, f);
        /* wake from the tail */
        if (f.seen > 0) {
          const tc = Math.floor((headX(f) + nd[(N - 1) * 2] * k) / cw), tr = Math.floor((headY(f) + nd[(N - 1) * 2 + 1] * k) / ch);
          if (tc >= 0 && tr >= 0 && tc < cols && tr < rows) wake[tr * cols + tc] = Math.min(1, wake[tr * cols + tc] + 0.18 * f.beat * dt * 30);
        }
      });
      /* wake: spreads a little and fades, the edge cells too: a neighbour beyond the edge counts as the cell
         itself, so a wake left by a koi passing the edge fades like any other instead of piling up there */
      const fade = Math.exp(-dt * 1.4);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = r * cols + c, w = wake[i];
        const n = (c > 0 ? wake[i - 1] : w) + (c < cols - 1 ? wake[i + 1] : w) + (r > 0 ? wake[i - cols] : w) + (r < rows - 1 ? wake[i + cols] : w);
        wakeTmp[i] = (w * 0.84 + n * 0.04) * fade;
      }
      [wake, wakeTmp] = [wakeTmp, wake];
    }

    /* ── rasterising one koi into the cell buffers ── */
    const spine = new Float32Array(N * 2), arc = new Float32Array(N);
    /* what sample() needs of the koi in hand, worked out once a koi instead of once a cell: each segment's start, vector, length squared and length, and each side's fin lean */
    const AX = new Float64Array(N - 1), AY = new Float64Array(N - 1), SX = new Float64Array(N - 1), SY = new Float64Array(N - 1), LEN2 = new Float64Array(N - 1), LEN = new Float64Array(N - 1);
    let cosL = 1, sinL = 0, cosR = 1, sinR = 0;
    function pose(flareL, flareR) {
      for (let n = 0; n < N - 1; n++) {
        const ax = spine[n * 2], ay = spine[n * 2 + 1], sx = spine[n * 2 + 2] - ax, sy = spine[n * 2 + 3] - ay, len2 = sx * sx + sy * sy || 1;
        AX[n] = ax; AY[n] = ay; SX[n] = sx; SY[n] = sy; LEN2[n] = len2; LEN[n] = Math.sqrt(len2);
      }
      cosL = Math.cos(finLean(flareL)); sinL = Math.sin(finLean(flareL)); cosR = Math.cos(finLean(flareR)); sinR = Math.sin(finLean(flareR));
    }
    let arcTotal = 1, S = 0, V = 0, D = 0, TX = 1, TY = 0, SEG = 0;
    function sample(px, py, L, flareL, flareR, from = 0, to = N - 2) {
      let best = Infinity, n = 0, u = 0, dot = 0;
      for (let j = from; j <= to; j++) {
        const dx = px - AX[j], dy = py - AY[j], sx = SX[j], sy = SY[j], d = dx * sx + dy * sy;
        /* how far along the segment the nearest point is: only a point between the two ends needs the division */
        const w = d <= 0 ? 0 : d >= LEN2[j] ? 1 : d / LEN2[j];
        const d2 = (dx - sx * w) ** 2 + (dy - sy * w) ** 2;
        if (d2 < best) { best = d2; n = j; u = w; dot = d; }
      }
      const sx = SX[n], sy = SY[n], len = LEN[n], raw = dot / LEN2[n], cross = sx * (py - AY[n]) - sy * (px - AX[n]);
      const sign = cross >= 0 ? 1 : -1;
      const past = n === N - 2 ? Math.max(0, raw - 1) * len : 0, ahead = n === 0 ? Math.max(0, -raw) * len : 0;
      TX = sx / len; TY = sy / len; SEG = n;
      D = Math.sqrt(best); S = (arc[n] + u * len) / arcTotal; V = D * sign;
      return sign > 0
        ? classify(S, D / L, past / L, flareL, cosL, sinL, ahead / L, Math.abs(cross) / len / L)
        : classify(S, D / L, past / L, flareR, cosR, sinR, ahead / L, Math.abs(cross) / len / L);
    }
    const lineGlyph = (dx, dy) => { const d = Math.hypot(dx, dy) || 1; return Math.abs(dy) < 0.38 * d ? "-" : Math.abs(dx) < 0.38 * d ? "|" : dx * dy > 0 ? "\\" : "/"; };

    function rasterize(f, dimAt) {
      const k = K, hx = headX(f), hy = headY(f), L = f.L0 * k;
      const swim = 0.25 + 0.9 * f.beat;
      for (let n = 0; n < N; n++) {
        const s = n / (N - 1), a = Math.max(0, n - 1), b = Math.min(N - 1, n + 1);
        let tx = f.nodes[a * 2] - f.nodes[b * 2], ty = f.nodes[a * 2 + 1] - f.nodes[b * 2 + 1];
        const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const off = L * 0.045 * (0.05 + 0.95 * Math.pow(s, 2.2)) * swim * Math.sin(f.phase - s * 4.6);
        spine[n * 2] = hx + f.nodes[n * 2] * k - ty * off;
        spine[n * 2 + 1] = hy + f.nodes[n * 2 + 1] * k + tx * off;
      }
      arc[0] = 0;
      for (let n = 1; n < N; n++) arc[n] = arc[n - 1] + Math.hypot(spine[n * 2] - spine[n * 2 - 2], spine[n * 2 + 1] - spine[n * 2 - 1]);
      arcTotal = arc[N - 1] || 1;
      const bank = clamp(f.turn * 0.5, -0.3, 0.3), scull = 0.15 * (1 - f.beat) * Math.sin(f.phase * 0.5);
      const flareL = 1 + scull - bank, flareR = 1 - scull + bank;
      pose(flareL, flareR);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let n = 0; n < N; n++) { x0 = Math.min(x0, spine[n * 2]); x1 = Math.max(x1, spine[n * 2]); y0 = Math.min(y0, spine[n * 2 + 1]); y1 = Math.max(y1, spine[n * 2 + 1]); }
      const reach = L * 0.27;
      const c0 = Math.max(0, Math.floor(Math.max(x0 - reach, 0) / cw)), c1 = Math.min(cols - 1, Math.floor(Math.min(x1 + reach, vw) / cw));
      const r0 = Math.max(0, Math.floor(Math.max(y0 - reach, 0) / ch)), r1 = Math.min(rows - 1, Math.floor(Math.min(y1 + reach, vh) / ch));
      if (c0 > c1 || r0 > r1) return;
      const diag = Math.hypot(cw, ch);
      /* A koi rising for food comes up toward the surface: brighter, its shadow further below it. */
      const depth = lerp(f.depth, 1, f.rise * 0.85);
      const Kc = P.koi[f.colour], alphaBase = (P.dark ? 0.82 : 0.9) * (0.55 + 0.45 * depth) * f.seen;
      const sdc = 1 + Math.round(depth * 2), sdr = 1 + Math.round(depth);
      const lx = -0.6, ly = -0.8;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = c * cw, y = r * ch;
          const got = sample(x + cw / 2, y + ch / 2, L, flareL, flareR);
          if (!got && D > L * (S > 0.4 && S < 0.62 ? 0.15 : 0.26) + diag) { c += Math.max(0, Math.floor((D - L * 0.26 - diag) / cw)); continue; }
          let kind = hit.kind, across = hit.across, rs = hit.rs, ra = hit.ra, s = S, v = V, tx = TX, ty = TY;
          const from = Math.max(0, SEG - 2), to = Math.min(N - 2, SEG + 2);
          let hits = got ? 1 : 0;
          const deep = got && kind === 1 && s > 0.05 && s < 0.7 && halfW(s) * L - D > diag * 0.4;
          if (deep) hits = 5;
          for (let q = 0; !deep && q < SUB.length; q += 2) {
            if (!sample(x + SUB[q] * cw, y + SUB[q + 1] * ch, L, flareL, flareR, from, to)) continue;
            if (hits === 0) { kind = hit.kind; across = hit.across; rs = hit.rs; ra = hit.ra; s = S; v = V; tx = TX; ty = TY; }
            hits++;
          }
          if (!hits) continue;
          const cover = hits / 5, i = r * cols + c, dim = dimAt(x + cw / 2, y + ch / 2);
          const side = v >= 0 ? 1 : -1;
          let tile = null, tA = 0, g = " ", gC = null, gA = 0;
          if (kind === 5) {
            g = lineGlyph(tx, ty); gC = Kc.fin; gA = 0.7 * alphaBase;
          } else if (kind === 2) {
            /* Fins and tail: see-through tiles with a ray glyph */
            const nx = -ty * side, ny = tx * side;
            g = lineGlyph(rs * tx + ra * nx, rs * ty + ra * ny);
            tile = Kc.fin; tA = (P.dark ? 0.26 : 0.42) * cover * alphaBase;
            gC = mul(Kc.fin, P.dark ? 1.1 : 0.8); gA = (P.dark ? 0.55 : 0.6) * alphaBase;
          } else {
            const nz = Math.sqrt(Math.max(0, 1 - across * across));
            const nxs = -ty * side * across, nys = tx * side * across;
            /* where the caustic net crosses a koi's back, its scales glint */
            const gl = sstep(0.62, 0.96, caus(x + cw / 2, y + ch / 2)) * nz;
            const lit = clamp(0.76 + 0.26 * nz + 0.2 * (nxs * lx + nys * ly) + 0.3 * gl, 0.62, 1.34);
            const sk = kind === 3 ? null : skin(f, s, v / L, across);
            const base = kind === 3 ? P.eye : sk === 1 ? Kc.red : sk === 2 ? Kc.black : Kc.white;
            tile = mul(base, lit); tA = (cover >= 0.6 ? 1 : cover * 1.4) * alphaBase;
            /* The koi's back as the title takes it on, before the dimming under the title: the red saddles most, then white or black by the theme. */
            if (kind !== 3) { tintRGB[i] = pack(tile); tintA[i] = tA * (sk === 1 ? 1 : sk === 2 ? (P.dark ? 0.4 : 0.6) : (P.dark ? 0.7 : 0.25)) * (1 + 0.6 * gl); }
            if (kind === 3) { g = "o"; gC = Kc.white; gA = 0.95 * alphaBase; }
            else {
              const idx = clamp(1 + Math.round((1.08 - lit) / 0.46 * 6) + (kind === 4 ? 2 : 0), 1, RAMP.length - 1);
              g = RAMP[idx]; gC = mul(base, P.dark ? (sk === 0 ? 0.55 : 1.35) : 0.5); gA = 0.62 * alphaBase;
              if (gl > 0.5 && kind !== 4) { g = "*"; gC = mixC(base, [255, 255, 255], 0.75); gA = (0.45 + 0.4 * gl) * alphaBase; }
            }
            if (cover >= 0.6) {
              const si = (r + sdr) * cols + (c + sdc);
              if (r + sdr < rows && c + sdc < cols) shade[si] = Math.max(shade[si], (P.dark ? 0.55 : 0.22) * (0.5 + 0.5 * depth) * dim * f.seen);
            }
          }
          if (!tileA[i] && !glyphA[i]) touched.push(i);
          if (tile) { tileRGB[i] = pack(tile); tileA[i] = tA * dim; }
          if (gC) { glyphRGB[i] = pack(gC); glyphA[i] = gA * dim; glyphCode[i] = g.charCodeAt(0); }
        }
      }
    }

    function padSample(lp, cx, cy, R, px, py, sx = 1, sy = 1, rotOff = 0) {
      const dx = (px - cx) / sx, dy = (py - cy) / sy, d = Math.hypot(dx, dy);
      if (d > R * 1.12) return null;
      const ang = Math.atan2(dy, dx), rot = lp.rot + rotOff;
      const da = Math.atan2(Math.sin(ang - rot), Math.cos(ang - rot));
      const wob = 1 + 0.045 * Math.sin(ang * 3 + lp.seed) + 0.025 * Math.cos(ang * 5 - lp.seed * 0.7);
      const outerR = R * wob;
      const rn = d / outerR;
      const notchHalf = 0.05 + 0.22 * sstep(0.06, 0.38, rn);
      const lobeDip = 0.09 * Math.exp(-(((Math.abs(da) - notchHalf) / 0.14) ** 2));
      const rimR = outerR * (1 - lobeDip);
      const inNotch = rn >= 0.08 && Math.abs(da) <= notchHalf;
      return { inside: d <= rimR && !inNotch, dx, dy, d, rn, da, rimR, notchHalf, inNotch };
    }

    function padEdgeDist(lp, cx, cy, R, px, py, sx = 1, sy = 1, rotOff = 0) {
      const dx = (px - cx) / sx, dy = (py - cy) / sy, d = Math.hypot(dx, dy);
      if (d > R * 1.6) return d - R;
      const ang = Math.atan2(dy, dx), rot = lp.rot + rotOff;
      const da = Math.atan2(Math.sin(ang - rot), Math.cos(ang - rot));
      const wob = 1 + 0.045 * Math.sin(ang * 3 + lp.seed) + 0.025 * Math.cos(ang * 5 - lp.seed * 0.7);
      const outerR = R * wob;
      const rn = d / outerR;
      const notchHalf = 0.05 + 0.22 * sstep(0.06, 0.38, rn);
      const lobeDip = 0.09 * Math.exp(-(((Math.abs(da) - notchHalf) / 0.14) ** 2));
      const rimR = outerR * (1 - lobeDip);
      if (rn >= 0.08 && Math.abs(da) <= notchHalf && d <= rimR) {
        return Math.max(0, d * Math.sin(notchHalf - Math.abs(da)) * 0.7);
      }
      return Math.max(0, d - rimR);
    }

    function flowerSample(fl, fx, fy, fR, px, py) {
      const fdx = px - fx, fdy = py - fy, fd = Math.hypot(fdx, fdy);
      if (fd > fR * 1.1) return null;
      const fang = Math.atan2(fdy, fdx);
      const pw = Math.abs(Math.cos((fang - fl.rot) * fl.petals * 0.5));
      const petalR = fR * (0.68 + 0.34 * Math.pow(pw, 0.75));
      return { inside: fd <= petalR, fdx, fdy, fd, pw, petalR, frn: fd / (petalR || 1) };
    }

    function padPose(lp) {
      let cx = lp.nx * vw + Math.sin(t * 0.55 + lp.phase) * 1.8 * K;
      let cy = lp.ny * vh + Math.cos(t * 0.42 + lp.phase * 1.3) * 1.2 * K;
      const R = lp.r0 * K;
      let sx = 1, sy = 1, rotOff = 0, env = 0, bounce = 0, rock = 0;
      const w = lp.wobble, age = t - w.born;
      if (w.power > 0 && age >= 0 && age < 2.8) {
        env = w.power * Math.exp(-1.9 * age);
        const freq = 14;
        bounce = -Math.cos(age * freq) * env;
        rock = Math.sin(age * freq * 0.82) * env;
        sx = 1 + 0.13 * bounce + 0.08 * rock * w.ix;
        sy = 1 + 0.13 * bounce - 0.08 * rock * w.iy;
        rotOff = 0.16 * rock * w.rotDir;
        cx += (w.ix * 6 + w.px * 4) * K * bounce + (w.iy * 3.5) * K * rock;
        cy += (w.iy * 6 + w.py * 4) * K * bounce - (w.ix * 3.5) * K * rock;
      }
      let sinkU = 0;
      if (lp.sinking) {
        sinkU = clamp((t - lp.sinking.born) / lp.sinking.dur, 0, 1);
        const e = sstep(0, 1, sinkU);
        const shrink = 1 - 0.36 * e;
        sx *= shrink; sy *= shrink;
        cy += 5 * K * e;
      }
      let regrowU = 1;
      if (lp.regrow) {
        regrowU = clamp((t - lp.regrow.born) / lp.regrow.dur, 0, 1);
        const bud = 0.18 + 0.82 * sstep(0, 1, regrowU);
        sx *= bud; sy *= bud;
      }
      return { cx, cy, R, sx, sy, rotOff, env, bounce, rock, sinkU, regrowU };
    }

    function rasterizePad(lp, pose) {
      const { cx, cy, R, sx, sy, rotOff, env, bounce, rock, sinkU, regrowU } = pose;
      const reach = R * 1.16 * Math.max(sx, sy, 1);
      const c0 = Math.max(0, Math.floor((cx - reach) / cw)), c1 = Math.min(cols - 1, Math.floor((cx + reach) / cw));
      const r0 = Math.max(0, Math.floor((cy - reach) / ch)), r1 = Math.min(rows - 1, Math.floor((cy + reach) / ch));
      if (c0 > c1 || r0 > r1) return;
      const lx = -0.6, ly = -0.8;
      const regrowAlpha = regrowU < 1 ? 0.25 + 0.75 * sstep(0, 0.75, regrowU) : 1;
      const alphaBase = (P.dark ? 0.9789 : 0.9858) * Math.pow(1 - sinkU, 1.15) * regrowAlpha;
      if (alphaBase <= 0.01) return;
      const lift = clamp(1 + bounce * 0.65, 0.35, 1.35);
      const sdc = Math.max(1, Math.round(2 * lift)), sdr = Math.max(0, Math.round(1 * lift));
      const vCount = 8, rot = lp.rot + rotOff;

      const fl = lp.flower, w = lp.wobble;
      const flBloom = regrowU < 1 ? sstep(0.42, 1, regrowU) : 1;
      const fx = fl ? cx + Math.cos(fl.ang + rotOff) * R * fl.off * sx + (bounce * 1.8 * w.px + rock * 2.4 * w.ix) * K : 0;
      const fy = fl ? cy + Math.sin(fl.ang + rotOff) * R * fl.off * sy + (bounce * 1.8 * w.py + rock * 2.4 * w.iy) * K : 0;
      const fR = fl && flBloom > 0.05 ? Math.max(cw * (regrowU < 1 ? 1.1 : 1.85), R * fl.scale * flBloom) * (1 + 0.08 * bounce) : 0;
      const fPal = fl ? P.flowers[fl.color % P.flowers.length] : null;

      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = c * cw, y = r * ch, mx = x + cw / 2, my = y + ch / 2;
          const got = padSample(lp, cx, cy, R, mx, my, sx, sy, rotOff);
          let hits = got && got.inside ? 1 : 0;
          for (let q = 0; q < SUB.length; q += 2) {
            const sub = padSample(lp, cx, cy, R, x + SUB[q] * cw, y + SUB[q + 1] * ch, sx, sy, rotOff);
            if (sub && sub.inside) hits++;
          }
          if (!hits) continue;

          const cover = hits / 5, i = r * cols + c;
          const dx = got ? got.dx : (mx - cx) / sx, dy = got ? got.dy : (my - cy) / sy;
          const d = Math.hypot(dx, dy) || 1;
          const rn = got ? got.rn : clamp(d / R, 0, 1);
          const da = got ? got.da : Math.atan2(Math.sin(Math.atan2(dy, dx) - rot), Math.cos(Math.atan2(dy, dx) - rot));
          const rimR = got ? got.rimR : R;
          const notchHalf = got ? got.notchHalf : 0.27;
          const nx = dx / d, ny = dy / d;
          const lightDot = nx * lx + ny * ly;
          const surfNoise = (noise(dx / (11 * K) + lp.seed, dy / (11 * K), lp.seed) - 0.5) * 0.14;
          const lit = clamp(0.88 + 0.16 * lightDot * rn + 0.08 * (1 - rn) + surfNoise + 0.12 * bounce, 0.7, 1.24);

          const nearRim = d > rimR - cw * 0.95;
          const nearNotch = rn > 0.16 && Math.abs(Math.abs(da) - notchHalf) * d < cw * 0.9;
          const veinDist = Math.abs(Math.sin((da - Math.PI) * vCount * 0.5)) * d;
          const onVein = !nearRim && !nearNotch && rn > 0.16 && veinDist < cw * 0.38;

          let leafTile = mul(mixC(P.pad.leaf, P.pad.hi, clamp(0.36 + 0.44 * lightDot * rn, 0, 1)), lit);
          if (d < cw * 0.85) leafTile = mixC(leafTile, P.pad.hub, 0.52);
          else if (nearRim || nearNotch) leafTile = mixC(leafTile, lightDot > 0 ? P.pad.hi : P.pad.edge, 0.44);
          if (bounce < -0.05) leafTile = mixC(leafTile, P.water, clamp(-bounce * 0.32, 0, 0.28));

          let g = " ", gC = P.pad.vein, gA = (P.dark ? 0.74 : 0.65) * alphaBase;
          if (d < cw * 0.85) {
            g = "*"; gC = P.pad.hub; gA = 0.86 * alphaBase;
          } else if (nearRim) {
            g = lineGlyph(-dy, dx);
            gC = lightDot > 0.1 ? P.pad.vein : P.pad.edge;
            gA = (P.dark ? 0.8 : 0.74) * alphaBase;
          } else if (nearNotch) {
            const sideA = rot + Math.sign(da) * 0.26;
            g = lineGlyph(Math.cos(sideA), Math.sin(sideA));
            gC = P.pad.edge; gA = 0.76 * alphaBase;
          } else if (onVein) {
            g = lineGlyph(dx, dy);
            gC = P.pad.vein; gA = (P.dark ? 0.64 : 0.58) * alphaBase;
          } else {
            const idx = clamp(1 + Math.round((1.12 - lit) / 0.42 * 5), 1, 6);
            g = RAMP[idx];
            gC = mul(P.pad.leaf, P.dark ? 1.42 : 0.58);
            gA = 0.52 * alphaBase;
          }
          if (env > 0.35 && nearRim && h2(c + Math.floor(t * 16), r) < env * 0.28) {
            g = "~"; gC = P.dot; gA = 0.82;
          }

          /* Gentle faded koi tint through the leaf, keeping the green clearly visible. */
          if (tintA[i] > 0) {
            const tc = tintRGB[i];
            const koiCol = [(tc >> 16) & 255, (tc >> 8) & 255, tc & 255];
            const kFade = clamp(tintA[i], 0, 1) * (P.dark ? 0.19 : 0.17);
            leafTile = mixC(leafTile, koiCol, kFade);
            gC = mixC(gC, koiCol, kFade * 0.45);
          }

          /* Water lily flower resting on top of the lily pad. */
          if (fl && fR > 0) {
            const fGot = flowerSample(fl, fx, fy, fR, mx, my);
            let fHits = fGot && fGot.inside ? 1 : 0;
            if (Math.hypot(mx - fx, my - fy) <= fR * 1.35) {
              for (let q = 0; q < SUB.length; q += 2) {
                const fSub = flowerSample(fl, fx, fy, fR, x + SUB[q] * cw, y + SUB[q + 1] * ch);
                if (fSub && fSub.inside) fHits++;
              }
            }
            if (fHits > 0) {
              const fCover = fHits / 5;
              const fdx = mx - fx, fdy = my - fy, fd = Math.hypot(fdx, fdy) || 1;
              const fDot = (fdx / fd) * lx + (fdy / fd) * ly;
              const frn = fGot ? fGot.frn : clamp(fd / fR, 0, 1);
              const pw = fGot ? fGot.pw : 0.5;
              const isCore = fd < Math.max(cw * 0.58, fR * 0.28);

              let fTile;
              if (isCore) {
                fTile = fPal.center;
              } else if (frn < 0.62) {
                fTile = mixC(fPal.deep, fPal.mid, clamp(0.45 + 0.35 * fDot + 0.2 * pw, 0, 1));
              } else {
                fTile = mixC(fPal.mid, fPal.tip, clamp(0.35 + 0.4 * pw + 0.25 * fDot, 0, 1));
              }
              leafTile = mixC(leafTile, fTile, clamp(fCover * 1.25, 0, 1));

              if (fCover >= 0.35) {
                if (isCore) {
                  g = "*";
                  gC = P.dark ? [255, 236, 156] : [172, 108, 22];
                  gA = 0.92;
                } else if (frn > 0.72) {
                  g = pw > 0.72 ? lineGlyph(fdx, fdy) : lineGlyph(-fdy, fdx);
                  gC = fPal.glyph;
                  gA = 0.82;
                } else {
                  g = pw > 0.55 ? "+" : ":";
                  gC = fPal.glyph;
                  gA = 0.66;
                }
              }
            } else if (Math.hypot(mx - fx, my - fy) < fR * 1.15) {
              leafTile = mul(leafTile, 0.84); // soft base shadow on the leaf under the flower
            }
          }

          if (regrowU < 1) {
            const surf = sstep(0, 0.8, regrowU);
            leafTile = mixC(P.water, leafTile, surf);
            gC = mixC(P.water, gC, surf);
          }
          if (sinkU > 0) {
            const sub = sstep(0, 1, sinkU);
            const wash = clamp((rn - (1 - sub * 1.15)) * 2.2, 0, 1);
            const deepWater = mul(P.water, P.dark ? 0.78 : 0.92);
            leafTile = mixC(leafTile, deepWater, clamp(sub * 0.72 + wash * 0.35, 0, 0.92));
            gC = mixC(gC, P.water, sub * 0.65);
            if (wash > 0.25 && h2(c + Math.floor(t * 18), r) < 0.48) { g = "~"; gC = P.dot; gA = 0.65 * (1 - sinkU * 0.6); }
          }

          const wasEmpty = !tileA[i] && !glyphA[i];
          if (wasEmpty) touched.push(i);

          if (!wasEmpty && tileA[i] > 0 && cover < 0.55) {
            const oc = tileRGB[i];
            const oldTile = [(oc >> 16) & 255, (oc >> 8) & 255, oc & 255];
            const bk = clamp(cover * 1.4, 0, 1);
            tileRGB[i] = pack(mixC(oldTile, leafTile, bk));
            tileA[i] = Math.max(tileA[i], bk * alphaBase);
          } else {
            tileRGB[i] = pack(leafTile);
            tileA[i] = (cover >= 0.6 ? 1 : cover * 1.4) * alphaBase;
          }

          if (g !== " " && (cover >= 0.4 || wasEmpty)) {
            glyphRGB[i] = pack(gC);
            glyphA[i] = gA * Math.min(1, cover * 1.35);
            glyphCode[i] = g.charCodeAt(0);
          }

          if (cover >= 0.6 && r + sdr < rows && c + sdc < cols) {
            const si = (r + sdr) * cols + (c + sdc);
            shade[si] = Math.max(shade[si], (P.dark ? 0.42 : 0.18) * (1 - sinkU) * (regrowU < 1 ? sstep(0.3, 1, regrowU) : 1));
          }
        }
      }
    }

    function rasterCollapses() {
      const foamHi = mixC(P.water, P.dot, P.dark ? 0.74 : 0.85);
      const foamMid = mixC(P.water, P.dot, P.dark ? 0.42 : 0.54);
      const deepWater = mul(P.water, P.dark ? 0.52 : 0.78);
      const crestGlyph = P.dark ? [255, 255, 255] : P.ink;

      for (const col of collapses) {
        const u = clamp((t - col.born) / col.dur, 0, 1);

        /* Rim splash jets pushing outward as the paw presses the pad down */
        const jU = clamp(u / 0.56, 0, 1);
        const jetFade = u < 0.58 ? Math.pow(1 - jU, 0.95) : 0;

        /* Water rushing inward over the sinking pad to fill the space left */
        const inU = clamp((u - 0.14) / 0.54, 0, 1);
        const rIn = col.R * 1.18 * (1 - sstep(0, 1, inU));
        const inFade = u > 0.14 && u < 0.74 ? Math.sin(inU * Math.PI) ** 0.75 : 0;

        /* Modest center rebound plop as the inward water meets */
        const wU = clamp((u - 0.46) / 0.42, 0, 1);
        const jetH = u > 0.46 && u < 0.88 ? 4 * wU * (1 - wU) * col.R * 0.72 : 0;
        const spireFade = u > 0.46 && u < 0.88 ? Math.sin(wU * Math.PI) ** 0.7 : 0;

        /* Brief dark depth hollow in the center right after the pad sinks */
        const holeFade = u > 0.18 && u < 0.68 ? Math.sin(((u - 0.18) / 0.5) * Math.PI) : 0;
        const rHole = col.R * 0.65 * (1 - 0.45 * clamp((u - 0.18) / 0.5, 0, 1));

        const reach = col.R * 2.05;
        const c0 = Math.max(0, Math.floor((col.x - reach) / cw)), c1 = Math.min(cols - 1, Math.floor((col.x + reach) / cw));
        const r0 = Math.max(0, Math.floor((Math.min(col.y, col.y - jetH) - reach) / ch)), r1 = Math.min(rows - 1, Math.floor((col.y + reach) / ch));

        for (let r = r0; r <= r1; r++) {
          for (let c = c0; c <= c1; c++) {
            const mx = c * cw + cw / 2, my = r * ch + ch / 2;
            const dx = mx - col.x, dy = my - col.y, d = Math.hypot(dx, dy);
            const ang = Math.atan2(dy, dx);
            const i = r * cols + c;

            if (holeFade > 0 && d < rHole && tileA[i] === 0) {
              const depth = (1 - d / rHole) * holeFade * 0.6;
              if (depth > 0.15) {
                if (!tileA[i] && !glyphA[i]) touched.push(i);
                tileRGB[i] = pack(deepWater);
                tileA[i] = Math.max(tileA[i], depth);
                shade[i] = Math.max(shade[i], depth * (P.dark ? 0.5 : 0.22));
              }
            }

            /* Keep early splash concentrated from the pad's rim outward so the sinking pad stays visible */
            const rimMask = u < 0.28 ? sstep(col.R * 0.48, col.R * 0.88, d) : 1;
            const jetWave = 0.5 + 0.5 * Math.sin(ang * 7 + col.seed) * Math.cos(ang * 3 - col.seed * 0.5);
            const rJet = col.R * (0.72 + (0.68 + 0.58 * jetWave) * sstep(0, 0.88, jU));
            const wJet = col.R * (0.24 + 0.14 * jetWave);
            const sJet = jetFade > 0 ? Math.max(0, 1 - Math.abs(d - rJet) / wJet) * jetFade * (0.55 + 0.55 * jetWave) * rimMask : 0;
            const sIn = inFade > 0 ? Math.max(0, 1 - Math.abs(d - rIn) / (col.R * 0.34)) * inFade * 0.92 : 0;

            let sSpire = 0;
            if (spireFade > 0 && my <= col.y + ch * 0.3 && my >= col.y - jetH - ch * 0.4) {
              const spireW = cw * (1.1 - 0.5 * ((col.y - my) / Math.max(1, jetH)));
              if (Math.abs(dx) <= spireW) sSpire = spireFade * (1 - Math.abs(dx) / (spireW + 1));
            }

            const raw = Math.max(sJet, sIn, sSpire);
            if (raw < 0.14) continue;
            const n = noise(mx / (9 * K) + col.seed, my / (9 * K) - t * 4.8, col.seed);
            const strength = clamp(raw * (sSpire > 0.35 ? 1.05 : 0.65 + 0.5 * n), 0, 1);
            if (strength < 0.16) continue;

            if (!tileA[i] && !glyphA[i]) touched.push(i);
            const crest = sSpire > 0.45 || strength > 0.6 || (sJet > 0.42 && Math.abs(d - rJet) < cw * 1.1);
            const fCol = crest ? foamHi : foamMid;
            const fA = strength * (crest ? 0.72 : 0.42);

            if (tileA[i] > 0) {
              const oc = tileRGB[i];
              const oldC = [(oc >> 16) & 255, (oc >> 8) & 255, oc & 255];
              tileRGB[i] = pack(mixC(oldC, fCol, clamp(fA * 0.95, 0, 0.85)));
              tileA[i] = Math.max(tileA[i], fA);
            } else {
              tileRGB[i] = pack(fCol);
              tileA[i] = fA;
            }

            let g;
            if (sSpire > 0.35) g = my < col.y - jetH + ch ? (wU < 0.5 ? "^" : "*") : "|";
            else if (sJet > sIn && sJet > 0.35) g = Math.abs(d - rJet) < cw * 1.0 ? (n > 0.5 ? "*" : "o") : lineGlyph(dx, dy);
            else g = crest ? (n > 0.5 ? "~" : "#") : (strength > 0.4 ? "o" : ":");

            glyphRGB[i] = pack(crest ? crestGlyph : P.dot);
            glyphA[i] = Math.max(glyphA[i], clamp(strength * 1.2, 0, 0.96));
            glyphCode[i] = g.charCodeAt(0);
          }
        }

        /* Scattered floating petals if the collapsed pad had a flower */
        if (col.flower && u > 0.12 && u < 0.98) {
          const fPal = P.flowers[col.flower.color % P.flowers.length];
          const pFade = Math.pow(1 - clamp((u - 0.3) / 0.68, 0, 1), 1.1);
          for (let k = 0; k < 5; k++) {
            const ang = (k / 5) * Math.PI * 2 + col.seed * 0.13 + h2(col.seed, k) * 0.9;
            const dist = col.R * (0.28 + (0.65 + 0.55 * h2(col.seed, k + 9)) * sstep(0.12, 0.95, u));
            const px = col.x + Math.cos(ang) * dist, py = col.y + Math.sin(ang) * dist;
            const c = Math.floor(px / cw), r = Math.floor(py / ch);
            if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
            const i = r * cols + c;
            if (!tileA[i] && !glyphA[i]) touched.push(i);
            tileRGB[i] = pack(fPal.mid);
            tileA[i] = Math.max(tileA[i], 0.62 * pFade);
            glyphRGB[i] = pack(fPal.tip);
            glyphA[i] = Math.max(glyphA[i], 0.88 * pFade);
            glyphCode[i] = (k % 2 ? "*" : ",").charCodeAt(0);
          }
        }
      }
    }

    /* ── the cat's paw ── */
    const water = (x, y) => !paused && !reduce && x >= 0 && x <= vw && y >= 0 && y <= vh;
    function collapsePad(lp, pose) {
      lp.sinking = { born: t, dur: 0.55 };
      lp.lastClick = -99;
      const seed = lp.seed ^ Math.round(t * 1000);
      collapses.push({
        x: pose.cx, y: pose.cy, R: pose.R, k: K, born: t, dur: 1.25, seed,
        flower: lp.flower ? { color: lp.flower.color } : null,
        plopped: false
      });
      stamp(pose.cx, pose.cy, 7, 1.0);
      /* Lots of ripples radiating outward from the sinking pad */
      rings.push({ x: pose.cx, y: pose.cy, born: t, k: K, small: false, boost: 1.25, hitPads: [lp] });
      rings.push({ x: pose.cx, y: pose.cy, born: t + 0.12, k: K, small: false, boost: 0.95 });
      rings.push({ x: pose.cx, y: pose.cy, born: t + 0.26, k: K, small: false, boost: 0.65 });
      rings.push({ x: pose.cx, y: pose.cy, born: t + 0.44, k: K, small: false, boost: 0.4 });

      for (let j = 0; j < 18; j++) {
        const ang = (j / 18) * Math.PI * 2 + (h2(seed, j) - 0.5) * 0.32;
        const rStart = pose.R * (0.45 + 0.45 * h2(seed, j + 20));
        const dist = (34 + 38 * h2(seed, j + 40)) * K;
        const x0 = pose.cx + Math.cos(ang) * rStart, y0 = pose.cy + Math.sin(ang) * rStart;
        drops.push({
          x0, y0, x1: x0 + Math.cos(ang) * dist, y1: y0 + Math.sin(ang) * dist,
          born: t + h2(seed, j + 60) * 0.07, dur: 0.34 + 0.18 * h2(seed, j + 80),
          arc: 14 + 14 * h2(seed, j + 140), k: K
        });
      }
      for (let j = 0; j < 12; j++) {
        const ang = h2(seed, j + 100) * Math.PI * 2;
        const rad = pose.R * 0.78 * Math.sqrt(h2(seed, j + 120));
        bubbles.push({ x: pose.cx + Math.cos(ang) * rad, y: pose.cy + Math.sin(ang) * rad, born: t + 0.16 + j * 0.045 });
      }
      const reach = 360 * K;
      for (let i = 0, n = count(); i < n; i++) {
        const f = fish[i], hx = headX(f), hy = headY(f);
        const d = Math.hypot(hx - pose.cx, hy - pose.cy);
        if (d < reach) {
          f.flee = Math.max(f.flee, 1.15 - (d / reach) * 0.65);
          f.fleeA = Math.atan2(hy - pose.cy, hx - pose.cx);
          f.kick = Math.max(f.kick, 0.8);
          f.seekUntil = 0;
        }
      }
    }

    /* A paw at (x, y): straight in from the nearer edge, top or bottom. */
    function poke(x, y) {
      if (!water(x, y)) return false;
      const k = K;
      let padHit = null;
      for (const lp of pads) {
        if (lp.sinking || lp.collapsing) continue;
        const pose = padPose(lp);
        const s = padSample(lp, pose.cx, pose.cy, pose.R, x, y, pose.sx, pose.sy, pose.rotOff);
        if (s && s.inside) {
          const centerBias = 1 - sstep(0.28, 0.88, s.rn);
          padHit = {
            lp, pose,
            power: 0.3 + 0.7 * centerBias,
            centerBias,
            dx: clamp(s.dx / pose.R, -1, 1),
            dy: clamp(s.dy / pose.R, -1, 1)
          };
          break;
        }
      }
      for (const lp of pads) if (!padHit || lp !== padHit.lp) lp.lastClick = -99;
      let collapse = false;
      if (padHit) {
        const lp = padHit.lp;
        if (t - lp.lastClick <= 0.45) {
          lp.collapsing = true;
          lp.lastClick = -99;
          collapse = true;
          const pending = paws.find(p => !p.hit && p.padHit && p.padHit.lp === lp);
          if (pending) {
            pending.collapse = true;
            if (t - pending.born < DIP - 0.08) pending.born = t - (DIP - 0.08);
            return true;
          }
        } else {
          lp.lastClick = t;
        }
      }
      if (!collapse && paws.length >= 3) return false;
      const fromTop = y <= vh - y;
      const ex = x, ey = fromTop ? -46 * k : vh + 46 * k;
      const born = collapse ? t - (DIP - 0.1) : t;
      /* which way it sways and shakes is left to chance */
      paws.push({ x, y, k, ex, ey, leg: 30, side: h2(Math.round(x), Math.round(y)) < 0.5 ? -1 : 1, born, hit: false, flung: false, drips: 0, padHit, collapse });
      return true;
    }
    /* Where a paw is in its catch: how far it is drawn back, how high, how it sways, how curled and how deep its toes are. */
    function pawState(p) {
      const a = t - p.born;
      /* two quick wet shakes as it leaves, turning the paw */
      const u = (a - SHAKE) / 0.3, shake = u > 0 && u < 1 ? 0.14 * Math.sin(u * 4 * Math.PI) * (1 - u) : 0;
      return { back: track(a, BACK), h: track(a, HIGH), swing: (track(a, SWAY) + shake) * p.side, curl: track(a, CURL), sink: track(a, SINK), squash: track(a, SQUASH), seen: track(a, SEEN) };
    }
    /* How far the tip reaches in paw units: curled toes fold under, so the paw gets shorter. */
    const tipOf = s => 5 - 4 * s.curl + HAND * 1.08;
    /* The paw on screen: the leg turns about a shoulder beyond the edge. Centre, axis u toward the toes, v across, size k; high up it looks bigger. */
    function pawPose(p) {
      const s = pawState(p), Kp = p.k * 1.9, arm = 120;
      let ux = p.x - p.ex, uy = p.y - p.ey;
      const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
      const c = Math.cos(s.swing), n = Math.sin(s.swing), dx = ux * c - uy * n, dy = ux * n + uy * c;
      const sx = p.x - ux * arm * Kp, sy = p.y - uy * arm * Kp, r = (arm - s.back) * Kp;
      return { ...s, ux: dx, uy: dy, vx: -dy, vy: dx, cx: sx + dx * r, cy: sy + dy * r, k: Kp * (1 + 0.5 * s.h) };
    }
    function splash(p) {
      p.hit = true;
      const s = pawPose(p), tip = tipOf(s) - 3, x = s.cx + s.ux * tip * s.k, y = s.cy + s.uy * tip * s.k;
      if (p.collapse && p.padHit) {
        collapsePad(p.padHit.lp, padPose(p.padHit.lp));
        return;
      }
      const boost = p.padHit ? p.padHit.centerBias : 0;
      if (p.padHit) {
        const h = p.padHit, w = h.lp.wobble;
        w.born = t;
        w.power = h.power;
        w.centerBias = h.centerBias;
        w.ix = h.dx;
        w.iy = h.dy;
        w.px = s.ux;
        w.py = s.uy;
        w.rotDir = p.side;
      }
      rings.push({ x, y, born: t, k: p.k, small: false, boost, hitPads: p.padHit ? [p.padHit.lp] : [] });
      if (boost > 0.45) rings.push({ x, y, born: t + 0.24, k: p.k, small: false, boost: boost * 0.6 });
      stamp(x, y, Math.round(4 + 3 * boost), 0.9 + 0.4 * boost);
      const reach = 280 * p.k;
      const near = fish.slice(0, count()).map(f => ({ f, d: Math.hypot(headX(f) - x, headY(f) - y), hx: headX(f), hy: headY(f) })).sort((a, b) => a.d - b.d);
      near.forEach(({ f, d, hx, hy }, i) => {
        if (d < reach) { f.flee = Math.max(f.flee, 1 - d / reach * 0.7); f.fleeA = Math.atan2(hy - y, hx - x); }
        /* the two curious ones come to look from either side, not at the same spot */
        if (i < 2) { const o = (i ? 1 : -1) * 34 * p.k; f.seekX = x - s.vx * o; f.seekY = y - s.vy * o; f.seekFrom = t + 1.3 + i * 0.5; f.seekUntil = f.seekFrom + 3.5; }
      });
    }
    /* The tugs stir the water in front of the curled toes. */
    function stir(p, dt) {
      const s = pawPose(p), tip = tipOf(s) + 2;
      stamp(s.cx + s.ux * tip * s.k, s.cy + s.uy * tip * s.k, 2, 4 * dt);
    }
    /* Flicking out of the water, the paw throws a few drops back toward the cat. */
    function fling(p) {
      p.flung = true;
      const s = pawPose(p), seed = Math.round(p.born * 1000);
      for (let j = 0; j < 5; j++) {
        const side = (j - 2) / 2, d = (30 + 36 * h2(j, seed)) * p.k;
        const x0 = s.cx + (s.ux * tipOf(s) + s.vx * side * 8) * s.k, y0 = s.cy + (s.uy * tipOf(s) + s.vy * side * 8) * s.k;
        drops.push({ x0, y0, x1: x0 - s.ux * d + s.vx * side * 18 * p.k, y1: y0 - s.uy * d + s.vy * side * 18 * p.k, born: t + j * 0.035, dur: 0.34 + 0.14 * h2(j + 7, seed), k: p.k });
      }
    }
    /* Each shake throws a drop off the side of the tip it swings toward. */
    function drip(p, dir) {
      const s = pawPose(p), a0 = tipOf(s) - 4, s0 = dir * 8, seed = Math.round(p.born * 1000) + p.drips;
      const x = s.cx + (s.ux * a0 + s.vx * s0) * s.k, y = s.cy + (s.uy * a0 + s.vy * s0) * s.k, d = (26 + 20 * h2(seed, 3)) * p.k;
      drops.push({ x0: x, y0: y, x1: x + s.vx * dir * d - s.ux * 8 * p.k, y1: y + s.vy * dir * d - s.uy * 8 * p.k, born: t, dur: 0.3, k: p.k });
    }
    /*
     * The paw is drawn the way the cat is: in cells half the pond's size, black
     * fur edged with ':' and a little '#%' texture. In paw units al runs toward
     * the toes and sd across: a round little hand on a round leg, its four toes
     * only drawn as four faint arcs along the tip.
     */
    function drawPaw(p) {
      const pose = pawPose(p), { ux, uy, vx, vy, cx, cy, k, h, sink, curl, squash, seen } = pose;
      /* squashed as it pushes in, stretched as it shoots and flicks: shorter and wider, or longer and narrower */
      const ka = k * (1 - 0.16 * squash), ks = k * (1 + 0.16 * squash);
      /* Curled toes fold under the tip, and their knuckles stand out a little more. */
      const cb = tipOf(pose) - HAND * 1.08, toe = 2.5 + 0.3 * curl, ring = HAND - toe - 1.1;
      const smin = (a, b, m) => { const q = Math.max(m - Math.abs(a - b), 0) / m; return Math.min(a, b) - q * q * m / 4; };
      let dist = 0;
      const part = (al, sd) => {
        /* a round little hand on a round leg, melted together */
        const leg = (al > cb ? Math.hypot(al - cb, sd) : Math.abs(sd)) - LEG, hand = Math.hypot((al - cb) / 1.08, sd) - HAND;
        dist = smin(leg, hand, 6);
        return dist > 0 ? -1 : al < -6 ? 0 : 1;
      };
      const fw = cw / 2, fh = ch / 2;
      /* the box the paw and its foreleg can cover */
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const al of [-p.leg - 1, 16]) for (const sd of [-11.5, 11.5]) {
        const x = cx + ux * al * ka + vx * sd * ks, y = cy + uy * al * ka + vy * sd * ks;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const i0 = Math.max(0, Math.floor(x0 / fw)), i1 = Math.min(Math.ceil(vw / fw), Math.ceil(x1 / fw));
      const j0 = Math.max(0, Math.floor(y0 / fh)), j1 = Math.min(Math.ceil(vh / fh), Math.ceil(y1 / fh));
      const nc = i1 - i0 + 1, nr = j1 - j0 + 1;
      if (nc <= 0 || nr <= 0) return;
      /* Each cell takes the part under its samples; a cell only partly covered is drawn fainter, so the toes stay round. */
      const g = new Int8Array(nc * nr).fill(-1), A = new Float32Array(nc * nr), C = new Float32Array(nc * nr);
      const reachCell = 0.6 * Math.hypot(fw, fh) / Math.min(ka, ks) + 0.3;
      const alOf = (x, y) => ((x - cx) * ux + (y - cy) * uy) / ka, sdOf = (x, y) => ((x - cx) * vx + (y - cy) * vy) / ks;
      for (let j = 0; j < nr; j++) for (let i = 0; i < nc; i++) {
        const x = (i0 + i) * fw, y = (j0 + j) * fh, ac = alOf(x + fw / 2, y + fh / 2);
        A[j * nc + i] = ac;
        if (ac < -p.leg - 1 || ac > 17 || Math.abs(sdOf(x + fw / 2, y + fh / 2)) > 13) continue;
        /* a cell well inside or outside needs no more samples than its centre */
        const vc = part(ac, sdOf(x + fw / 2, y + fh / 2));
        if (Math.abs(dist) > reachCell) { g[j * nc + i] = vc; C[j * nc + i] = vc >= 0 ? 1 : 0; continue; }
        let n = 0, top = -1;
        for (let q = 1; q < 6; q += 2) for (let r = 1; r < 6; r += 2) {
          const sx = x + q / 6 * fw, sy = y + r / 6 * fh, v = part(alOf(sx, sy), sdOf(sx, sy));
          if (v >= 0) { n++; if (top < 0 || v > 1) top = v; }
        }
        g[j * nc + i] = n >= 5 ? top : n ? -2 : -1;
        C[j * nc + i] = n / 9;
      }
      const at = (i, j) => i < 0 || j < 0 || i >= nc || j >= nr ? -1 : Math.max(-1, g[j * nc + i]);
      const wl = sink > 0 ? tipOf(pose) + 2 - 8 * sink : Infinity, halfU = 0.5 * (Math.abs(ux) * fw + Math.abs(uy) * fh) / ka;
      /* the foreleg fades out toward the bank the cat sits on */
      const fade = al => al < -8 ? Math.max(0, 1 - (-8 - al) / (p.leg - 8)) ** 1.5 : 1;
      /* The shadow falls on the water, offset more while the paw is high. */
      const sx = fw * (2 + Math.round(h * 8)), sy = fh * (2 + Math.round(h * 6));
      ctx.globalAlpha = (P.dark ? 0.5 : 0.24) * (1 - 0.5 * h) * seen;
      ctx.fillStyle = P.dark ? "#000" : css(pack(mul(P.water, 0.55)));
      ctx.beginPath();
      for (let j = 0; j < nr; j++) for (let i = 0; i < nc; i++) {
        const v = g[j * nc + i], al = A[j * nc + i];
        if (v >= 0 && fade(al) > 0.4 && al < wl) ctx.rect((i0 + i) * fw + sx, (j0 + j) * fh + sy, fw, fh);
      }
      ctx.fill();
      const fur = P.dark ? [16, 18, 21] : [16, 15, 14], tex = P.dark ? [44, 49, 54] : [54, 50, 46], rim = P.dark ? [150, 160, 166] : [85, 80, 74];
      /* On dark water the fur catches a little light along its edge, or the paw would vanish. Toes under the surface are seen through the water. */
      const lit = P.dark ? mixC(fur, rim, 0.22) : fur;
      const wet = [fur, rim, lit].map(c => css(pack(mixC(c, P.water, 0.3)))), dry = [fur, rim, lit].map(c => css(pack(c)));
      const texC = css(pack(tex)), dot = css(pack(P.dot));
      /* cell edges on whole device pixels, so faint cells do not overlap into a grid */
      const px = (n, s) => Math.round(n * s * dpr) / dpr;
      ctx.font = `600 ${(fh * 0.8).toFixed(1)}px ${MONO}`;
      /* The plain fur goes down first in one fill; the cells around it and their glyphs follow. */
      const solid = new Path2D(), marks = [];
      for (let j = 0; j < nr; j++) for (let i = 0; i < nc; i++) {
        const v = g[j * nc + i], al = A[j * nc + i], under = al > wl, f = fade(al);
        if (v === -1 || f <= 0) continue;
        const x = px(i0 + i, fw), y = px(j0 + j, fh), w = px(i0 + i + 1, fw) - x, hh = px(j0 + j + 1, fh) - y;
        const [furC, rimC, litC] = under ? wet : dry;
        const ns = [at(i - 1, j), at(i + 1, j), at(i, j - 1), at(i, j + 1)];
        const edge = ns.some(n => n < 0);
        if (v === -2) { ctx.globalAlpha = C[j * nc + i] * 1.3 * f * seen; ctx.fillStyle = furC; ctx.fillRect(x, y, w, hh); continue; }
        if (!under && f === 1 && !edge) solid.rect(x, y, w, hh);
        else { ctx.globalAlpha = (under ? 0.8 : 1) * f * seen; ctx.fillStyle = edge ? litC : furC; ctx.fillRect(x, y, w, hh); }
        const gx = x + fw / 2, gy = y + fh / 2;
        if (sink > 0 && Math.abs(al - wl) < halfU) marks.push(0.7, dot, "~", gx, gy);
        else if (edge) marks.push((P.dark ? 0.9 : 0.55) * f, rimC, ":", gx, gy);
        else if (!under && ((i0 + i) * 7 + (j0 + j) * 13) % 4 === 0) marks.push(0.45 * f, texC, (i0 + i + j0 + j) % 3 ? "#" : "%", gx, gy);
      }
      ctx.globalAlpha = seen; ctx.fillStyle = dry[0]; ctx.fill(solid);
      for (let m = 0; m < marks.length; m += 5) { ctx.globalAlpha = marks[m] * seen; ctx.fillStyle = marks[m + 1]; ctx.fillText(marks[m + 2], marks[m + 3], marks[m + 4]); }
      /* The four toes are only four faint arcs along the tip. */
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(0.8, 0.11 * k);
      ctx.strokeStyle = dry[1];
      for (const th of TOES) {
        const c = Math.cos(th), n = Math.sin(th), al = cb + ring * c * 1.08, sd = ring * n;
        const x = cx + ux * al * ka + vx * sd * ks, y = cy + uy * al * ka + vy * sd * ks, phi = Math.atan2(uy * c + vy * n, ux * c + vx * n);
        ctx.globalAlpha = (al + toe > wl ? 0.3 : 0.5) * seen;
        ctx.beginPath(); ctx.arc(x, y, toe * k, phi - 1.05, phi + 1.05); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    /* Drops in flight: the shadow parts from the drop and closes in again as it lands. */
    function rasterDrops() {
      for (const d of drops) {
        const u = (t - d.born) / d.dur;
        if (u < 0 || u >= 1) continue;
        const hh = 4 * u * (1 - u);
        const x = lerp(d.x0, d.x1, u), y = lerp(d.y0, d.y1, u) - (d.arc || 0) * hh * d.k;
        const c = Math.floor(x / cw), r = Math.floor(y / ch), i = r * cols + c;
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        if (!tileA[i] && !glyphA[i]) touched.push(i);
        const g = d.arc ? (hh > 0.65 ? "*" : hh > 0.3 ? "O" : "o") : (hh > 0.4 ? "o" : ".");
        glyphRGB[i] = pack(P.dot); glyphA[i] = d.arc ? 0.96 : 0.9; glyphCode[i] = g.charCodeAt(0);
        const sc = Math.round(hh * (d.arc ? 4 : 3)), sr = Math.round(hh * (d.arc ? 3 : 2) + ((d.arc || 0) * hh * d.k) / ch);
        const si = (r + sr) * cols + (c + sc);
        if ((sc || sr) && r + sr >= 0 && r + sr < rows && c + sc >= 0 && c + sc < cols) {
          shade[si] = Math.max(shade[si], P.dark ? 0.38 : 0.2);
        }
      }
    }
    /* Rings spreading from the dip: the first drawn with glyphs along the ring, a fainter second one behind it. A landing drop or pellet makes one small ring. */
    function ringAt(px, py) {
      let best = null;
      for (const g of rings) {
        const boost = g.boost || 0;
        const lifeMax = g.tiny ? 0.7 : g.small ? DROP_LIFE : RING_LIFE * (1 + 0.45 * boost);
        const age = t - g.born, life = 1 - age / lifeMax;
        if (life <= 0 || age < 0) continue;
        const dx = px - g.x, dy = py - g.y, d = Math.hypot(dx, dy);
        const countR = g.small ? 1 : boost > 0.35 ? 3 : 2;
        for (let j = 0; j < countR; j++) {
          const ag = age - j * (boost > 0.35 ? 0.3 : 0.38);
          if (ag <= 0) continue;
          const R = (g.small ? ag * 34 + 4 : ag * (74 + 26 * boost) + 26) * g.k;
          if (Math.abs(d - R) > cw * (0.62 + 0.24 * boost)) continue;
          const baseA = j === 0 ? (g.tiny ? 0.28 : g.small ? 0.45 : 0.62 + 0.22 * boost)
            : j === 1 ? (0.32 + 0.16 * boost) : (0.24 * boost);
          const a = life ** 1.5 * baseA;
          const glyph = g.tiny || j >= 2 || (j === 1 && boost <= 0.45) ? "·" : lineGlyph(-dy, dx);
          if (!best || a > best.a) best = { a, g: glyph };
        }
      }
      return best;
    }

    /* ── fish food ── */
    /* A handful tossed at (x, y): ten or so pellets spray out from the hand and land around it. */
    function feed(x, y) {
      if (!water(x, y)) return false;
      const k = K, seed = (Math.round(t * 1000) * 7919) ^ (Math.round(x) * 31 + Math.round(y) * 17);
      const n = 10 + Math.floor(h2(seed, 1) * 5);
      for (let j = 0; j < n; j++) {
        const a = h2(seed, j * 3 + 2) * Math.PI * 2, d = (12 + 46 * Math.sqrt(h2(seed, j * 3 + 3))) * k;
        const tx = clamp(x + Math.cos(a) * d, 6, vw - 6), ty = clamp(y + Math.sin(a) * d * 0.8, 6, vh - 6);
        const born = t + j * 0.012, dur = 0.28 + 0.2 * h2(seed, j * 3 + 4);
        food.push({ x0: x, y0: y, x: tx, y: ty, born, land: born + dur, seed: seed + j * 131, landed: false, eaten: -1, claim: 0 });
      }
      while (food.length > 90) food.shift();
      return true;
    }
    function stepFood(dt) {
      for (const p of food) {
        if (!p.landed && t >= p.land) { p.landed = true; rings.push({ x: p.x, y: p.y, born: t, k: K * 0.45, small: true, tiny: true }); stamp(p.x, p.y, 1, 0.25); }
        /* a floating pellet drifts a little on the surface */
        if (p.landed && p.eaten < 0) { p.x += Math.sin(t * 0.6 + p.seed) * 2.4 * K * dt; p.y += Math.cos(t * 0.45 + p.seed * 1.3) * 1.6 * K * dt; }
      }
      for (let j = food.length - 1; j >= 0; j--) {
        const p = food[j];
        if ((p.eaten >= 0 && t - p.eaten > 0.05) || (p.landed && t - p.land > FLOAT + SINKING)) food.splice(j, 1);
      }
      for (let j = bubbles.length - 1; j >= 0; j--) if (t - bubbles[j].born > 0.75) bubbles.splice(j, 1);
    }
    /* A pellet is a small warm-brown block with a lighter top edge and a shadow on the water. In the air it is bigger and its shadow lags behind. */
    function drawFood() {
      if (!food.length && !bubbles.length) return;
      const px = v => Math.round(v * dpr) / dpr;
      const body = css(pack(P.food)), top = css(pack(mixC(P.food, [255, 236, 200], 0.35))), shadow = P.dark ? "#000" : css(pack(mul(P.water, 0.5)));
      const pw = cw * 0.62, ph = ch * 0.48;
      for (const p of food) {
        if (t < p.born || p.eaten >= 0) continue;
        let x = p.x, y = p.y, hh = 0, a = 1, big = 1;
        if (!p.landed) { const u = clamp((t - p.born) / (p.land - p.born), 0, 1); x = lerp(p.x0, p.x, u); y = lerp(p.y0, p.y, u); hh = 4 * u * (1 - u); big = 1 + 0.9 * (1 - u); }
        else {
          const age = t - p.land;
          a = 1 - clamp((age - FLOAT) / SINKING, 0, 1);
          /* bobs as it lands */
          hh = age < 0.3 ? 0.25 * Math.sin(age / 0.3 * Math.PI) : 0;
        }
        const w = pw * big, h = ph * big, X = px(x - w / 2), Y = px(y - h / 2);
        ctx.globalAlpha = a * (P.dark ? 0.55 : 0.28);
        ctx.fillStyle = shadow;
        ctx.fillRect(px(X + pw * (0.7 + hh * 5)), px(Y + ph * (0.8 + hh * 4)), px(w), px(h));
        ctx.globalAlpha = a * (p.landed && t - p.land > FLOAT * 0.6 ? 0.85 : 1);
        ctx.fillStyle = body;
        ctx.fillRect(X, Y, px(w), px(h));
        ctx.fillStyle = top;
        ctx.fillRect(X, Y, px(w), px(Math.max(1, h * 0.34)));
      }
      /* a gulp leaves bubbles: o, then °, then a dot */
      if (bubbles.length) {
        ctx.font = `600 ${Math.round(ch * 0.74)}px ${MONO}`;
        ctx.fillStyle = css(pack(P.dot));
        for (const b of bubbles) {
          const u = (t - b.born) / 0.75;
          if (u < 0 || u >= 1) continue;
          ctx.globalAlpha = 0.85 * (1 - u * u);
          ctx.fillText(u < 0.35 ? "o" : u < 0.7 ? "°" : "·", b.x, b.y - u * ch * 0.8);
        }
      }
      ctx.globalAlpha = 1;
    }

    /* Moves the paws, drops, rings and food on by one step. */
    function stepPaws(dt) {
      for (const p of paws) {
        const a = t - p.born;
        if (!p.hit && a >= DIP) splash(p);
        if (a > PULL && a < FLICK - 0.02) stir(p, dt);
        if (!p.flung && a >= FLICK) fling(p);
        /* each shake throws a drop at its widest swing */
        if (p.drips < 3 && a >= SHAKE + 0.3 * (0.12 + p.drips * 0.25)) drip(p, (p.drips++ % 2 ? -1 : 1) * p.side);
      }
      for (let j = paws.length - 1; j >= 0; j--) if (t - paws[j].born >= END) paws.splice(j, 1);
      for (let j = drops.length - 1; j >= 0; j--) {
        const d = drops[j];
        if (t - d.born < d.dur) continue;
        rings.push({ x: d.x1, y: d.y1, born: t, k: d.k, small: true });
        stamp(d.x1, d.y1, 1, 0.5);
        drops.splice(j, 1);
      }
      for (let j = rings.length - 1; j >= 0; j--) {
        const r = rings[j];
        const boost = r.boost || 0;
        const lifeMax = r.tiny ? 0.7 : r.small ? DROP_LIFE : RING_LIFE * (1 + 0.45 * boost);
        const age = t - r.born;
        if (age >= lifeMax) { rings.splice(j, 1); continue; }
        if (!r.small && !r.tiny && r.hitPads && age > 0) {
          const life = 1 - age / lifeMax;
          if (life > 0.12) {
            const waveR = (age * (74 + 26 * boost) + 26) * r.k;
            for (const lp of pads) {
              if (lp.sinking || r.hitPads.includes(lp)) continue;
              const pose = padPose(lp);
              const dx = pose.cx - r.x, dy = pose.cy - r.y, dist = Math.hypot(dx, dy);
              if (waveR >= dist - pose.R * 0.92) {
                r.hitPads.push(lp);
                const maxP = boost > 1 ? 0.58 : 0.34;
                const wavePower = clamp((boost > 1 ? 0.44 : 0.28) * life * (1 + 0.3 * boost), 0.08, maxP);
                const w = lp.wobble, curAge = t - w.born;
                const curEnv = (w.power > 0 && curAge >= 0 && curAge < 2.8) ? w.power * Math.exp(-1.9 * curAge) : 0;
                if (wavePower > curEnv * 0.9) {
                  const invD = 1 / (dist || 1), ux = dx * invD, uy = dy * invD;
                  w.born = t;
                  w.power = wavePower;
                  w.centerBias = 0;
                  w.ix = -ux * 0.65;
                  w.iy = -uy * 0.65;
                  w.px = -ux * 0.5;
                  w.py = -uy * 0.5;
                  w.rotDir = h2(Math.round(r.x), Math.round(pose.cx)) < 0.5 ? -1 : 1;
                }
              }
            }
          }
        }
      }
      for (let j = pads.length - 1; j >= 0; j--) {
        const lp = pads[j];
        if (lp.regrow && t - lp.regrow.born >= lp.regrow.dur) lp.regrow = null;
        if (lp.sinking && t - lp.sinking.born >= lp.sinking.dur) pads.splice(j, 1);
      }
      if (pads.length === 0) {
        if (regrowAt < 0) regrowAt = t + 25 + Math.random() * 5;
        else if (t >= regrowAt) {
          const bud = spawnPad(pads, { born: t, dur: 4.5 });
          pads.push(bud);
          regrowAt = -1;
          rings.push({ x: bud.nx * Math.max(1, vw), y: bud.ny * Math.max(1, vh), born: t, k: K * 0.65, small: true, tiny: true });
        }
      } else {
        regrowAt = -1;
      }
      for (let j = collapses.length - 1; j >= 0; j--) {
        const col = collapses[j], u = (t - col.born) / col.dur;
        if (!col.plopped && u >= 0.82) {
          col.plopped = true;
          rings.push({ x: col.x, y: col.y, born: t, k: col.k, small: true });
          stamp(col.x, col.y, 3, 0.75);
        }
        if (u >= 1) collapses.splice(j, 1);
      }
    }

    /* One fixed step of the whole pond. */
    function advance(dt) {
      t += dt;
      step(dt);
      stepPaws(dt);
      stepFood(dt);
    }

    /* ── colours ── */
    function colors() {
      const c = opts.palette();
      const dark = !!c.dark, water = rgb(c.water), accent = rgb(c.accent), light = rgb(c.koiLight), black = rgb(c.koiDark), ink = rgb(c.ink);
      P = {
        dark, water, ink,
        white: dark ? light : mixC(light, [255, 255, 255], 0.4),
        red: dark ? mixC(accent, [232, 92, 52], 0.5) : mixC(accent, [214, 72, 34], 0.7),
        black: dark ? mixC(black, [0, 0, 0], 0.2) : black,
        eye: dark ? [16, 15, 14] : [30, 27, 24],
        /* fins read by value, as grey sharks do: lighter than dark water, darker than light water */
        fin: dark ? mixC(light, water, 0.25) : mixC(water, black, 0.34),
        dot: dark ? light : ink,
        food: dark ? [206, 142, 74] : [150, 92, 40],
        pad: dark ? {
          leaf: mixC([54, 114, 74], water, 0.08),
          hi: mixC([94, 158, 102], water, 0.05),
          vein: mixC([126, 180, 124], light, 0.14),
          edge: mixC([34, 74, 48], water, 0.12),
          hub: [148, 182, 116]
        } : {
          leaf: mixC([114, 150, 102], water, 0.08),
          hi: mixC([152, 184, 134], water, 0.05),
          vein: mixC([68, 104, 62], ink, 0.12),
          edge: mixC([54, 86, 48], ink, 0.16),
          hub: [142, 152, 86]
        },
        flowers: dark ? [
          { mid: [228, 128, 156], tip: [250, 192, 210], deep: [184, 76, 114], glyph: [255, 224, 234], center: [242, 198, 86] },
          { mid: [232, 228, 218], tip: [252, 250, 244], deep: [192, 184, 174], glyph: [255, 255, 252], center: [240, 192, 74] },
          { mid: [236, 204, 88],  tip: [252, 234, 148], deep: [198, 150, 44],  glyph: [255, 244, 188], center: [222, 126, 46] },
          { mid: [238, 146, 108], tip: [252, 198, 168], deep: [196, 94, 64],   glyph: [255, 222, 202], center: [244, 204, 92] },
          { mid: [188, 158, 226], tip: [224, 206, 248], deep: [140, 106, 186], glyph: [242, 232, 255], center: [242, 202, 92] }
        ] : [
          { mid: [224, 112, 144], tip: [246, 174, 194], deep: [172, 62, 98],   glyph: [138, 42, 74],   center: [224, 168, 46] },
          { mid: [242, 238, 228], tip: [255, 253, 248], deep: [208, 198, 184], glyph: [142, 128, 112], center: [224, 164, 42] },
          { mid: [234, 192, 62],  tip: [250, 222, 118], deep: [184, 134, 28],  glyph: [136, 88, 18],   center: [198, 92, 32] },
          { mid: [234, 132, 92],  tip: [248, 182, 148], deep: [182, 82, 48],   glyph: [142, 52, 28],   center: [222, 164, 44] },
          { mid: [174, 138, 214], tip: [212, 188, 240], deep: [126, 88, 170],  glyph: [86, 56, 128],   center: [222, 168, 46] }
        ]
      };
      const scheme = (red, white, black) => ({ red, white, black, fin: dark ? mixC(white, water, 0.25) : P.fin });
      P.koi = {
        course: scheme(P.red, P.white, P.black),
        vermilion: scheme([214, 58, 36], [246, 242, 234], [24, 22, 20]),
        gold: scheme([230, 164, 52], [222, 228, 232], [98, 74, 42]),
        sakura: scheme([238, 132, 128], [250, 240, 228], [66, 60, 70])
      };
    }

    function render() {
      for (const i of touched) { tileA[i] = 0; glyphA[i] = 0; tintA[i] = 0; }
      touched.length = 0;
      shade.fill(0);
      const padPos = pads.map(lp => ({ lp, ...padPose(lp) }));
      /* Koi fade under the title and lily pads, then ease back up after crossing them. */
      const box = opts.dim ? opts.dim() : null, pad = cw * 8, padFade = cw * 4.5;
      const dimAt = (x, y) => {
        let dMin = 1;
        if (box) {
          const d = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
          dMin = 0.1 + 0.9 * sstep(0, pad, d);
        }
        for (const p of padPos) {
          const raw = 0.12 + 0.88 * sstep(0, padFade, padEdgeDist(p.lp, p.cx, p.cy, p.R, x, y, p.sx, p.sy, p.rotOff));
          const vis = (1 - p.sinkU) * (p.regrowU < 1 ? sstep(0.15, 0.9, p.regrowU) : 1);
          const pd = lerp(1, raw, vis);
          if (pd < dMin) dMin = pd;
        }
        return dMin;
      };
      const order = fish.filter(f => f.seen > 0).sort((a, b) => a.depth - b.depth);
      for (const f of order) rasterize(f, dimAt);
      for (const p of padPos) rasterizePad(p.lp, p);
      rasterDrops();
      rasterCollapses();

      const picture = painted ? brushed() : null;
      if (picture) {
        /* the painter's picture, pixel for pixel, then the state the food and the paw draw in */
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.drawImage(picture, 0, 0);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
      } else byHand();
      drawFood();
      for (const p of paws) drawPaw(p);
      ctx.globalAlpha = 1;
    }

    /* The water's own mark on an open cell: a ring, a wake, the caustic net or a spark. Returns how strong it is (0 for none); the glyph is left in MARK. */
    let MARK = "";
    function mark(i, c, r, x, y) {
      if (rings.length) { const g = ringAt(x, y); if (g) { MARK = g.g; return g.a; } }
      const w = wake[i];
      if (w > 0.03) { MARK = w > 0.25 ? ":" : "·"; return Math.min(0.5, w * 1.2); }
      /* the caustic net on open water, as faint strokes that drift and fold */
      const cl = caus(x, y);
      if (cl > 0.8) { MARK = cl > 0.94 ? "~" : cl > 0.87 ? "-" : "·"; return (cl - 0.8) * 1.3; }
      const h = h2(c, r);
      if (h < 0.022) { MARK = "·"; return 0.1 + 0.12 * (0.5 + 0.5 * Math.sin(t * 0.9 + h * 900)); }
      return 0;
    }

    /* The cells handed to the painter: the water's marks go into arrays, where the other way draws them straight onto the canvas. */
    function brushed() {
      for (let r = 0, i = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++, i++) {
          const a = tileA[i] > 0 || glyphA[i] > 0 ? 0 : mark(i, c, r, c * cw + cw / 2, r * ch + ch / 2);
          markA[i] = a;
          if (a > 0) markCode[i] = MARK.charCodeAt(0);
        }
      }
      return brush.paint(cells, pack(P.water), P.dark ? 0 : pack(mul(P.water, 0.55)), pack(P.dot));
    }

    /* The cells painted by the pond itself, one canvas call each. */
    function byHand() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = css(pack(P.water));
      ctx.fillRect(0, 0, vw, vh);
      ctx.font = `600 ${Math.round(ch * 0.74)}px ${MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const dot = css(pack(P.dot)), shadeFill = P.dark ? "#000" : css(pack(mul(P.water, 0.55)));
      /* cell edges land on whole device pixels, so tiles stay crisp at any zoom */
      const snap = v => Math.round(v * dpr) / dpr, gap = cw * 0.05;
      /*
       * Every rectangle first, then every glyph. Each glyph stays inside its own cell, so the picture is the
       * same as drawing cell by cell, but the GPU gets a few long runs of one kind instead of thousands of switches.
       */
      ctx.fillStyle = shadeFill;
      for (let i = 0; i < shade.length; i++) {
        if (!(shade[i] > 0)) continue;
        const x = (i % cols) * cw, y = ((i / cols) | 0) * ch;
        ctx.globalAlpha = shade[i]; ctx.fillRect(snap(x), snap(y), snap(x + cw) - snap(x), snap(y + ch) - snap(y));
      }
      let fill = -1;
      for (const i of touched) {
        if (!(tileA[i] > 0)) continue;
        const x = (i % cols) * cw, y = ((i / cols) | 0) * ch, x0 = snap(x + gap), y0 = snap(y + gap);
        if (tileRGB[i] !== fill) { fill = tileRGB[i]; ctx.fillStyle = css(fill); }
        ctx.globalAlpha = tileA[i]; ctx.fillRect(x0, y0, snap(x + cw - gap) - x0, snap(y + ch - gap) - y0);
      }
      ctx.fillStyle = dot;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c, x = c * cw + cw / 2, y = r * ch + ch / 2;
          if (tileA[i] > 0 || glyphA[i] > 0) continue;
          const a = mark(i, c, r, x, y);
          if (a > 0) { ctx.globalAlpha = a; ctx.fillText(MARK, x, y); }
        }
      }
      fill = -1;
      for (const i of touched) {
        if (!(glyphA[i] > 0) || glyphCode[i] === 32) continue;
        if (glyphRGB[i] !== fill) { fill = glyphRGB[i]; ctx.fillStyle = css(fill); }
        ctx.globalAlpha = glyphA[i]; ctx.fillText(String.fromCharCode(glyphCode[i]), (i % cols) * cw + cw / 2, ((i / cols) | 0) * ch + ch / 2);
      }
    }

    /* From scratch: the shoal, then a few seconds of swimming so it starts in natural curves. */
    function reset() {
      regrowAt = -1;
      makeFish();
      makePads();
      paws.length = rings.length = drops.length = food.length = bubbles.length = collapses.length = 0;
      wake.fill(0); wakeTmp.fill(0);
      t = 0;
      const n = count();
      fish.forEach((f, i) => { f.seen = i < n ? 1 : 0; });
      for (let j = 0; j < 90; j++) { t += 1 / 30; step(1 / 30); }
      simT = 0; planAt = 0;
    }

    /* Film mode: the pond at film time T, stepped forward in fixed steps; the same T always gives the same frame. draw = false only steps it. */
    function seek(T, draw = true) {
      if (!fish.length || T < simT - 1e-6) reset();
      while (simT + STEP <= T + 1e-6) {
        simT += STEP;
        while (planAt < plan.length && plan[planAt].at <= simT + 1e-6) plan[planAt++].fn();
        advance(STEP);
      }
      if (draw) render();
    }

    /*
     * Live mode: one animation frame. The pond moves at the display's rate.
     * While something is happening (a paw, food, a koi darting off or coming
     * back to look) it draws a frame at most every 12 ms: a 60 Hz screen gets
     * every frame, a 120 Hz screen every other one. Left alone the koi only
     * drift, a character cell changes a few times a second, and a frame every
     * 30 ms shows the same pond for half the work: a new tab stays open far
     * longer than anyone plays with it. A slow machine simply gets fewer
     * frames from the browser; the time a draw call takes is no guide, as it
     * includes waiting for the GPU to finish the frame before.
     */
    const BUSY = 12, CALM = 30, SETTLE = 2000;
    let last = 0, drawn = 0, stirred = -SETTLE, running = false, dirty = true;
    const lively = () => paws.length > 0 || drops.length > 0 || rings.length > 0 || food.length > 0 || bubbles.length > 0 ||
      fish.some(f => f.seen > 0 && (f.flee > 0.02 || f.kick > 0.02 || (t > f.seekFrom && t < f.seekUntil)));
    function frame(now) {
      if (!running) return;
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      const moving = !paused && !reduce;
      if (moving && dt > 0) advance(dt);
      if (!moving && !dirty) return;
      /* full rate for two seconds after the last of it, so the water has settled before the pond slows */
      if (lively()) stirred = now;
      if (now - drawn < (now - stirred < SETTLE ? BUSY : CALM) && !dirty) return;
      dirty = false;
      drawn = now;
      render();
    }

    return {
      size(w, h) { size(w, h); colors(); dirty = true; },
      colors() { colors(); dirty = true; },
      reset,
      start() {
        reset();
        running = true;
        requestAnimationFrame(now => { last = now; frame(now); });
      },
      stop() { running = false; },
      seek,
      /* film events: at simulation time `at`, run fn */
      at(at, fn) { plan.push({ at, fn }); plan.sort((a, b) => a.at - b.at); return this; },
      paw: (x, y) => poke(x, y),
      feed: (x, y) => feed(x, y),
      pause(v) { paused = v === undefined ? !paused : !!v; dirty = true; return paused; },
      get paused() { return paused; },
      get time() { return t; },
      /* whether the graphics card is painting the cells */
      get gpu() { return painted && brush.ready; },
      /* for tests: the koi and the food */
      get fish() { return fish; },
      get food() { return food; },
      render() { render(); },
      /* The colour of the koi under canvas point (x, y), as [r, g, b, weight], or null: the title takes it on. */
      tint(x, y) {
        const c = Math.floor(x / cw), r = Math.floor(y / ch), i = r * cols + c;
        if (c < 0 || r < 0 || c >= cols || r >= rows || !(tintA[i] > 0)) return null;
        const n = tintRGB[i];
        return [n >> 16, (n >> 8) & 255, n & 255, tintA[i]];
      },
      /* The water's light at canvas point (x, y), 0 to 1, from the caustic net: the title catches it as it plays over. */
      light: (x, y) => caus(x, y)
    };
  }

  /*
   * A word drawn in character cells like the koi. The letters are sampled from
   * the real font outline. A cell the outline crosses gets a stroke along it
   * (| / - \, from the coverage gradient), moved a little toward the ink, so
   * the contour reads as one clean line; a cell inside a stroke is a tile with
   * a glyph pressed into it in the water's colour. A koi passing under takes
   * the cell to its colour, and where the caustic net crosses, the cell
   * brightens. A blurred glow canvas behind the letters carries that light.
   * New cells flicker through random glyphs and settle into the word; when the
   * text changes (the clock ticks), only the cells that changed flicker.
   *
   * spec() returns { text, font, cw, ch, maxW, tone, edge, glow }. look.tint(x, y)
   * and look.light(x, y) give the koi colour and the water's light under a cell
   * centre, in viewport pixels (a full-window pond's own). The colours are read from CSS:
   * --title-from, --title-to (left to right), --title-glow and --pond.
   */
  function AsciiMark(canvas, spec, look = {}) {
    const ctx = canvas.getContext("2d");
    const NOISE = "/\\|=+*%#@", EDGE = " |/-\\";
    let cols = 0, rows = 0, cw = 6, ch = 8, cov = null, born = null, edge = null, ex = null, ey = null;
    let tone = 1, glowK = 0, ready = false, dpr = 1, glow = null, gctx = null, gimg = null;
    /* the glyphs of one frame, drawn after the tiles */
    const Q = { g: [], x: [], y: [], a: [], f: [] };
    async function build(now) {
      const o = spec();
      cw = o.cw; ch = o.ch; tone = o.tone || 1; glowK = o.glow || 0;
      try { await document.fonts.load(o.font, o.text); } catch (e) { /* draw with the fallback font */ }
      const m = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      m.font = o.font;
      const met = m.measureText(o.text);
      const asc = Math.ceil(met.actualBoundingBoxAscent), desc = Math.ceil(met.actualBoundingBoxDescent);
      const left = Math.ceil(met.actualBoundingBoxLeft), tw = Math.ceil(met.actualBoundingBoxLeft + met.actualBoundingBoxRight);
      const pad = Math.ceil(asc * 0.05), mw = Math.max(1, tw + pad * 2), mh = Math.max(1, asc + desc + pad * 2);
      m.canvas.width = mw; m.canvas.height = mh;
      m.font = o.font; m.fillStyle = "#000";
      m.fillText(o.text, pad + left, pad + asc);
      const data = m.getImageData(0, 0, mw, mh).data;
      const s = Math.min(1, o.maxW / mw);
      const nc = Math.ceil(mw * s / cw), nr = Math.ceil(mh * s / ch);
      /* a window with no width yet (a hidden or prerendered tab): nothing to draw until it is resized */
      if (!nc || !nr) { ready = false; return; }
      const next = new Float32Array(nc * nr);
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
        let a = 0;
        for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
          const px = Math.min(mw - 1, ((c + (i + 0.5) / 3) * cw / s) | 0), py = Math.min(mh - 1, ((r + (j + 0.5) / 3) * ch / s) | 0);
          a += data[(py * mw + px) * 4 + 3];
        }
        next[r * nc + c] = a / (9 * 255);
      }
      /* the same grid: only cells that changed settle again */
      if (cov && nc === cols && nr === rows) for (let i = 0; i < next.length; i++) { if (Math.abs(next[i] - cov[i]) > 0.08) born[i] = now; }
      else born = new Float32Array(nc * nr).fill(now);
      cols = nc; rows = nr; cov = next;
      /* the outline: a stroke by the direction of the coverage gradient; thin serif hairlines keep theirs down to 6 % coverage */
      edge = null;
      if (o.edge) {
        edge = new Uint8Array(cols * rows); ex = new Float32Array(cols * rows); ey = new Float32Array(cols * rows);
        const at = (c, r) => c < 0 || r < 0 || c >= cols || r >= rows ? 0 : cov[r * cols + c];
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const i = r * cols + c, v = cov[i];
          if (v < 0.06 || v >= 0.62) continue;
          const gx = (at(c + 1, r - 1) + 2 * at(c + 1, r) + at(c + 1, r + 1) - at(c - 1, r - 1) - 2 * at(c - 1, r) - at(c - 1, r + 1)) / cw;
          const gy = (at(c - 1, r + 1) + 2 * at(c, r + 1) + at(c + 1, r + 1) - at(c - 1, r - 1) - 2 * at(c, r - 1) - at(c + 1, r - 1)) / ch;
          const n = Math.hypot(gx, gy);
          if (n * Math.min(cw, ch) < 0.4) continue;
          let a = Math.atan2(gy, gx) * 180 / Math.PI;
          if (a < 0) a += 180;
          edge[i] = a < 22.5 || a >= 157.5 ? 1 : a < 67.5 ? 2 : a < 112.5 ? 3 : 4;
          const k = (0.5 - v) * 0.7;
          ex[i] = gx / n * k * cw; ey[i] = gy / n * k * ch;
        }
      }
      dpr = Math.min(4, global.devicePixelRatio || 1);
      canvas.width = Math.round(cols * cw * dpr); canvas.height = Math.round(rows * ch * dpr);
      canvas.style.width = cols * cw + "px"; canvas.style.height = rows * ch + "px";
      /* the glow: one pixel per cell in the light the letters take on; CSS blurs it behind them */
      if (glowK && !glow) {
        glow = document.createElement("canvas");
        glow.className = "mark-glow"; glow.setAttribute("aria-hidden", "true");
        canvas.before(glow);
        gctx = glow.getContext("2d");
      }
      if (glow) {
        glow.width = cols; glow.height = rows; gimg = gctx.createImageData(cols, rows);
        glow.style.width = cols * cw + "px"; glow.style.height = rows * ch + "px";
      }
      ready = true;
    }
    function draw(now) {
      if (!ready) return;
      const cs = getComputedStyle(canvas);
      const from = rgb(cs.getPropertyValue("--title-from")), to = rgb(cs.getPropertyValue("--title-to")), water = cs.getPropertyValue("--pond").trim();
      const gv = parseFloat(cs.getPropertyValue("--title-glow")), gk = glowK * (isNaN(gv) ? 1 : gv);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cols * cw, rows * ch);
      if (glow) { glow.style.left = canvas.offsetLeft + "px"; glow.style.top = canvas.offsetTop + "px"; gimg.data.fill(0); }
      ctx.font = `700 ${(ch * (edge ? 0.95 : 1.1)).toFixed(1)}px ${MONO}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const snap = v => Math.round(v * dpr) / dpr, gap = cw * 0.06, G = gimg ? gimg.data : null, tick = Math.floor(now * 24);
      /* where each cell is on screen, to find the koi under it */
      const box = look.tint || look.light ? canvas.getBoundingClientRect() : null, sx = box ? box.width / (cols * cw) : 1, sy = box ? box.height / (rows * ch) : 1;
      /* the tiles are drawn as they come and the glyphs queued, then drawn in one run (as in the pond) */
      let n = 0;
      const glyph = (g, x, y, a, fill) => { Q.g[n] = g; Q.x[n] = x; Q.y[n] = y; Q.a[n] = a; Q.f[n] = fill; n++; };
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = r * cols + c, v = cov[i], e = edge ? edge[i] : 0;
        if (v < (e ? 0.06 : 0.12)) continue;
        const h = h2(c + 7, r + 3), x = c / cols, age = now - born[i], settle = 0.15 + h * 0.95;
        if (age < 0) continue;
        if (age < settle) {
          glyph(NOISE[(h2(i, tick) * NOISE.length) | 0], c * cw + cw / 2, r * ch + ch / 2, tone * (0.25 + 0.5 * (age / settle)), css(pack(mixC(from, to, x))));
          continue;
        }
        const px = box ? box.left + (c + 0.5) * cw * sx : 0, py = box ? box.top + (r + 0.5) * ch * sy : 0;
        const k = look.tint && look.tint(px, py), w = k ? Math.min(1, k[3] * 1.15) : 0;
        const l = look.light ? clamp((look.light(px, py) - 0.72) / 0.28, 0, 1) : 0, L = l * l * (3 - 2 * l);
        const col = from.map((f, j) => {
          let n = f + (to[j] - f) * x;
          if (k) n += (k[j] - n) * w;
          return n + (255 - n) * 0.45 * L;
        });
        const fill = css(pack(col));
        if (e) glyph(EDGE[e], c * cw + cw / 2 + ex[i], r * ch + ch / 2 + ey[i], tone * Math.min(1, 0.5 + v + 0.3 * L), fill);
        else if (v >= 0.62) {
          /* inside a stroke: a tile like the koi's, with a glyph pressed into it in the water's colour */
          ctx.globalAlpha = tone * (0.68 + 0.27 * Math.min(1, (v - 0.62) / 0.3) + 0.1 * w + 0.12 * L);
          ctx.fillStyle = fill;
          const x0 = snap(c * cw + gap), y0 = snap(r * ch + gap);
          ctx.fillRect(x0, y0, snap((c + 1) * cw - gap) - x0, snap((r + 1) * ch - gap) - y0);
          glyph(v > 0.9 ? (h < 0.5 ? "#" : "@") : "%", c * cw + cw / 2, r * ch + ch / 2, 0.24 * tone, water);
        } else glyph(v > 0.32 ? "+" : ":", c * cw + cw / 2, r * ch + ch / 2, tone * 0.85, fill);
        if (G) {
          const q = i * 4, ga = gk * tone * (v >= 0.62 ? 1 : v) * (0.16 + 0.6 * w + 0.32 * L);
          G[q] = col[0]; G[q + 1] = col[1]; G[q + 2] = col[2]; G[q + 3] = Math.min(255, ga * 255);
        }
      }
      let fill = "";
      for (let j = 0; j < n; j++) {
        if (Q.f[j] !== fill) { fill = Q.f[j]; ctx.fillStyle = fill; }
        ctx.globalAlpha = Q.a[j]; ctx.fillText(Q.g[j], Q.x[j], Q.y[j]);
      }
      ctx.globalAlpha = 1;
      if (glow) gctx.putImageData(gimg, 0, 0);
    }
    return { build, draw, get glow() { return glow; }, get size() { return { w: cols * cw, h: rows * ch }; } };
  }

  global.AsciiKoi = { createPond, AsciiMark, seeded };
})(typeof window !== "undefined" ? window : globalThis);
