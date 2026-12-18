const stage = document.getElementById("stage");
const glCanvas = document.getElementById("ascii");
const fxCanvas = document.getElementById("glow");
const gl = glCanvas.getContext("webgl2", { antialias: false });
const fx = fxCanvas.getContext("2d");

if (!gl) {
  document.body.textContent = "This needs a browser with WebGL2.";
  throw new Error("WebGL2 not supported");
}

const params = new URLSearchParams(location.search);
if (params.has("clean")) document.getElementById("hint").classList.add("hidden");

const T = {
  traceEnd: 3.6,
  fillStart: 3.3,
  fillEnd: 6.0,
  lights: 5.0,
  bgStart: 6.0,
  bgEnd: 8.6,
  flashEnd: 9.3,
  happy: 10.6,
  open: 11.6,
  mew: 12.2,
  textStart: 13.4,
  textEnd: 16.8,
  fadeStart: 22.2,
};
const BLINKS = [14.2, 17.4, 21.4];
const WAVE = { start: 18.2, end: 21.0 };

const RAMP = " .,:;-=+*#%@";
const EDGE = "|/-\\";
const SCRAMBLE = "01<>{}[]$&?!~^";
const GLYPHS = RAMP + EDGE + SCRAMBLE;
const TILE_W = 40, TILE_H = 66;

function buildAtlas() {
  const c = document.createElement("canvas");
  c.width = TILE_W * GLYPHS.length;
  c.height = TILE_H;
  const x = c.getContext("2d");
  x.fillStyle = "#000";
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = "#fff";
  x.font = `700 ${TILE_H * 0.74}px Consolas, "Courier New", monospace`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  [...GLYPHS].forEach((ch, i) => x.fillText(ch, i * TILE_W + TILE_W / 2, TILE_H / 2 + 2));
  return c;
}

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uSolid;
uniform sampler2D uAtlas;
uniform vec2  uGrid;
uniform vec2  uRes;
uniform float uTime;
uniform vec4  uRip[4];
uniform float uFade;
out vec4 outColor;

const float RAMP_N = ${RAMP.length}.0;
const float EDGE_0 = ${RAMP.length}.0;
const float SCR_0  = ${RAMP.length + EDGE.length}.0;
const float SCR_N  = ${SCRAMBLE.length}.0;
const float N      = ${GLYPHS.length}.0;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lum(vec3 c)  { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 cellColor(vec2 cell) { return textureLod(uScene, (cell + 0.5) / uGrid, 2.0).rgb; }

void main() {
  vec2 uv = vec2(gl_FragCoord.x / uRes.x, 1.0 - gl_FragCoord.y / uRes.y);
  vec2 p = uv * uGrid;
  vec2 cell = floor(p);
  vec2 f = fract(p);
  vec2 cuv = (cell + 0.5) / uGrid;
  vec2 aspect = vec2(uRes.x / uRes.y, 1.0);

  vec3 c = cellColor(cell);
  float L = lum(c);
  float solid = textureLod(uSolid, cuv, 2.0).a;

  float gx = lum(cellColor(cell + vec2(1, 0))) - lum(cellColor(cell - vec2(1, 0)));
  float gy = lum(cellColor(cell + vec2(0, 1))) - lum(cellColor(cell - vec2(0, 1)));
  float g = length(vec2(gx, gy));

  float idx;
  if (solid < 0.35 && g > 0.18 && L > 0.04) {
    float deg = degrees(atan(gy, gx));
    if (deg < 0.0) deg += 180.0;
    idx = EDGE_0 + ((deg < 22.5 || deg >= 157.5) ? 0.0 : (deg < 67.5) ? 1.0 : (deg < 112.5) ? 2.0 : 3.0);
  } else {
    float l = solid > 0.35 ? max(L, 0.55) : L;
    idx = floor(clamp(pow(l, 1.1) * 1.3, 0.0, 1.0) * (RAMP_N - 1.0) + 0.5);
  }

  vec3 col = c * 1.3;

  float tick = floor(uTime * 18.0);
  float band = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 r = uRip[i];
    if (r.w < 0.5) continue;
    float age = uTime - r.z;
    float rd = length((cuv - r.xy) * aspect);
    band += exp(-pow((rd - age * 0.7) * 18.0, 2.0)) * exp(-age * 1.3);
  }
  if (band > 0.02) {
    if (hash(cell + tick * 0.73) < band) idx = SCR_0 + floor(hash(cell + tick) * SCR_N);
    col += vec3(1.0, 0.85, 0.5) * band * 0.7;
  }

  vec2 auv = vec2((idx + f.x) / N, f.y);
  float m = texture(uAtlas, auv).r;
  float halo = textureLod(uAtlas, auv, 3.2).r;
  vec3 rgb = col * m + col * halo * 0.22;

  vec3 bloom = textureLod(uScene, uv, 5.0).rgb;
  rgb += pow(bloom, vec3(1.8)) * 0.38;

  vec2 v = uv - 0.5;
  rgb *= 1.0 - dot(v, v) * 0.7;
  outColor = vec4(rgb * uFade, 1.0);
}`;

function shader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, shader(gl.VERTEX_SHADER, `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`));
gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
gl.linkProgram(prog);
gl.useProgram(prog);

gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0);
gl.bindAttribLocation(prog, 0, "p");
gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);

const U = {};
for (const n of ["uScene", "uSolid", "uAtlas", "uGrid", "uRes", "uTime", "uRip", "uFade"]) {
  U[n] = gl.getUniformLocation(prog, n);
}

function texture(unit) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
const sceneTex = texture(0);
const solidTex = texture(1);
texture(2);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildAtlas());
gl.generateMipmap(gl.TEXTURE_2D);
gl.uniform1i(U.uScene, 0);
gl.uniform1i(U.uSolid, 1);
gl.uniform1i(U.uAtlas, 2);

const WW = 800, WH = 900;
const CAM_X = 360, CAM_Y = 470;
let Z = 1;

function layer() {
  const c = document.createElement("canvas");
  return { c, x: c.getContext("2d") };
}
const scene = layer();
const bgL = layer();
const catL = layer();
const lineL = layer();
const solidL = layer();

let SW, SH, dpr, COLS, ROWS;
let VW = 800, VH = 900, OX = 0, OY = 0;

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  SW = window.innerWidth;
  SH = window.innerHeight;
  stage.style.width = SW + "px";
  stage.style.height = SH + "px";

  const aspect = SW / SH;
  if (aspect >= WW / WH) {
    VH = WH;
    VW = WH * aspect;
  } else {
    VW = WW;
    VH = WW / aspect;
  }
  OX = (VW - WW) / 2;
  OY = (VH - WH) * 0.65;

  for (const c of [glCanvas, fxCanvas]) {
    c.width = Math.round(SW * dpr);
    c.height = Math.round(SH * dpr);
  }
  gl.viewport(0, 0, glCanvas.width, glCanvas.height);

  const cellW = parseFloat(params.get("cell")) || Math.max(4.5, Math.min(SW, (SH * WW) / WH) / 150);
  COLS = Math.round(SW / cellW);
  ROWS = Math.round(SH / (cellW * 1.65));
  for (const L of [scene, bgL, catL, lineL, solidL]) {
    L.c.width = COLS * 4;
    L.c.height = ROWS * 4;
  }
}

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const damp = (c, t, k, dt) => c + (t - c) * (1 - Math.exp(-k * dt));

function disc(x, cx, cy, r) {
  x.beginPath();
  x.arc(cx, cy, r, 0, Math.PI * 2);
  x.fill();
}
function oval(x, cx, cy, rx, ry, rot = 0) {
  x.beginPath();
  x.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
  x.fill();
}
function tri(x, a, b, c, d, e, f) {
  x.beginPath();
  x.moveTo(a, b);
  x.lineTo(c, d);
  x.lineTo(e, f);
  x.closePath();
  x.fill();
}
function seg(x, a, b, c, d) {
  x.beginPath();
  x.moveTo(a, b);
  x.lineTo(c, d);
  x.stroke();
}
function star(x, cx, cy, R, r) {
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? r : R, a = -Math.PI / 2 + (i * Math.PI) / 5;
    x.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
  }
  x.closePath();
  x.fill();
}
function heart(x, cx, cy, s) {
  x.beginPath();
  x.moveTo(cx, cy + s * 0.9);
  x.bezierCurveTo(cx - s * 1.4, cy, cx - s * 0.9, cy - s, cx, cy - s * 0.35);
  x.bezierCurveTo(cx + s * 0.9, cy - s, cx + s * 1.4, cy, cx, cy + s * 0.9);
  x.fill();
}
const bez = (p0, p1, p2, p3, t) => {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
};

const CAT_X = 318, CAT_Y = 838, CAT_S = 1.66;
const toWorld = ([x, y]) => [CAT_X + (x - 185) * CAT_S, CAT_Y + (y - 418) * CAT_S];
function catSpace(x) {
  x.translate(CAT_X, CAT_Y);
  x.scale(CAT_S, CAT_S);
  x.translate(-185, -418);
}

const SIL = [
  [95, 418], [90, 392], [95, 345], [108, 298], [124, 266], [102, 252],
  [88, 228], [84, 196], [90, 160], [98, 124], [106, 70], [132, 92],
  [158, 112], [185, 109], [212, 112], [238, 92], [264, 70], [272, 124],
  [280, 160], [286, 196], [282, 228], [268, 252], [246, 266], [262, 298],
  [275, 345], [280, 392], [275, 418],
];
function smoothLoop(pts) {
  const out = [], n = pts.length;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (let i = 0; i < n; i++) {
    const s = mid(pts[(i - 1 + n) % n], pts[i]), c = pts[i], e = mid(pts[i], pts[(i + 1) % n]);
    for (let k = 0; k < 12; k++) {
      const t = k / 12, u = 1 - t;
      out.push([u * u * s[0] + 2 * u * t * c[0] + t * t * e[0], u * u * s[1] + 2 * u * t * c[1] + t * t * e[1]]);
    }
  }
  return out;
}
const BODY = smoothLoop(SIL);
const bodyPath = new Path2D();
BODY.forEach(([px, py], i) => (i ? bodyPath.lineTo(px, py) : bodyPath.moveTo(px, py)));
bodyPath.closePath();

const TAIL = [[238, 412], [330, 428], [372, 396], [346, 352]];

const TRACE = [...BODY];
for (let i = 0; i <= 40; i++) TRACE.push(bez(...TAIL, i / 40));
const TRACE_W = TRACE.map(toWorld);
const traceLen = [0];
for (let i = 1; i < TRACE_W.length; i++) {
  traceLen.push(traceLen[i - 1] + Math.hypot(TRACE_W[i][0] - TRACE_W[i - 1][0], TRACE_W[i][1] - TRACE_W[i - 1][1]));
}
const TRACE_TOTAL = traceLen[traceLen.length - 1];
function tracePoint(len) {
  const i = traceLen.findIndex((l) => l >= len);
  if (i <= 0) return TRACE_W[i < 0 ? TRACE_W.length - 1 : 0];
  const f = (len - traceLen[i - 1]) / (traceLen[i] - traceLen[i - 1]);
  const a = TRACE_W[i - 1], b = TRACE_W[i];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

const TREE_X = 655;
const TIERS = [[60, 210, 70], [140, 340, 100], [250, 480, 130], [380, 640, 160], [520, 790, 185]];
function treeHalf(y) {
  let hw = 0;
  for (const [top, bot, w] of TIERS) if (y > top && y < bot) hw = Math.max(hw, (w * (y - top)) / (bot - top));
  return hw;
}
const needles = [], treeLights = [], ornaments = [];
while (needles.length < 260) {
  const y = 70 + rnd() * 715, hw = treeHalf(y);
  if (hw > 8) needles.push({ x: TREE_X + (rnd() * 2 - 1) * hw * 0.92, y, a: rnd() * 0.8 - 0.4 });
}
while (treeLights.length < 110) {
  const y = 75 + rnd() * 700, hw = treeHalf(y);
  if (hw < 10) continue;
  const k = rnd();
  treeLights.push({
    x: TREE_X + (rnd() * 2 - 1) * hw * 0.88, y, sp: 1.5 + rnd() * 3.5, ph: rnd() * 6.3,
    c: k < 0.62 ? "255,214,120" : k < 0.8 ? "255,90,90" : k < 0.9 ? "120,180,255" : "140,255,150",
  });
}
while (ornaments.length < 16) {
  const y = 150 + rnd() * 600, hw = treeHalf(y);
  if (hw < 30) continue;
  ornaments.push({ x: TREE_X + (rnd() * 2 - 1) * hw * 0.72, y, r: 9 + rnd() * 6, c: rnd() < 0.65 ? "#d42a33" : "#e8b842" });
}
const stars = Array.from({ length: 40 }, () => ({ x: 40 + rnd() * 380, y: 20 + rnd() * 360, sp: 1 + rnd() * 3, ph: rnd() * 6 }));
const snow = Array.from({ length: 80 }, () => ({ x: 36 + rnd() * 390, y: rnd() * 520, v: 14 + rnd() * 26, ph: rnd() * 6, r: 1.2 + rnd() * 1.6 }));
const BULB = ["255,70,80", "90,240,120", "90,150,255", "255,215,90", "255,120,220"];

function paintRoom(x, t) {
  const wall = x.createLinearGradient(-OX, 0, WW + OX, 0);
  wall.addColorStop(0, "#160d10");
  wall.addColorStop(0.5, "#120b0d");
  wall.addColorStop(1, "#1d1114");
  x.fillStyle = wall;
  x.fillRect(-OX, -OY, VW, VH);

  const sky = x.createLinearGradient(0, 0, 0, 520);
  sky.addColorStop(0, "#0c1638");
  sky.addColorStop(1, "#2b3d7a");
  x.fillStyle = sky;
  x.fillRect(36, 0, 392, 520);

  const mg = x.createRadialGradient(120, 92, 10, 120, 92, 90);
  mg.addColorStop(0, "rgba(255,240,190,0.5)");
  mg.addColorStop(1, "rgba(255,240,190,0)");
  x.fillStyle = mg;
  disc(x, 120, 92, 90);
  x.fillStyle = "#fff0bf";
  disc(x, 120, 92, 32);
  x.fillStyle = "rgba(210,190,140,0.6)";
  disc(x, 110, 84, 8);
  disc(x, 131, 104, 5);

  for (const s of stars) {
    const b = 0.5 + 0.5 * Math.sin(t * s.sp + s.ph);
    x.fillStyle = `rgba(255,255,235,${0.25 + 0.75 * b})`;
    disc(x, s.x, s.y, 2);
  }

  x.fillStyle = "#0a0c1c";
  const houses = [[36, 400, 90], [130, 430, 80], [215, 385, 100], [320, 420, 108]];
  for (const [hx, hy, hw] of houses) {
    x.fillRect(hx, hy, hw, 520 - hy);
    tri(x, hx - 6, hy, hx + hw / 2, hy - 40, hx + hw + 6, hy);
  }
  x.strokeStyle = "rgba(235,240,255,0.85)";
  x.lineWidth = 5;
  for (const [hx, hy, hw] of houses) {
    x.beginPath();
    x.moveTo(hx - 6, hy);
    x.lineTo(hx + hw / 2, hy - 40);
    x.lineTo(hx + hw + 6, hy);
    x.stroke();
  }
  x.fillStyle = "#f2b65a";
  for (const [hx, hy, hw] of houses) {
    for (let wx = hx + 14; wx < hx + hw - 20; wx += 28) {
      for (let wy = hy + 18; wy < 500; wy += 34) x.fillRect(wx, wy, 13, 15);
    }
  }

  x.save();
  x.beginPath();
  x.rect(36, 0, 392, 520);
  x.clip();
  x.fillStyle = "rgba(235,240,255,0.9)";
  for (const f of snow) disc(x, f.x + Math.sin(t * 0.8 + f.ph) * 8, (f.y + t * f.v) % 530, f.r);
  x.restore();

  x.strokeStyle = "#7a5032";
  x.lineWidth = 12;
  x.strokeRect(36, -10, 392, 530);
  x.lineWidth = 8;
  seg(x, 232, 0, 232, 520);
  seg(x, 36, 260, 428, 260);
  x.fillStyle = "#5e3c24";
  x.fillRect(18, 516, 428, 22);
  x.fillStyle = "rgba(240,245,255,0.9)";
  x.fillRect(40, 506, 384, 8);

  x.strokeStyle = "#1d3a22";
  x.lineWidth = 3;
  x.beginPath();
  const wireY = (px) => 24 + Math.sin((px / 102) * Math.PI) * 10;
  for (let px = -OX; px <= WW + OX; px += 10) px === -OX ? x.moveTo(px, wireY(px)) : x.lineTo(px, wireY(px));
  x.stroke();
  let bi = 0;
  for (let px = Math.ceil((-OX + 9) / 31) * 31 + 9; px < WW + OX; px += 31, bi++) {
    const on = 0.55 + 0.45 * Math.sin(t * 2.5 + px * 0.042);
    x.fillStyle = `rgba(${BULB[(((px / 31) | 0) % 5 + 5) % 5]},${on})`;
    oval(x, px, wireY(px) + 6, 6, 9);
  }

  x.fillStyle = "#24160f";
  x.fillRect(-OX, 805, VW, 95 + VH);
  x.strokeStyle = "#35221a";
  x.lineWidth = 3;
  for (let y = 830; y < VH - OY; y += 30) seg(x, -OX, y, WW + OX, y);

  paintSides(x, t);

  paintTree(x, t);

  gift(x, 18, 688, 128, 118, "#b52430", "#efc65a");
  gift(x, 112, 748, 92, 62, "#2f5fb3", "#f4f4f4");
  gift(x, 690, 724, 106, 86, "#2e8442", "#e03a3a");
}

function paintSides(x, t) {
  if (OX < 70) return;
  const lx = -OX / 2 + 10, rx = WW + OX / 2 + 25;
  const s = Math.min(1, OX / 260);

  const wr = 85 * s;
  x.strokeStyle = "#1c5c30";
  x.lineWidth = 30 * s;
  x.beginPath();
  x.arc(lx, 300, wr, 0, Math.PI * 2);
  x.stroke();
  x.strokeStyle = "#2f8a49";
  x.lineWidth = 8 * s;
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    seg(x, lx + Math.cos(a) * (wr - 10 * s), 300 + Math.sin(a) * (wr - 10 * s), lx + Math.cos(a + 0.25) * (wr + 10 * s), 300 + Math.sin(a + 0.25) * (wr + 10 * s));
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2;
    const on = 0.5 + 0.5 * Math.sin(t * 3 + i);
    x.fillStyle = i % 3 ? `rgba(255,215,110,${0.4 + 0.6 * on})` : `rgba(230,40,50,0.95)`;
    disc(x, lx + Math.cos(a) * wr, 300 + Math.sin(a) * wr, (i % 3 ? 4.5 : 7) * s);
  }
  x.fillStyle = "#d42a33";
  oval(x, lx - 18 * s, 300 + wr, 20 * s, 12 * s, -0.4);
  oval(x, lx + 18 * s, 300 + wr, 20 * s, 12 * s, 0.4);
  tri(x, lx - 4 * s, 300 + wr, lx - 22 * s, 300 + wr + 45 * s, lx - 8 * s, 300 + wr + 42 * s);
  tri(x, lx + 4 * s, 300 + wr, lx + 22 * s, 300 + wr + 45 * s, lx + 8 * s, 300 + wr + 42 * s);
  gift(x, lx - 70 * s, 730, 90 * s, 76, "#7a2fa8", "#f2d06b");
  gift(x, lx + 30 * s, 760, 70 * s, 46, "#d48a1e", "#ffffff");

  x.strokeStyle = "#6b4a30";
  x.lineWidth = 4;
  seg(x, rx - 120 * s, 230, rx + 120 * s, 230);
  [-80, 0, 80].forEach((dx, i) => {
    const sx = rx + dx * s, sway = Math.sin(t * 1.2 + i) * 0.04;
    x.save();
    x.translate(sx, 232);
    x.rotate(sway);
    x.scale(s, s);
    x.fillStyle = ["#c8202c", "#2a7a3e", "#c8202c"][i];
    x.beginPath();
    x.moveTo(-22, 20);
    x.lineTo(-22, 120);
    x.quadraticCurveTo(-24, 160, 20, 160);
    x.lineTo(42, 158);
    x.quadraticCurveTo(62, 150, 50, 128);
    x.lineTo(22, 118);
    x.lineTo(22, 20);
    x.closePath();
    x.fill();
    x.fillStyle = "#f4f2ee";
    x.fillRect(-28, 0, 56, 26);
    x.fillStyle = "#f2d06b";
    star(x, 0, 80, 12, 5);
    x.restore();
  });
  gift(x, rx - 40 * s, 735, 100 * s, 72, "#2f5fb3", "#e03a3a");
}

function gift(x, gx, gy, w, h, box, ribbon) {
  const g = x.createLinearGradient(gx, gy, gx + w, gy + h);
  g.addColorStop(0, box);
  g.addColorStop(1, "#1a0c0c");
  x.fillStyle = g;
  x.fillRect(gx, gy, w, h);
  x.fillStyle = ribbon;
  x.fillRect(gx + w / 2 - 7, gy, 14, h);
  x.fillRect(gx, gy + h / 2 - 7, w, 14);
  oval(x, gx + w / 2 - 16, gy - 9, 16, 10, -0.3);
  oval(x, gx + w / 2 + 16, gy - 9, 16, 10, 0.3);
}

function paintTree(x, t) {
  x.fillStyle = "#4a2d1c";
  x.fillRect(TREE_X - 18, 780, 36, 30);
  for (const [top, bot, hw] of TIERS) {
    const g = x.createLinearGradient(TREE_X - hw, 0, TREE_X + hw, 0);
    g.addColorStop(0, "#164a28");
    g.addColorStop(0.45, "#3a9a55");
    g.addColorStop(1, "#123d20");
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(TREE_X, top);
    x.quadraticCurveTo(TREE_X + hw * 0.6, bot - (bot - top) * 0.3, TREE_X + hw, bot);
    x.quadraticCurveTo(TREE_X, bot + 18, TREE_X - hw, bot);
    x.quadraticCurveTo(TREE_X - hw * 0.6, bot - (bot - top) * 0.3, TREE_X, top);
    x.fill();
  }
  x.strokeStyle = "rgba(10,40,20,0.8)";
  x.lineWidth = 3;
  for (const n of needles) seg(x, n.x, n.y, n.x + Math.cos(n.a + 2) * 10, n.y + 8);

  x.strokeStyle = "rgba(240,200,100,0.75)";
  x.lineWidth = 4;
  for (const [y, hw] of [[190, 58], [320, 88], [460, 118], [620, 150], [770, 175]]) {
    x.beginPath();
    x.moveTo(TREE_X - hw, y - 30);
    x.quadraticCurveTo(TREE_X, y + 20, TREE_X + hw, y - 50);
    x.stroke();
  }

  for (const o of ornaments) {
    x.fillStyle = o.c;
    disc(x, o.x, o.y, o.r);
    x.fillStyle = "rgba(255,255,255,0.75)";
    disc(x, o.x - o.r * 0.35, o.y - o.r * 0.35, o.r * 0.32);
  }
  for (const l of treeLights) {
    const b = 0.5 + 0.5 * Math.sin(t * l.sp + l.ph);
    x.fillStyle = `rgba(${l.c},${0.3 + 0.7 * b})`;
    disc(x, l.x, l.y, 3.6);
  }

  const sg = x.createRadialGradient(TREE_X, 52, 2, TREE_X, 52, 60);
  sg.addColorStop(0, "rgba(255,220,120,0.7)");
  sg.addColorStop(1, "rgba(255,220,120,0)");
  x.fillStyle = sg;
  disc(x, TREE_X, 52, 60);
  x.fillStyle = "#ffd34d";
  star(x, TREE_X, 52, 26, 11);
}

const FUR = "#a3a3ad";
const STRIPE = "#55555f";

function paintCat(x, t, eyes, look, mouthOpen, wave) {
  x.save();
  catSpace(x);
  x.translate(185, 418);
  x.scale(1 + Math.sin(t * 1.6) * 0.004, 1 + Math.sin(t * 1.6) * 0.01);
  x.translate(-185, -418);

  const sw = Math.sin(t * 1.1) * 8;
  x.lineCap = "round";
  x.lineWidth = 20;
  x.strokeStyle = FUR;
  x.beginPath();
  x.moveTo(...TAIL[0]);
  x.bezierCurveTo(TAIL[1][0], TAIL[1][1], TAIL[2][0] + sw, TAIL[2][1], TAIL[3][0] + sw * 1.6, TAIL[3][1] + sw * 0.4);
  x.stroke();
  x.setLineDash([9, 12]);
  x.strokeStyle = STRIPE;
  x.stroke();
  x.setLineDash([]);

  x.fillStyle = FUR;
  x.fill(bodyPath);

  x.save();
  x.clip(bodyPath);

  const shine = x.createRadialGradient(185, 195, 20, 185, 210, 150);
  shine.addColorStop(0, "rgba(255,255,255,0.22)");
  shine.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = shine;
  x.fillRect(60, 60, 260, 380);
  const side = x.createLinearGradient(85, 0, 285, 0);
  side.addColorStop(0, "rgba(20,20,30,0.35)");
  side.addColorStop(0.25, "rgba(20,20,30,0)");
  side.addColorStop(0.75, "rgba(20,20,30,0)");
  side.addColorStop(1, "rgba(20,20,30,0.35)");
  x.fillStyle = side;
  x.fillRect(60, 60, 260, 380);

  x.fillStyle = "#cfcfd7";
  oval(x, 185, 352, 50, 76);
  oval(x, 172, 246, 20, 14);
  oval(x, 198, 246, 20, 14);
  oval(x, 185, 256, 14, 9);

  x.strokeStyle = STRIPE;
  x.lineCap = "round";
  x.lineWidth = 7;
  seg(x, 185, 112, 185, 150);
  seg(x, 165, 116, 171, 147);
  seg(x, 205, 116, 199, 147);
  x.lineWidth = 5;
  seg(x, 148, 126, 157, 146);
  seg(x, 222, 126, 213, 146);
  x.lineWidth = 6;
  for (const [y, len] of [[198, 26], [214, 22], [230, 16]]) {
    seg(x, 84, y, 84 + len, y + 3);
    seg(x, 286, y, 286 - len, y + 3);
  }
  for (let i = 0; i < 5; i++) {
    const y = 292 + i * 24;
    seg(x, 96, y, 126 - i, y + 7);
    seg(x, 274, y, 244 + i, y + 7);
  }
  x.restore();

  const ear = x.createLinearGradient(0, 80, 0, 130);
  ear.addColorStop(0, "#ffb8c8");
  ear.addColorStop(1, "#d98a9c");
  x.fillStyle = ear;
  tri(x, 111, 84, 117, 132, 150, 114);
  tri(x, 259, 84, 253, 132, 220, 114);

  paintEye(x, 145, 202, eyes, look);
  paintEye(x, 225, 202, eyes, look);

  x.fillStyle = "rgba(255,110,150,0.55)";
  oval(x, 108, 242, 18, 10);
  oval(x, 262, 242, 18, 10);

  const nose = x.createLinearGradient(0, 226, 0, 242);
  nose.addColorStop(0, "#ffc0cf");
  nose.addColorStop(1, "#ea6c8c");
  x.fillStyle = nose;
  x.beginPath();
  x.moveTo(185, 242);
  x.bezierCurveTo(171, 234, 172, 225, 179, 226);
  x.quadraticCurveTo(184, 227, 185, 230);
  x.quadraticCurveTo(186, 227, 191, 226);
  x.bezierCurveTo(198, 225, 199, 234, 185, 242);
  x.fill();
  x.fillStyle = "rgba(255,255,255,0.85)";
  oval(x, 180, 230.5, 2.8, 1.8, -0.3);

  const lip = "#7d4656";
  x.strokeStyle = lip;
  x.lineCap = "round";
  x.lineWidth = 2.4;
  seg(x, 185, 242, 185, 247);

  if (mouthOpen > 0.05) {
    const h = 16 * mouthOpen;
    const m = new Path2D();
    m.moveTo(171, 247);
    m.quadraticCurveTo(185, 243, 199, 247);
    m.quadraticCurveTo(198, 248 + h * 1.15, 185, 248 + h * 1.3);
    m.quadraticCurveTo(172, 248 + h * 1.15, 171, 247);
    x.fillStyle = "#4e0f21";
    x.fill(m);
    x.save();
    x.clip(m);
    x.fillStyle = "#ff7d9d";
    oval(x, 185, 249 + h * 1.15, 10, h * 0.55);
    x.restore();
    x.fillStyle = "#ffffff";
    tri(x, 175, 247, 180, 247.5, 177.5, 247 + 5 * mouthOpen);
    tri(x, 190, 247.5, 195, 247, 192.5, 247 + 5 * mouthOpen);
    x.lineWidth = 2;
    x.stroke(m);
  } else {
    const w = eyes.happy;
    x.lineWidth = 2.6;
    x.beginPath();
    x.moveTo(170 - 3 * w, 244 - 2 * w);
    x.quadraticCurveTo(177, 256 + 2 * w, 185, 247);
    x.quadraticCurveTo(193, 256 + 2 * w, 200 + 3 * w, 244 - 2 * w);
    x.stroke();
  }

  x.strokeStyle = "rgba(245,245,250,0.85)";
  x.lineWidth = 1.6;
  for (const s of [-1, 1]) {
    for (const k of [-1, 0, 1]) {
      x.beginPath();
      x.moveTo(185 + s * 26, 246 + k * 4);
      x.quadraticCurveTo(185 + s * 70, 240 + k * 8, 185 + s * 118, 236 + k * 14);
      x.stroke();
    }
  }

  const bow = x.createLinearGradient(150, 260, 220, 300);
  bow.addColorStop(0, "#f0353f");
  bow.addColorStop(1, "#9e1119");
  x.fillStyle = bow;
  x.beginPath();
  x.moveTo(185, 276);
  x.bezierCurveTo(165, 252, 140, 258, 150, 280);
  x.bezierCurveTo(140, 300, 165, 302, 185, 276);
  x.moveTo(185, 276);
  x.bezierCurveTo(205, 252, 230, 258, 220, 280);
  x.bezierCurveTo(230, 300, 205, 302, 185, 276);
  x.fill();
  tri(x, 180, 278, 166, 310, 178, 306);
  tri(x, 190, 278, 204, 310, 192, 306);
  x.fillStyle = "#8a0d14";
  oval(x, 185, 277, 8, 9);

  x.fillStyle = "#efeff4";
  oval(x, 150, 410, 26, 12);
  x.strokeStyle = "#8a8a95";
  x.lineWidth = 2;
  seg(x, 142, 403, 142, 415);
  seg(x, 158, 403, 158, 415);

  if (wave < 0.02) {
    x.fillStyle = "#efeff4";
    oval(x, 220, 410, 26, 12);
    x.strokeStyle = "#8a8a95";
    x.lineWidth = 2;
    seg(x, 212, 403, 212, 415);
    seg(x, 228, 403, 228, 415);
  } else {
    const OUTLINE = "#3a3a44";
    const sx0 = 238, sy0 = 338;
    const ex = 220 + 84 * wave, ey = 410 - 200 * wave;
    const ang = Math.atan2(ey - sy0, ex - sx0);
    const len = Math.hypot(ex - sx0, ey - sy0);

    x.save();
    x.translate(sx0, sy0);
    x.rotate(ang);
    const arm = new Path2D();
    arm.moveTo(0, -21);
    arm.quadraticCurveTo(len * 0.5, -20, len, -15);
    arm.lineTo(len, 15);
    arm.quadraticCurveTo(len * 0.5, 20, 0, 21);
    arm.closePath();
    x.fillStyle = FUR;
    x.fill(arm);
    x.strokeStyle = STRIPE;
    x.lineWidth = 6;
    x.lineCap = "round";
    for (const k of [0.38, 0.64]) seg(x, len * k, -16, len * k + 6, 16);
    x.strokeStyle = OUTLINE;
    x.lineWidth = 3;
    x.stroke(arm);
    x.restore();

    const swing = Math.sin(t * 9) * 0.35 * wave;
    x.save();
    x.translate(ex, ey);
    x.rotate(swing);
    const paw = new Path2D();
    paw.ellipse(0, -8, 25, 28, 0, 0, Math.PI * 2);
    x.fillStyle = "#f2f2f7";
    x.fill(paw);
    x.strokeStyle = OUTLINE;
    x.lineWidth = 3;
    x.stroke(paw);
    x.fillStyle = "#ff92ae";
    oval(x, 0, 2, 11, 9);
    disc(x, -13, -15, 5);
    disc(x, -5, -22, 5);
    disc(x, 5, -22, 5);
    disc(x, 13, -15, 5);
    x.restore();
  }
  x.restore();
}

const flakes = Array.from({ length: 70 }, () => ({
  x: rnd() * WW, y: rnd() * WH, v: 22 + rnd() * 30, r: 2 + rnd() * 2.5, ph: rnd() * 6.3,
}));
function paintSnow(x, t, a) {
  if (a <= 0) return;
  x.fillStyle = `rgba(240,244,255,${0.75 * a})`;
  for (const f of flakes) {
    const fx0 = (f.x / WW) * VW - OX, fy0 = (f.y / WH) * VH - OY;
    disc(x, fx0 + Math.sin(t * 0.7 + f.ph) * 16, ((fy0 + OY + t * f.v) % (VH + 20)) - OY - 10, f.r);
  }
}

function paintEye(x, cx, cy, state, look) {
  const r = 29;
  const o = state.open;
  if (o > 0.05) {
    x.save();
    x.beginPath();
    x.ellipse(cx, cy, r, r * o, 0, 0, Math.PI * 2);
    x.clip();

    x.fillStyle = "#1b1d29";
    disc(x, cx, cy, r);

    const lx = cx + look.x * 4, ly = cy + look.y * 3;
    const g = x.createLinearGradient(0, ly - 4, 0, ly + r);
    g.addColorStop(0, "#2a8f4e");
    g.addColorStop(1, "#8af7a4");
    x.fillStyle = g;
    oval(x, lx, ly + 14, r * 0.9, r * 0.75);

    x.fillStyle = "#ffffff";
    oval(x, lx - 9, ly - 10, 10, 9);
    disc(x, lx + 10, ly + 6, 4.5);
    x.restore();
  }
  if (o < 0.95) {
    x.strokeStyle = "#1d1822";
    x.lineCap = "round";
    x.lineWidth = 5;
    x.globalAlpha = 1 - o;
    x.beginPath();
    if (state.happy > 0.5) {
      x.moveTo(cx - 20, cy + 6);
      x.quadraticCurveTo(cx, cy - 18, cx + 20, cy + 6);
    } else {
      x.moveTo(cx - 22, cy);
      x.quadraticCurveTo(cx, cy + 14, cx + 22, cy);
    }
    x.stroke();
    x.globalAlpha = 1;
  }
}

const GARLAND = [[58, 360], [130, 452], [240, 452], [316, 360]];

function paintGarland(x, t, p) {
  if (p <= 0) return;
  x.save();
  catSpace(x);
  x.strokeStyle = "#2a6a35";
  x.lineWidth = 2.4;
  x.beginPath();
  for (let i = 0; i <= 60 * p; i++) {
    const [gx, gy] = bez(...GARLAND, i / 60);
    i ? x.lineTo(gx, gy) : x.moveTo(gx, gy);
  }
  x.stroke();
  for (let i = 0; i < 11; i++) {
    const f = 0.05 + (i / 10) * 0.9;
    if (f > p) break;
    const [bx, by] = bez(...GARLAND, f);
    const pulse = 0.65 + 0.35 * Math.sin(t * 3 + i * 1.7);
    x.fillStyle = `rgba(${BULB[i % 5]},${0.75 + 0.25 * pulse})`;
    oval(x, bx, by + 6, 5.5, 8);
  }
  x.restore();
}

function paintText(x, p) {
  if (p <= 0) return;
  x.font = `italic 700 94px "Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive`;
  x.textAlign = "center";
  x.lineWidth = 5;
  const g = x.createLinearGradient(0, 40, 0, 230);
  g.addColorStop(0, "#fff2b0");
  g.addColorStop(1, "#e8a93a");
  x.fillStyle = g;
  x.strokeStyle = g;
  for (const [txt, y, a, b] of [["Merry", 120, 0, 0.42], ["Christmas", 222, 0.42, 1]]) {
    const lp = clamp((p - a) / (b - a));
    if (!lp) continue;
    x.save();
    x.beginPath();
    x.rect(0, y - 110, 70 + 660 * lp, 140);
    x.clip();
    x.fillText(txt, 400, y, 700);
    x.strokeText(txt, 400, y, 700);
    x.restore();
  }
}
function textPen(p) {
  if (p <= 0 || p >= 1) return null;
  return p < 0.42 ? [70 + 660 * (p / 0.42) + 150, 95] : [70 + 660 * ((p - 0.42) / 0.58), 195];
}

const jump = parseFloat(params.get("t")) || 0;
const S = {
  time: Math.min(jump, T.fadeStart),
  look: { x: 0, y: 0 },
  mouse: { x: 0, y: 0, last: -99 },
  clickMew: -99,
  hearts: [],
  sparks: [],
  ripples: [],
  nextHeart: 0,
  clock: 0,
};

function restart() {
  S.time = 0;
  S.hearts = [];
  S.sparks = [];
  S.nextHeart = 0;
}

function eyeState(t) {
  const openAmt = smooth(T.open, T.open + 0.45, t);
  let open = openAmt;
  for (const b of BLINKS) {
    const a = t - b;
    if (a > 0 && a < 0.22) open *= 1 - Math.sin((a / 0.22) * Math.PI);
  }
  const cm = S.clock - S.clickMew;
  const clickHappy = cm > 0 && cm < 1.2;
  if (clickHappy) open *= 1 - smooth(0, 0.12, cm) * (1 - smooth(1.0, 1.2, cm));
  const happy = (t > T.happy && t < T.open + 0.2) || clickHappy ? 1 : 0;
  return { open, happy };
}

function addSpark(x, y, color, speed, life, size, gravity = 0) {
  const a = Math.random() * Math.PI * 2, v = Math.random() * speed;
  S.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life, size, color, gravity });
}

const rip = new Float32Array(16);
let last = performance.now();
let meowAudioContext;

function playMeow() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;

  meowAudioContext = meowAudioContext || new AudioContext();
  if (meowAudioContext.state === "suspended") meowAudioContext.resume();

  const now = meowAudioContext.currentTime;
  const oscillator = meowAudioContext.createOscillator();
  const formant = meowAudioContext.createBiquadFilter();
  const volume = meowAudioContext.createGain();

  oscillator.type = "sawtooth";
  oscillator.frequency.setValueAtTime(480, now);
  oscillator.frequency.exponentialRampToValueAtTime(760, now + 0.16);
  oscillator.frequency.exponentialRampToValueAtTime(390, now + 0.58);

  formant.type = "bandpass";
  formant.Q.value = 1.2;
  formant.frequency.setValueAtTime(900, now);
  formant.frequency.exponentialRampToValueAtTime(1450, now + 0.16);
  formant.frequency.exponentialRampToValueAtTime(680, now + 0.58);

  volume.gain.setValueAtTime(0.001, now);
  volume.gain.exponentialRampToValueAtTime(0.18, now + 0.04);
  volume.gain.exponentialRampToValueAtTime(0.001, now + 0.62);

  oscillator.connect(formant);
  formant.connect(volume);
  volume.connect(meowAudioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.63);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  S.clock += dt;
  S.time = Math.min(S.time + dt, T.fadeStart);
  const t = S.time, clock = S.clock;

  const traceP = easeInOut(clamp(t / T.traceEnd));
  const fillP = easeInOut(clamp((t - T.fillStart) / (T.fillEnd - T.fillStart)));
  const bgP = easeInOut(clamp((t - T.bgStart) / (T.bgEnd - T.bgStart)));
  const lineA = 1 - smooth(T.fillEnd - 0.4, T.fillEnd + 0.4, t);
  const textP = easeInOut(clamp((t - T.textStart) / (T.textEnd - T.textStart)));
  const fade = 1;
  const mewAge = Math.min(t - T.mew, clock - S.clickMew);
  const mewing = mewAge > 0 && mewAge < 1.5;
  const mouth = mewing ? Math.sin(Math.min(1, mewAge / 1.5) * Math.PI) : 0;
  const wave = smooth(WAVE.start, WAVE.start + 0.5, t) * (1 - smooth(WAVE.end - 0.5, WAVE.end, t));

  Z = 1 + 0.07 * easeInOut(clamp((t - T.flashEnd) / (T.fadeStart - T.flashEnd)));

  const head = toWorld([185, 202]);
  let tx = head[0] + Math.sin(clock * 0.4) * 120, ty = head[1] + Math.sin(clock * 0.27) * 60;
  if (clock - S.mouse.last < 2.5) [tx, ty] = [S.mouse.x, S.mouse.y];
  const lx = (tx - head[0]) / 300, ly = (ty - head[1]) / 300, len = Math.max(1, Math.hypot(lx, ly));
  S.look.x = damp(S.look.x, lx / len, 7, dt);
  S.look.y = damp(S.look.y, ly / len, 7, dt);

  for (const L of [scene, bgL, catL, lineL, solidL]) {
    L.x.setTransform(1, 0, 0, 1, 0, 0);
    L.x.clearRect(0, 0, L.c.width, L.c.height);
    const kx = L.c.width / VW, ky = L.c.height / VH;
    L.x.setTransform(kx * Z, 0, 0, ky * Z, kx * (CAM_X * (1 - Z) + OX), ky * (CAM_Y * (1 - Z) + OY));
  }

  if (bgP > 0) {
    paintRoom(bgL.x, clock);
    const R = bgP * Math.hypot(VW, VH) * 1.2 + 1;
    const m = bgL.x.createRadialGradient(WW + OX, -OY, 0, WW + OX, -OY, R);
    m.addColorStop(Math.max(0, 1 - 170 / R), "#000");
    m.addColorStop(1, "rgba(0,0,0,0)");
    bgL.x.globalCompositeOperation = "destination-in";
    bgL.x.fillStyle = m;
    bgL.x.fillRect(-OX - 100, -OY - 100, VW + 200, VH + 200);
    bgL.x.globalCompositeOperation = "source-over";
  }

  if (fillP > 0) {
    paintCat(catL.x, clock, eyeState(t), S.look, mouth, wave);
    const y = 200 + fillP * 860;
    const m = catL.x.createLinearGradient(0, y - 160, 0, y);
    m.addColorStop(0, "#000");
    m.addColorStop(1, "rgba(0,0,0,0)");
    catL.x.globalCompositeOperation = "destination-in";
    catL.x.fillStyle = m;
    catL.x.fillRect(-OX - 100, -OY - 100, VW + 200, VH + 200);
    catL.x.globalCompositeOperation = "source-over";
  }

  if (lineA > 0.01) {
    const x = lineL.x;
    x.strokeStyle = `rgba(245,236,220,${lineA})`;
    x.lineWidth = 6;
    x.lineJoin = "round";
    x.lineCap = "round";
    x.beginPath();
    const target = traceP * TRACE_TOTAL;
    for (let i = 0; i < TRACE_W.length && traceLen[i] <= target; i++) {
      i ? x.lineTo(...TRACE_W[i]) : x.moveTo(...TRACE_W[i]);
    }
    x.lineTo(...tracePoint(target));
    x.stroke();
  }

  paintSnow(lineL.x, clock, smooth(T.flashEnd, T.flashEnd + 2, t));
  paintGarland(solidL.x, clock, clamp((t - T.lights) / 1.2));
  paintText(solidL.x, textP);

  if (t > T.mew + 0.3 && t < 21 && t > S.nextHeart) {
    S.hearts.push({ x: rand(170, 470), y: rand(330, 380), vx: rand(-14, 14), s: rand(12, 20), age: 0 });
    S.nextHeart = t + 0.55;
  }
  for (const h of S.hearts) {
    h.age += dt;
    if (h.age < 0) continue;
    h.x += h.vx * dt + Math.sin(h.age * 3) * 0.4;
    h.y -= 55 * dt;
    solidL.x.globalAlpha = Math.min(1, h.age * 4) * (1 - clamp((h.age - 2.2) / 0.8));
    solidL.x.fillStyle = "#ff6fa3";
    heart(solidL.x, h.x, h.y, h.s);
  }
  solidL.x.globalAlpha = 1;
  S.hearts = S.hearts.filter((h) => h.age < 3);

  const sx = scene.x;
  sx.save();
  sx.setTransform(1, 0, 0, 1, 0, 0);
  sx.fillStyle = "#000";
  sx.fillRect(0, 0, scene.c.width, scene.c.height);
  for (const L of [bgL, catL, lineL, solidL]) sx.drawImage(L.c, 0, 0);
  sx.restore();

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, sceneTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene.c);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, solidTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, solidL.c);
  gl.generateMipmap(gl.TEXTURE_2D);

  rip.fill(0);
  S.ripples = S.ripples.filter((r) => clock - r.t < 3);
  S.ripples.slice(-4).forEach((r, i) => rip.set([r.x, r.y, r.t, 1], i * 4));
  gl.uniform2f(U.uGrid, COLS, ROWS);
  gl.uniform2f(U.uRes, glCanvas.width, glCanvas.height);
  gl.uniform1f(U.uTime, clock);
  gl.uniform4fv(U.uRip, rip);
  gl.uniform1f(U.uFade, fade);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  paintGlow(t, dt, traceP, bgP, textP, fade, mewAge, eyeState(t), clock);
  requestAnimationFrame(frame);
}

const sc = () => [(SW * dpr) / VW, (SH * dpr) / VH];
function W2S(wx, wy) {
  const [kx, ky] = sc();
  return [((wx - CAM_X) * Z + CAM_X + OX) * kx, ((wy - CAM_Y) * Z + CAM_Y + OY) * ky];
}

function glowDot(x, y, r, rgb, a) {
  const g = fx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(255,255,255,${a})`);
  g.addColorStop(0.18, `rgba(${rgb},${a * 0.85})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  fx.fillStyle = g;
  fx.beginPath();
  fx.arc(x, y, r, 0, Math.PI * 2);
  fx.fill();
}

function sparkle(x, y, R, a, rot = 0) {
  if (a <= 0.01) return;
  glowDot(x, y, R * 0.8, "255,220,140", a * 0.6);
  fx.fillStyle = `rgba(255,250,225,${a})`;
  fx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? R * 0.12 : R;
    const ang = rot + (i * Math.PI) / 4;
    fx.lineTo(x + Math.cos(ang) * r, y + Math.sin(ang) * r);
  }
  fx.closePath();
  fx.fill();
}

const easeOutBack = (v) => 1 + 2.7 * Math.pow(v - 1, 3) + 1.7 * Math.pow(v - 1, 2);

function bubble(text, wx, wy, age, dur) {
  if (age < 0 || age > dur) return;
  const a = Math.min(1, age * 7) * (1 - smooth(dur - 0.3, dur, age));
  const s = age < 0.32 ? easeOutBack(age / 0.32) : 1;
  const [x, y] = W2S(wx, wy);
  const fs = Math.min(SW, (SH * WW) / WH) * dpr * 0.031;
  fx.save();
  fx.translate(x, y);
  fx.scale(s, s);
  fx.globalAlpha = a;
  fx.font = `800 ${fs}px "Segoe UI", system-ui, sans-serif`;
  const w = fx.measureText(text).width + fs * 1.4;
  const h = fs * 1.75;
  const bx = -fs * 0.6, by = -h - fs * 0.55;

  fx.beginPath();
  fx.roundRect(bx, by, w, h, h / 2);
  fx.moveTo(bx + fs * 0.7, by + h - 2);
  fx.quadraticCurveTo(bx + fs * 0.4, by + h + fs * 0.35, -fs * 0.15, 0);
  fx.quadraticCurveTo(bx + fs * 1.1, by + h + fs * 0.25, bx + fs * 1.6, by + h - 2);
  fx.closePath();
  fx.shadowColor = "rgba(255,190,220,0.55)";
  fx.shadowBlur = 18 * dpr;
  fx.fillStyle = "#fffaf6";
  fx.fill();
  fx.shadowBlur = 0;

  fx.fillStyle = "#3a2440";
  fx.textAlign = "center";
  fx.textBaseline = "middle";
  fx.fillText(text, bx + w / 2, by + h / 2 + fs * 0.04);
  fx.restore();
}

function paintGlow(t, dt, traceP, bgP, textP, fade, mewAge, eyes, clock) {
  fx.setTransform(1, 0, 0, 1, 0, 0);
  fx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
  fx.globalCompositeOperation = "lighter";

  if (t < T.traceEnd + 0.35) {
    const [x, y] = W2S(...tracePoint(traceP * TRACE_TOTAL));
    const a = 1 - smooth(T.traceEnd, T.traceEnd + 0.35, t);
    glowDot(x, y, 70 * dpr, "255,215,150", a);
    sparkle(x, y, 26 * dpr, a, clock * 3);
    for (let i = 0; i < 3; i++) addSpark(x, y, "255,225,170", 40 * dpr, rand(0.5, 1.1), rand(1, 2.4) * dpr, 30 * dpr);
  }

  if (t > T.bgStart - 0.1 && t < T.bgEnd + 0.1) {
    const q = clamp((t - T.bgStart) / (T.bgEnd - T.bgStart));
    const R = easeInOut(q) * Math.hypot(VW, VH) * 1.2;
    const ang = Math.PI * (0.52 + 0.3 * q);
    const [hx, hy] = W2S(WW + OX + Math.cos(ang) * R, -OY + Math.sin(ang) * R);
    glowDot(hx, hy, 110 * dpr, "255,190,80", 0.85);
    sparkle(hx, hy, 40 * dpr, 1, clock * 4);
    for (let i = 0; i < 14; i++) addSpark(hx, hy, "255,200,90", 90 * dpr, rand(0.8, 1.8), rand(1, 3) * dpr, 40 * dpr);
  }

  const pen = textPen(textP);
  if (pen) {
    const [x, y] = W2S(...pen);
    glowDot(x, y, 45 * dpr, "255,220,120", 0.8);
    sparkle(x, y, 22 * dpr, 0.9, clock * 5);
    for (let i = 0; i < 4; i++) addSpark(x, y, "255,230,150", 50 * dpr, rand(0.5, 1.2), rand(1, 2.2) * dpr, 25 * dpr);
  }

  if (bgP > 0.9) {
    const [sx, sy] = W2S(TREE_X, 52);
    sparkle(sx, sy, (34 + 6 * Math.sin(clock * 2)) * dpr, 0.85 * fade, clock * 0.4);
    treeLights.forEach((l, i) => {
      if (i % 3) return;
      const a = Math.pow(Math.max(0, Math.sin(clock * l.sp * 0.35 + l.ph)), 40);
      if (a > 0.05) {
        const [x, y] = W2S(l.x, l.y);
        sparkle(x, y, 14 * dpr, a * fade, 0);
      }
    });
  }
  for (const s of S.sparks) {
    s.age += dt;
    s.vy += s.gravity * dt;
    s.vx *= 0.985;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    const a = (1 - s.age / s.life) * (0.6 + 0.4 * Math.sin(s.age * 25)) * fade;
    fx.fillStyle = `rgba(${s.color},${Math.max(0, a)})`;
    fx.fillRect(s.x, s.y, s.size, s.size);
  }
  S.sparks = S.sparks.filter((s) => s.age < s.life);

  fx.globalCompositeOperation = "source-over";

  if (t > T.bgEnd && t < T.flashEnd) {
    const f = Math.sin(((t - T.bgEnd) / (T.flashEnd - T.bgEnd)) * Math.PI);
    fx.fillStyle = `rgba(255,252,245,${f * 0.5})`;
    fx.fillRect(0, 0, fxCanvas.width, fxCanvas.height);
  }

  const [bx, by] = toWorld([262, 112]);
  bubble("mew!", bx, by, mewAge, 1.5);
  bubble("merry meowmas!", bx, by, t - WAVE.start - 0.2, WAVE.end - WAVE.start);
}

function worldFromEvent(e) {
  const r = stage.getBoundingClientRect();
  const sx = ((e.clientX - r.left) / r.width) * VW - OX, sy = ((e.clientY - r.top) / r.height) * VH - OY;
  return [(sx - CAM_X) / Z + CAM_X, (sy - CAM_Y) / Z + CAM_Y, r];
}

window.addEventListener("pointermove", (e) => {
  const [x, y] = worldFromEvent(e);
  S.mouse = { x, y, last: S.clock };
});

glCanvas.addEventListener("pointerdown", (e) => {
  const [x, y, r] = worldFromEvent(e);
  S.ripples.push({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, t: S.clock });
  const [cx] = toWorld([185, 300]);
  const onCat = Math.abs(x - cx) < 170 && y > 250 && y < 840;
  if (onCat && S.time > T.open) {
    S.clickMew = S.clock;
    playMeow();
    for (let i = 0; i < 6; i++) {
      S.hearts.push({ x: cx + rand(-120, 120), y: rand(320, 380), vx: rand(-25, 25), s: rand(12, 22), age: -i * 0.1 });
    }
  }
});

window.addEventListener("keydown", (e) => {
  if (e.key === "r" || e.key === "R") restart();
});

window.addEventListener("resize", resize);
resize();
requestAnimationFrame(frame);


  const audio = document.getElementById("bg-audio");
  const btn = document.getElementById("sound-btn");

  async function startMutedAutoplay() {
    audio.muted = true;
    try {
      await audio.play();
    } catch (_) {}
  }

  async function unlockSound() {
    try {
      audio.muted = false;
      audio.volume = 0.5;
      await audio.play();
      btn.textContent = "Mute Suara";
      removeListeners();
    } catch (err) {
      console.warn("Gagal unmute:", err);
    }
  }

  function removeListeners() {
    document.removeEventListener("pointerdown", unlockSound);
    document.removeEventListener("keydown", unlockSound);
  }

  window.addEventListener("DOMContentLoaded", startMutedAutoplay);
  document.addEventListener("pointerdown", unlockSound, { once: true });
  document.addEventListener("keydown", unlockSound, { once: true });

  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (audio.paused) {
      audio.muted = false;
      await audio.play();
      btn.textContent = "Mute Suara";
    } else {
      audio.muted = !audio.muted;
      btn.textContent = audio.muted ? "Nyalakan Suara" : "Mute Suara";
    }
  });
