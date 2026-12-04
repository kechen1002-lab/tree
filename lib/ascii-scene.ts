import { DEFAULT_WISH_TEXT, normalizeWish, wrapWishLines } from "./wish-rules";

export type PerformanceTier = "high" | "balanced" | "lite";

export type SceneMode = "storyboard" | "interactive";

export interface SceneOptions {
  tier?: PerformanceTier;
  mode?: SceneMode;
  /** 0 = rotating 3D tree, 0..0.42 = dissolve into mist, 0.42..1 = gather into wish */
  interactiveMorph?: number;
  /** Whether the user has saved a custom wish (false -> uses Make a Wish dialogue) */
  hasCustomWish?: boolean;
}

export interface WishTarget {
  x: number;
  y: number;
  role: "words" | "outline";
}

export interface PrecomputedWish {
  key: string;
  isDefaultDialogue: boolean;
  lines: string[];
  fontSize: number;
  spacing: number;
  targets: WishTarget[];
}

export const SCENE = {
  width: 720,
  height: 1280,
  duration: 20,
  particleMessage: "Merry Christmas",
  wishMessage: DEFAULT_WISH_TEXT,
  morphOverride: null as number | null,
};

const TAU = Math.PI * 2;
const LETTERS = "MERRYCHRISTMAS";

let seed = 20261225;
function rnd() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
function letter(i: number) {
  return LETTERS[((i % LETTERS.length) + LETTERS.length) % LETTERS.length];
}
function smooth(v: number) {
  const x = Math.max(0, Math.min(1, v));
  return x * x * (3 - 2 * x);
}
function mix(a: number, b: number, v: number) {
  return a + (b - a) * v;
}
function fractional(v: number) {
  return v - Math.floor(v);
}

export function projectWorld(x: number, y: number, z: number, yaw = 0) {
  const rx = x * Math.cos(yaw) + z * Math.sin(yaw);
  const rz = z * Math.cos(yaw) - x * Math.sin(yaw);
  const scale = 1600 / (1600 - rz);
  return {
    x: 360 + rx * scale,
    y: 640 + (y - 640 + rz * 0.08) * scale,
    z: rz,
    scale,
  };
}

export function flashIntensity(seconds: number) {
  return Math.max(
    0,
    ...[0.55, 1.25, 1.95].map((peak) =>
      Math.max(0, 1 - Math.abs(seconds - peak) / 0.17),
    ),
  );
}

export function keypadInputState(seconds: number, total: number) {
  const count = Math.max(0, Math.floor(total));
  if (seconds < 0.1 || count === 0) return { visible: 0, active: -1, hop: 0 };
  const step = 0.115;
  const elapsed = seconds - 0.1;
  const visible = Math.min(count, Math.floor(elapsed / step) + 1);
  const active = visible - 1;
  const age = elapsed - active * step;
  return {
    visible,
    active,
    hop: age >= 0 && age < step ? Math.sin((Math.PI * age) / step) * 7 : 0,
  };
}

export type TimelinePhase =
  | "message"
  | "firstMist"
  | "gatherTree"
  | "tree"
  | "secondMist"
  | "gatherDialogue"
  | "dialogue"
  | "gesture";

export function timelineState(seconds: number) {
  const t = ((seconds % SCENE.duration) + SCENE.duration) % SCENE.duration;
  let phase: TimelinePhase;
  let progress = 0;
  let messageAlpha = 0;
  let treeAlpha = 0;
  let dialogueAlpha = 0;

  if (t < 2.7) {
    phase = "message";
    messageAlpha = 1;
  } else if (t < 5.4) {
    phase = "firstMist";
    progress = smooth((t - 2.7) / 2.7);
    messageAlpha = 1 - progress;
  } else if (t < 8.9) {
    phase = "gatherTree";
    progress = smooth((t - 5.4) / 3.5);
    treeAlpha = progress;
  } else if (t < 14.3) {
    phase = "tree";
    treeAlpha = 1;
  } else if (t < 16.7) {
    phase = "secondMist";
    progress = smooth((t - 14.3) / 2.4);
    treeAlpha = 1 - progress;
  } else if (t < 19.2) {
    phase = "gatherDialogue";
    progress = smooth((t - 16.7) / 2.5);
    dialogueAlpha = progress;
  } else {
    phase = "dialogue";
    dialogueAlpha = 1;
  }

  return {
    t,
    phase,
    progress,
    messageAlpha,
    treeAlpha,
    dialogueAlpha,
    flash: flashIntensity(t),
  };
}

export function backgroundBlend(seconds: number) {
  return smooth((timelineState(seconds).t - 2.7) / 6.2);
}

export function morphAmount(seconds: number) {
  return 1 - timelineState(seconds).treeAlpha;
}

const tree: Array<{
  x: number;
  y: number;
  z: number;
  glyph: string;
  color: string;
  phase: number;
  tier: number;
}> = [];
const star: Array<{
  x: number;
  y: number;
  z: number;
  dist: number;
  glyph: string;
  phase: number;
}> = [];

const palettes = [
  ["#38e8bc", "#12be8e", "#8dfae0", "#24a8b0"],
  ["#48e8aa", "#16bd98", "#a9f7de", "#4298d9"],
  ["#1fd08d", "#62f0cd", "#4eb2e2", "#c2fae3"],
  ["#2bc984", "#90f3dc", "#3aa4d4", "#65d8a8"],
];

for (let tier = 0; tier < 4; tier++) {
  const top = 255 + tier * 150;
  const height = 205 + tier * 20;
  const maxR = 82 + tier * 58;
  const count = 480 + tier * 150;
  for (let i = 0; i < count; i++) {
    const v = rnd();
    const a = rnd() * TAU;
    const surface = 0.72 + rnd() * 0.28;
    const r = (10 + v * maxR) * surface;
    tree.push({
      x: Math.cos(a) * r,
      y: top + v * height,
      z: Math.sin(a) * r,
      glyph: letter(i + tier * 3),
      color: palettes[tier][Math.floor(rnd() * 4)],
      phase: rnd() * TAU,
      tier,
    });
  }
}

const snow: Array<{
  x: number;
  y: number;
  z: number;
  speed: number;
  phase: number;
  glyph: string;
}> = [];
for (let i = 0; i < 210; i++) {
  snow.push({
    x: rnd() * 720,
    y: rnd() * 1280,
    z: rnd(),
    speed: 10 + rnd() * 27,
    phase: rnd() * TAU,
    glyph: i % 5 ? "o" : "O",
  });
}

function starRadius(a: number) {
  const n = (((a + Math.PI / 2 + TAU * 10) % TAU) / (TAU / 10));
  const f = n % 1;
  return mix(Math.floor(n) % 2 ? 21 : 55, (Math.floor(n) + 1) % 2 ? 21 : 55, f);
}
for (let i = 0; i < 520; i++) {
  const a = rnd() * TAU;
  const dist = Math.sqrt(rnd());
  const r = starRadius(a) * dist;
  star.push({
    x: Math.cos(a) * r,
    y: 222 + Math.sin(a) * r,
    z: rnd() < 0.5 ? -16 : 16,
    dist,
    glyph: letter(i),
    phase: rnd() * TAU,
  });
}
for (let i = 0; i < 150; i++) {
  const a = rnd() * TAU;
  const r = starRadius(a);
  star.push({
    x: Math.cos(a) * r,
    y: 222 + Math.sin(a) * r,
    z: -16 + rnd() * 32,
    dist: 1,
    glyph: letter(i + 7),
    phase: rnd() * TAU,
  });
}

export function makeTrunk() {
  const points: Array<{
    x: number;
    y: number;
    z: number;
    glyph: string;
    part: "bark" | "root";
    phase: number;
  }> = [];
  for (let y = 865; y <= 1015; y += 9) {
    const r = 26 + ((y - 865) / 150) * 9;
    for (let j = 0; j < 24; j++) {
      const a = (j * TAU) / 24;
      points.push({
        x: Math.cos(a) * r,
        y,
        z: Math.sin(a) * r,
        glyph: letter(j + Math.floor(y / 9)),
        part: "bark",
        phase: (j + y) * 0.15,
      });
    }
  }
  for (const side of [-1, 1]) {
    for (let branch = 0; branch < 3; branch++) {
      for (let i = 0; i <= 12; i++) {
        const x = side * (24 + i * 5.4);
        const y = 992 + i * 2.25 + branch * 2;
        const z = -13 + branch * 19 + i * 1.2;
        for (let w = -1; w <= 1; w++) {
          points.push({
            x: x + w * 3,
            y: y + w * 3,
            z: z + w * 3,
            glyph: letter(i + branch + w + 13),
            part: "root",
            phase: i * 0.4,
          });
        }
      }
    }
  }
  return points;
}

export function makeGiftBox({
  cx,
  cy,
  size,
  depth,
  color,
  ribbonColor,
}: {
  cx: number;
  cy: number;
  size: number;
  depth: number;
  color: string;
  ribbonColor: string;
}) {
  const points: Array<{
    cx: number;
    cy: number;
    x: number;
    y: number;
    z: number;
    face: "front" | "side" | "top" | "bow";
    ribbon: boolean;
    edge: boolean;
    color: string;
    glyph: string;
    phase: number;
  }> = [];
  const half = size / 2;
  const d = depth / 2;
  const steps = Math.round(size / 8);
  const sideSteps = Math.round(depth / 8);
  let n = 0;

  function add(
    x: number,
    y: number,
    z: number,
    face: "front" | "side" | "top" | "bow",
    ribbon = false,
    edge = false,
  ) {
    points.push({
      cx,
      cy,
      x,
      y,
      z,
      face,
      ribbon,
      edge,
      color: ribbon ? ribbonColor : color,
      glyph: letter(n++),
      phase: (n * 1.61) % TAU,
    });
  }

  for (let iy = 0; iy <= steps; iy++) {
    for (let ix = 0; ix <= steps; ix++) {
      const x = -half + (ix * size) / steps;
      const y = -half + (iy * size) / steps;
      add(
        x,
        y,
        d,
        "front",
        Math.abs(x) < size * 0.13 || Math.abs(y) < size * 0.13,
        ix === 0 || iy === 0 || ix === steps || iy === steps,
      );
    }
  }
  for (let iy = 0; iy <= steps; iy++) {
    for (let iz = 0; iz <= sideSteps; iz++) {
      const y = -half + (iy * size) / steps;
      const z = -d + (iz * depth) / sideSteps;
      add(
        half,
        y,
        z,
        "side",
        Math.abs(y) < size * 0.13,
        iy === 0 || iy === steps || iz === 0 || iz === sideSteps,
      );
    }
  }
  for (let ix = 0; ix <= steps; ix++) {
    for (let iz = 0; iz <= sideSteps; iz++) {
      const x = -half + (ix * size) / steps;
      const z = -d + (iz * depth) / sideSteps;
      add(
        x,
        -half,
        z,
        "top",
        Math.abs(x) < size * 0.13 || Math.abs(z) < depth * 0.17,
        ix === 0 || ix === steps || iz === 0 || iz === sideSteps,
      );
    }
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 36; i++) {
      const a = (i * TAU) / 36;
      add(
        sign * (13 + 14 * Math.cos(a)),
        -half - 13 - 11 * Math.sin(a),
        d * 0.65 + 7 * Math.sin(a),
        "bow",
        true,
      );
    }
  }
  for (let i = -2; i <= 2; i++) add(i * 3, -half - 13, d * 0.65, "bow", true);
  return points;
}

export function makeDialogOutline(top = 475, bottom = 790) {
  const points: WishTarget[] = [];
  const add = (x: number, y: number) => points.push({ x, y, role: "outline" });
  const r = 36;
  const left = 65;
  const right = 655;

  for (let x = left + r; x <= right - r; x += 6) {
    add(x, top);
    if (x <= 445 || x >= 483) add(x, bottom);
  }
  for (let y = top + r; y <= bottom - r; y += 6) {
    add(left, y);
    add(right, y);
  }
  for (const [cx, cy, start] of [
    [left + r, top + r, Math.PI],
    [right - r, top + r, Math.PI * 1.5],
    [right - r, bottom - r, 0],
    [left + r, bottom - r, Math.PI * 0.5],
  ] as const) {
    for (let i = 0; i <= 12; i++) {
      const a = start + (i * Math.PI) / 2 / 12;
      add(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
  }
  for (let i = 0; i <= 15; i++) {
    const v = i / 15;
    add(445 + 38 * v, bottom + 60 * v);
    add(483 - 13 * v, bottom + 60 - 60 * v);
  }
  return points;
}

const trunk = makeTrunk();
const gifts = [
  ...makeGiftBox({
    cx: -190,
    cy: 927,
    size: 100,
    depth: 56,
    color: "#ef5b7a",
    ribbonColor: "#ffe39a",
  }),
  ...makeGiftBox({
    cx: 0,
    cy: 940,
    size: 110,
    depth: 62,
    color: "#6177e9",
    ribbonColor: "#ffe49e",
  }),
  ...makeGiftBox({
    cx: 190,
    cy: 925,
    size: 98,
    depth: 54,
    color: "#f37a64",
    ribbonColor: "#ffeaad",
  }),
];

export function getSceneGeometry() {
  return { tree, star, trunk, gifts };
}

function deterministicShuffle<T>(arr: T[], seedInit: number): T[] {
  let local = seedInit;
  for (let i = arr.length - 1; i > 0; i--) {
    local = (local * 1664525 + 1013904223) >>> 0;
    const j = local % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Greeting targets (opening Merry Christmas)
let messageCacheKey = "";
let messageTargets: Array<{ x: number; y: number; slot: number }> = [];
let messageLayout: {
  lines: string[];
  fontSize: number;
  spacing: number;
  glyphs: Array<{ char: string; x: number; y: number; slot: number }>;
} = { lines: ["MERRY", "CHRISTMAS"], fontSize: 48, spacing: 76, glyphs: [] };

// Precomputed wish targets (either default Make a Wish dialogue or custom user wish)
const wishTargetCache = new Map<string, PrecomputedWish>();

export function setParticleMessage(value: string) {
  const next = normalizeWish(value) || DEFAULT_WISH_TEXT;
  SCENE.wishMessage = next;
  if (typeof document !== "undefined") {
    precomputeWishTargets(next);
  }
}

export function setMorphProgress(value: number | null = null) {
  SCENE.morphOverride =
    value === null ? null : Math.max(0, Math.min(1, Number(value) || 0));
}

function getGreetingTargets() {
  if (messageCacheKey === SCENE.particleMessage && messageTargets.length) {
    return messageTargets;
  }
  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d")!;
  const message = SCENE.particleMessage.trim();
  const isGreeting = /^merry christmas$/i.test(message);
  const lines = isGreeting ? ["MERRY", "CHRISTMAS"] : [message];
  const fontSize = isGreeting ? 48 : 66;
  c.font = `900 ${fontSize}px Menlo, Monaco, "PingFang SC", sans-serif`;
  const spacing = isGreeting ? 76 : 98;
  const glyphs: Array<{ char: string; x: number; y: number; slot: number }> = [];
  const targets: Array<{ x: number; y: number; slot: number }> = [];

  for (const [row, line] of lines.slice(0, 5).entries()) {
    const y = 640 + (row - (lines.length - 1) / 2) * spacing;
    let left = 360 - c.measureText(line).width / 2;
    for (const char of Array.from(line)) {
      const width = c.measureText(char).width;
      const x = left + width / 2;
      left += width;
      const slot = glyphs.length;
      glyphs.push({ char, x, y, slot });
      const margin = 10;
      const w = Math.ceil(width + margin * 2);
      const h = Math.ceil(fontSize * 1.5 + margin * 2);
      const mask = document.createElement("canvas");
      mask.width = w;
      mask.height = h;
      const m = mask.getContext("2d")!;
      m.font = c.font;
      m.textAlign = "center";
      m.textBaseline = "middle";
      m.fillStyle = "#fff";
      m.fillText(char, w / 2, h / 2);
      const data = m.getImageData(0, 0, w, h).data;
      for (let py = 0; py < h; py += 4) {
        for (let px = 0; px < w; px += 4) {
          if (data[(py * w + px) * 4 + 3] > 100) {
            targets.push({
              x: Math.round(x + px - w / 2),
              y: Math.round(y + py - h / 2),
              slot,
            });
          }
        }
      }
    }
  }

  messageLayout = { lines: lines.slice(0, 5), fontSize, spacing, glyphs };
  deterministicShuffle(targets, 14159);
  messageTargets = targets.length ? targets : [{ x: 360, y: 640, slot: 0 }];
  messageCacheKey = SCENE.particleMessage;
  return messageTargets;
}

/**
 * Precompute English-letter particle coordinates for any Chinese/English wish (up to 40 chars).
 * Called eagerly on wish submission so palm-trigger morph starts instantly with zero hitch.
 */
export function precomputeWishTargets(rawWish?: string): PrecomputedWish {
  const normalized = normalizeWish(rawWish ?? SCENE.wishMessage) || DEFAULT_WISH_TEXT;
  const isDefaultDialogue = /^make a wish$/i.test(normalized);
  const key = isDefaultDialogue ? "__DEFAULT_MAKE_A_WISH__" : normalized;

  const cached = wishTargetCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = 1280;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  c.textAlign = "center";
  c.textBaseline = "middle";

  if (isDefaultDialogue) {
    c.font = '900 78px Menlo, Monaco, "PingFang SC", sans-serif';
    c.fillText("MAKE A", 360, 602, 515);
    c.fillText("WISH", 360, 704, 515);
    const data = c.getImageData(0, 0, 720, 1280).data;
    const targets: WishTarget[] = makeDialogOutline(475, 790);
    for (let y = 535; y < 755; y += 5) {
      for (let x = 105; x < 615; x += 5) {
        if (data[(y * 720 + x) * 4 + 3] > 100) {
          targets.push({ x, y, role: "words" });
        }
      }
    }
    deterministicShuffle(targets, 912231);
    const computed: PrecomputedWish = {
      key,
      isDefaultDialogue: true,
      lines: ["MAKE A", "WISH"],
      fontSize: 78,
      spacing: 102,
      targets,
    };
    wishTargetCache.set(key, computed);
    return computed;
  }

  // Dynamic font-size & multi-line auto-wrap for CJK + English wishes
  const fontFamily =
    '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", Menlo, sans-serif';
  const maxWidth = 544;
  let fontSize = 72;
  let lines: string[] = [];

  for (const candidateSize of [74, 66, 58, 52, 46, 42]) {
    c.font = `900 ${candidateSize}px ${fontFamily}`;
    const wrapped = wrapWishLines(
      normalized,
      maxWidth,
      (s) => c.measureText(s).width,
      6,
    );
    fontSize = candidateSize;
    lines = wrapped;
    if (wrapped.length <= 4 || candidateSize === 42) {
      lines = wrapped.slice(0, 5);
      break;
    }
  }

  c.font = `900 ${fontSize}px ${fontFamily}`;
  const spacing = Math.round(fontSize * 1.42);
  const blockHeight = (lines.length - 1) * spacing + fontSize * 1.4;
  const centerY = 632;

  for (const [row, line] of lines.entries()) {
    const y = centerY + (row - (lines.length - 1) / 2) * spacing;
    c.fillText(line, 360, y, maxWidth + 20);
  }

  const minY = Math.max(210, Math.floor(centerY - blockHeight / 2 - 40));
  const maxY = Math.min(1040, Math.ceil(centerY + blockHeight / 2 + 40));
  const data = c.getImageData(0, 0, 720, 1280).data;

  // Finer sampling for smaller Chinese text so complex strokes stay super crisp
  const step = fontSize <= 48 ? 3 : 4;
  const wordTargets: WishTarget[] = [];
  for (let y = minY; y < maxY; y += step) {
    for (let x = 60; x < 660; x += step) {
      if (data[(y * 720 + x) * 4 + 3] > 95) {
        wordTargets.push({ x, y, role: "words" });
      }
    }
  }

  // Delicate framing constellation halo around the wish block (subtle English-letter particles)
  const frameTop = Math.max(250, Math.round(centerY - blockHeight / 2 - 64));
  const frameBottom = Math.min(990, Math.round(centerY + blockHeight / 2 + 64));
  const outlineTargets: WishTarget[] = [];
  for (let x = 96; x <= 624; x += 14) {
    outlineTargets.push({ x, y: frameTop, role: "outline" });
    outlineTargets.push({ x, y: frameBottom, role: "outline" });
  }

  deterministicShuffle(wordTargets, 618033);
  deterministicShuffle(outlineTargets, 314159);

  // Give ~90% of particles to crisp wish text and ~10% to subtle top/bottom constellation lines
  const combined = wordTargets.length
    ? [...wordTargets, ...outlineTargets.slice(0, Math.min(outlineTargets.length, 90))]
    : [{ x: 360, y: 640, role: "words" as const }];

  const computed: PrecomputedWish = {
    key,
    isDefaultDialogue: false,
    lines,
    fontSize,
    spacing,
    targets: combined,
  };
  wishTargetCache.set(key, computed);
  return computed;
}

// Glyph sprite cache for fast 60fps rendering
const glyphCache = new Map<string, HTMLCanvasElement>();
function drawGlyphPoint(
  ctx: CanvasRenderingContext2D,
  p: {
    x: number;
    y: number;
    glyph: string;
    color: string;
    size: number;
    alpha: number;
    glow: number;
  },
) {
  const size = Math.max(6, Math.round(p.size));
  const glow = Math.max(0, Math.round(p.glow));
  const key = `${p.glyph}|${p.color}|${size}|${glow}`;
  let glyph = glyphCache.get(key);
  if (!glyph) {
    if (glyphCache.size > 2400) glyphCache.clear();
    glyph = document.createElement("canvas");
    const pad = glow * 3 + size * 2;
    glyph.width = size * 2 + pad;
    glyph.height = size * 2 + pad;
    const c = glyph.getContext("2d")!;
    c.font = `600 ${size}px Menlo, Monaco, Consolas, monospace`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = p.color;
    if (glow > 0) {
      c.shadowColor = p.color;
      c.shadowBlur = glow;
    }
    c.fillText(p.glyph, glyph.width / 2, glyph.height / 2);
    glyphCache.set(key, glyph);
  }
  ctx.globalAlpha = p.alpha;
  ctx.drawImage(glyph, p.x - glyph.width / 2, p.y - glyph.height / 2);
  ctx.globalAlpha = 1;
}

function drawTextSnow(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  size: number,
  color: string,
  glow: number,
  alpha: number,
) {
  drawGlyphPoint(ctx, { x, y, glyph: s, color, size, alpha, glow });
}

function drawMessageHalo(
  ctx: CanvasRenderingContext2D,
  alpha: number,
  t: number,
  pop = 1,
  typed = Infinity,
) {
  if (alpha <= 0.001) return;
  const { glyphs, fontSize } = messageLayout;
  ctx.save();
  ctx.translate(360, 640);
  ctx.scale(pop, pop);
  ctx.translate(-360, -640);
  ctx.globalAlpha = alpha * (0.05 + 0.014 * Math.sin(t * 1.8));
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `900 ${fontSize}px Menlo, Monaco, sans-serif`;
  ctx.fillStyle = "#ffe4ab";
  ctx.shadowColor = "#f6ca73";
  ctx.shadowBlur = 26;
  for (const glyph of glyphs) {
    if (glyph.slot < typed) ctx.fillText(glyph.char, glyph.x, glyph.y);
  }
  ctx.restore();
}

function drawWishAtmosphere(
  ctx: CanvasRenderingContext2D,
  alpha: number,
  t: number,
  wish: PrecomputedWish,
) {
  if (alpha <= 0.001) return;
  ctx.save();
  const pulse = 0.96 + 0.04 * Math.sin(t * 1.5);
  const glow = ctx.createRadialGradient(360, 636, 30, 360, 636, 400);
  glow.addColorStop(0, `rgba(232, 190, 108, ${alpha * 0.14 * pulse})`);
  glow.addColorStop(0.55, `rgba(56, 146, 138, ${alpha * 0.05 * pulse})`);
  glow.addColorStop(1, "rgba(222, 177, 96, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 240, 720, 800);

  if (wish.isDefaultDialogue) {
    ctx.fillStyle = `rgba(10, 22, 48, ${alpha * 0.74})`;
    ctx.beginPath();
    ctx.moveTo(101, 475);
    ctx.lineTo(619, 475);
    ctx.quadraticCurveTo(655, 475, 655, 511);
    ctx.lineTo(655, 754);
    ctx.quadraticCurveTo(655, 790, 619, 790);
    ctx.lineTo(483, 790);
    ctx.lineTo(483, 850);
    ctx.lineTo(445, 790);
    ctx.lineTo(101, 790);
    ctx.quadraticCurveTo(65, 790, 65, 754);
    ctx.lineTo(65, 511);
    ctx.quadraticCurveTo(65, 475, 101, 475);
    ctx.closePath();
    ctx.fill();
  } else {
    // Subtle luminous typography under-glow for legibility of Chinese/English wishes
    const fontFamily =
      '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", Menlo, sans-serif';
    ctx.globalAlpha = alpha * (0.065 + 0.015 * Math.sin(t * 1.6));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${wish.fontSize}px ${fontFamily}`;
    ctx.fillStyle = "#ffe5ab";
    ctx.shadowColor = "#f5c76f";
    ctx.shadowBlur = 24;
    for (const [row, line] of wish.lines.entries()) {
      const y = 632 + (row - (wish.lines.length - 1) / 2) * wish.spacing;
      ctx.fillText(line, 360, y, 564);
    }
  }
  ctx.restore();
}

function mistPosition(
  i: number,
  p: { phase: number },
  t: number,
  second = false,
) {
  const xSeed = fractional(Math.sin((i + 1) * (second ? 23.37 : 12.99)) * 43758.5453);
  const ySeed = fractional(Math.sin((i + 1) * (second ? 59.18 : 78.23)) * 12715.735);
  const drift = second ? Math.max(0, t - 14.3) : Math.max(0, t - 2.7);
  const spread = 0.25 + 0.75 * Math.sin(Math.PI * ySeed);
  return {
    x: 360 + (xSeed - 0.5) * 760 * spread + Math.sin(t * 0.75 + p.phase) * 31,
    y: 220 + ySeed * 790 + (drift % 6) * (second ? 24 : 32),
    z: (xSeed - 0.5) * 170,
  };
}

function breathed(q: { x: number; y: number }, t: number) {
  const scale = 1 + 0.014 * Math.sin(t * 1.45);
  return {
    x: 360 + (q.x - 360) * scale,
    y: 640 + (q.y - 640) * scale,
  };
}

function tierConfig(tier: PerformanceTier) {
  if (tier === "lite") {
    return {
      treeStep: 2,
      snowStep: 2,
      spiralCount: 280,
      starStep: 2,
      giftStep: 2,
      glowScale: 0.35,
    };
  }
  if (tier === "balanced") {
    return {
      treeStep: 1,
      snowStep: 1,
      spiralCount: 380,
      starStep: 1,
      giftStep: 1,
      glowScale: 0.65,
    };
  }
  return {
    treeStep: 1,
    snowStep: 1,
    spiralCount: 460,
    starStep: 1,
    giftStep: 1,
    glowScale: 1,
  };
}

export function renderAt(
  ctx: CanvasRenderingContext2D,
  seconds: number,
  options: SceneOptions = {},
) {
  const tier = options.tier ?? "high";
  const cfg = tierConfig(tier);
  const mode = options.mode ?? "storyboard";

  const state = timelineState(seconds);
  const t = mode === "interactive" ? seconds : state.t;

  // Determine interactive vs storyboard state
  const interactiveMorph =
    SCENE.morphOverride !== null
      ? SCENE.morphOverride
      : mode === "interactive"
        ? Math.max(0, Math.min(1, options.interactiveMorph ?? 0))
        : null;

  let effectivePhase: TimelinePhase = state.phase;
  let treeAlpha = state.treeAlpha;
  let messageAlpha = state.messageAlpha;
  let wishAlpha = state.dialogueAlpha;
  let dissolveProgress = 0;
  let gatherProgress = 0;

  if (interactiveMorph !== null) {
    messageAlpha = 0;
    if (interactiveMorph <= 0.001) {
      effectivePhase = "tree";
      treeAlpha = 1;
      wishAlpha = 0;
    } else if (interactiveMorph < 0.42) {
      effectivePhase = "secondMist";
      dissolveProgress = smooth(interactiveMorph / 0.42);
      treeAlpha = 1 - dissolveProgress;
      wishAlpha = 0;
    } else if (interactiveMorph < 0.995) {
      effectivePhase = "gatherDialogue";
      gatherProgress = smooth((interactiveMorph - 0.42) / 0.58);
      treeAlpha = 0;
      wishAlpha = gatherProgress;
    } else {
      effectivePhase = "dialogue";
      treeAlpha = 0;
      wishAlpha = 1;
    }
  } else {
    dissolveProgress = state.progress;
    gatherProgress = state.dialogueAlpha;
  }

  ctx.clearRect(0, 0, 720, 1280);
  ctx.fillStyle = "#071735";
  ctx.fillRect(0, 0, 720, 1280);

  const bgBlend = interactiveMorph === null ? backgroundBlend(state.t) : 1;
  if (bgBlend > 0) {
    ctx.save();
    ctx.globalAlpha = bgBlend;
    const bg = ctx.createLinearGradient(0, 0, 0, 1280);
    bg.addColorStop(0, "#060d24");
    bg.addColorStop(0.52, "#0e1b3d");
    bg.addColorStop(1, "#070d22");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 720, 1280);

    const radius = 185 + 325 * bgBlend + 18 * Math.sin(t * 0.9);
    const halo = ctx.createRadialGradient(360, 645, 32, 360, 645, radius);
    halo.addColorStop(0, "rgba(24,132,118,.34)");
    halo.addColorStop(0.48, "rgba(26,76,104,.16)");
    halo.addColorStop(1, "rgba(7,13,34,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 130, 720, 940);

    if (treeAlpha > 0.05) {
      const starGlow = ctx.createRadialGradient(360, 230, 10, 360, 230, 190);
      starGlow.addColorStop(0, `rgba(255,222,138,${0.14 * treeAlpha})`);
      starGlow.addColorStop(1, "rgba(255,222,138,0)");
      ctx.fillStyle = starGlow;
      ctx.fillRect(140, 40, 440, 380);
    }
    ctx.restore();
  }

  // Opening stays pure solid navy without snow; snow soaks in gently with bgBlend
  if (bgBlend > 0.001) {
    for (let i = 0; i < snow.length; i += cfg.snowStep) {
      const s = snow[i];
      const yy = ((s.y + t * s.speed) % 1350) - 35;
      const xx = s.x + Math.sin(t * 0.75 + s.phase) * 15;
      const snowAlpha =
        bgBlend * (0.16 + 0.52 * s.z) * (0.88 + 0.12 * Math.sin(t * 1.6 + s.phase));
      drawTextSnow(
        ctx,
        s.glyph,
        xx,
        yy,
        5.5 + s.z * 5.5,
        "#d4e6ff",
        Math.round(s.z * 1.6 * cfg.glowScale),
        snowAlpha,
      );
    }
  }

  const yaw = ((t - 8.9) * TAU) / 14;
  const greeting =
    effectivePhase === "message" || effectivePhase === "firstMist"
      ? getGreetingTargets()
      : null;
  const typed =
    effectivePhase === "message"
      ? keypadInputState(state.t, messageLayout.glyphs.length)
      : null;

  const activeWishText =
    options.hasCustomWish === false && mode === "storyboard"
      ? DEFAULT_WISH_TEXT
      : SCENE.wishMessage;
  const wish =
    effectivePhase === "gatherDialogue" || effectivePhase === "dialogue"
      ? precomputeWishTargets(activeWishText)
      : null;

  const messagePop = effectivePhase === "message" ? 1 + 0.025 * state.flash : 1;
  if (messageAlpha > 0.001) {
    drawMessageHalo(ctx, messageAlpha, t, messagePop, typed?.visible ?? Infinity);
  }
  if (wish && wishAlpha > 0.001) {
    drawWishAtmosphere(ctx, wishAlpha, t, wish);
  }

  const pts: Array<{
    x: number;
    y: number;
    z: number;
    glyph: string;
    color: string;
    size: number;
    alpha: number;
    glow: number;
  }> = [];

  for (let i = 0; i < tree.length; i += cfg.treeStep) {
    const p = tree[i];
    const q = projectWorld(p.x, p.y, p.z, yaw + (p.tier % 2 ? -0.1 : 0.1));
    const treePos = breathed(q, t);
    const fog = mistPosition(i, p, t, false);
    const fogLater = mistPosition(i, p, t, true);

    let x = treePos.x;
    let y = treePos.y;
    let z = q.z;
    let size = Math.max(9, 12 * q.scale);
    const shimmer = 0.9 + 0.1 * Math.sin(t * 2.1 + p.phase);
    let alpha = Math.min(1, (0.56 + (0.44 * (q.z + 260)) / 520) * shimmer);
    let color = p.color;
    let glow = q.z > 0 ? Math.round(2 * cfg.glowScale) : 0;

    if (effectivePhase === "message" && greeting && typed) {
      const msg = greeting[(i * 13) % greeting.length];
      if (msg.slot >= typed.visible) continue;
      const active = msg.slot === typed.active;
      x =
        360 +
        (msg.x - 360) * messagePop +
        (active ? Math.round(Math.sin(t * 40 + i) * 1.5) : 0);
      y =
        640 +
        (msg.y - 640) * messagePop -
        (active ? Math.round(typed.hop) : 0);
      z = 0;
      size = 7.8 + Math.round(state.flash);
      alpha = 0.84 + 0.16 * state.flash;
      color =
        i % 10 === 0 ? "#b5f7e6" : i % 5 === 0 ? "#fff5d6" : "#ffe4a6";
      glow = Math.round((3 + 4 * state.flash) * cfg.glowScale);
    } else if (effectivePhase === "firstMist" && greeting) {
      const msg = greeting[(i * 13) % greeting.length];
      const v = state.progress;
      const swirl = Math.sin(Math.PI * v) * 32;
      x = mix(msg.x, fog.x, v) + Math.cos(p.phase + t * 1.7) * swirl;
      y = mix(msg.y, fog.y, v) + Math.sin(p.phase + t * 1.7) * swirl;
      z = fog.z;
      size = 10.5 - 2.8 * v;
      alpha = 0.82 - 0.56 * v;
      color = i % 7 === 0 ? "#c4f8ea" : "#ecd4a0";
      glow = Math.round((4 - 2 * v) * cfg.glowScale);
    } else if (effectivePhase === "gatherTree") {
      const v = state.progress;
      const swirl = Math.sin(Math.PI * v) * 62;
      x = mix(fog.x, treePos.x, v) + Math.cos(p.phase + t * 1.3) * swirl;
      y = mix(fog.y, treePos.y, v) + Math.sin(p.phase + t * 1.3) * swirl;
      z = mix(fog.z, q.z, v);
      size = mix(8, Math.max(9, 12 * q.scale), v);
      alpha = mix(0.25, Math.min(1, 0.57 + (0.43 * (q.z + 260)) / 520), v);
      color = v > 0.46 ? p.color : i % 5 === 0 ? "#f2e2b2" : "#8fd0c0";
      glow = Math.round((v > 0.55 ? 2 : 3) * cfg.glowScale);
    } else if (effectivePhase === "secondMist") {
      const v = dissolveProgress;
      const swirl = Math.sin(Math.PI * v) * 58;
      x = mix(treePos.x, fogLater.x, v) + Math.cos(p.phase + t * 1.6) * swirl;
      y = mix(treePos.y, fogLater.y, v) + Math.sin(p.phase + t * 1.6) * swirl;
      z = mix(q.z, fogLater.z, v);
      size = mix(Math.max(9, 12 * q.scale), 8, v);
      alpha = mix(alpha, 0.28, v);
      color = v > 0.48 ? (i % 6 === 0 ? "#b8f4e4" : "#e3d6ad") : p.color;
      glow = Math.round(2 * cfg.glowScale);
    } else if (
      (effectivePhase === "gatherDialogue" || effectivePhase === "dialogue") &&
      wish
    ) {
      const target = wish.targets[(i * 13) % wish.targets.length];
      const v = wishAlpha;
      const swirl = Math.sin(Math.PI * v) * 44;
      x = mix(fogLater.x, target.x, v) + Math.cos(p.phase + t * 1.2) * swirl;
      y = mix(fogLater.y, target.y, v) + Math.sin(p.phase + t * 1.2) * swirl;
      const breath = 1 + 0.005 * Math.sin(t * 1.4 + p.phase * 0.15);
      x = 360 + (x - 360) * breath;
      y = 640 + (y - 640) * breath;
      const isWords = target.role === "words";
      const targetWordSize = wish.isDefaultDialogue
        ? 10.5
        : wish.fontSize <= 48
          ? 8.2
          : 9.4;
      z = isWords ? 20 : 0;
      size = mix(8, isWords ? targetWordSize : 8.8, v);
      alpha = mix(0.25, isWords ? 0.96 : 0.72, v);
      color = isWords
        ? i % 8 === 0
          ? "#c4f8ea"
          : i % 5 === 0
            ? "#fff5d8"
            : "#ffe4aa"
        : "#e8c98a";
      glow = Math.round((isWords ? 5 : 3) * cfg.glowScale);
    }

    pts.push({ x, y, z, glyph: p.glyph, color, size, alpha, glow });
  }

  const objectAlpha = smooth((treeAlpha - 0.18) / 0.82);
  if (objectAlpha > 0.01) {
    for (let i = 0; i < trunk.length; i += cfg.treeStep) {
      const p = trunk[i];
      const q = projectWorld(p.x, p.y, p.z, yaw);
      const b = breathed(q, t);
      pts.push({
        x: b.x,
        y: b.y,
        z: q.z,
        glyph: p.glyph,
        color: q.z > 0 ? "#c48858" : "#734830",
        size: 12.5 * q.scale,
        alpha: objectAlpha * (0.65 + (0.35 * (q.z + 40)) / 80),
        glow: Math.round(1 * cfg.glowScale),
      });
    }
    for (let i = 0; i < cfg.spiralCount; i++) {
      const v = i / (cfg.spiralCount - 1);
      const r = 16 + v * 242;
      const a = v * TAU * 4.15 + 0.1;
      const q = projectWorld(Math.cos(a) * r, 273 + v * 665, Math.sin(a) * r, yaw);
      const b = breathed(q, t);
      const pulse = 0.9 + 0.1 * Math.sin(t * 2.4 - v * 10);
      pts.push({
        x: b.x,
        y: b.y,
        z: q.z + 5,
        glyph: letter(i + 4),
        color: q.z > 0 ? (i % 7 === 0 ? "#fff7d6" : "#ffe798") : "#a87f3a",
        size: q.z > 0 ? 14.5 : 11.5,
        alpha: objectAlpha * (q.z > 0 ? 0.96 : 0.54) * pulse,
        glow: Math.round((q.z > 0 ? 10 : 4) * cfg.glowScale),
      });
    }
  }

  pts.sort((a, b) => a.z - b.z);
  for (const p of pts) drawGlyphPoint(ctx, p);

  if (objectAlpha > 0.01) {
    const starPts = [];
    for (let i = 0; i < star.length; i += cfg.starStep) {
      const p = star[i];
      const q = projectWorld(p.x, p.y, p.z, yaw * 0.75);
      const b = breathed(q, t);
      const core = p.dist < 0.52;
      starPts.push({
        x: b.x,
        y: b.y,
        z: q.z,
        glyph: p.glyph,
        color: q.z > 0 ? (core ? "#fff9dc" : "#ffe48f") : "#c89644",
        size: 10.5 * q.scale,
        alpha: objectAlpha * (0.78 + 0.22 * Math.sin(t * 2.2 + p.phase) ** 2),
        glow: Math.round((q.z > 0 ? (core ? 10 : 8) : 3) * cfg.glowScale),
      });
    }
    starPts.sort((a, b) => a.z - b.z);
    for (const p of starPts) drawGlyphPoint(ctx, p);

    const boxYaw = 0.39 + Math.sin(t * 0.6) * 0.04;
    const giftPts = [];
    for (let i = 0; i < gifts.length; i += cfg.giftStep) {
      const p = gifts[i];
      const x = p.x * Math.cos(boxYaw) + p.z * Math.sin(boxYaw);
      const z = p.z * Math.cos(boxYaw) - p.x * Math.sin(boxYaw) + 280;
      const q = projectWorld(p.cx + x, p.cy + p.y, z);
      let color = p.color;
      if (p.face === "side" && !p.ribbon) {
        color =
          p.color === "#6177e9"
            ? "#4658b6"
            : p.color === "#ef5b7a"
              ? "#ba3e63"
              : "#c25847";
      }
      if (p.face === "top" && !p.ribbon) {
        color =
          p.color === "#6177e9"
            ? "#8a9aff"
            : p.color === "#ef5b7a"
              ? "#ff92a8"
              : "#ffb090";
      }
      giftPts.push({
        x: q.x,
        y: q.y,
        z: q.z + (p.ribbon ? 100 : 0),
        glyph: p.glyph,
        color,
        size: 10 * q.scale,
        alpha: objectAlpha * (p.ribbon ? 1 : 0.84),
        glow: Math.round(
          (p.ribbon ? (p.face === "bow" ? 9 : 6) : 1) * cfg.glowScale,
        ),
      });
    }
    giftPts.sort((a, b) => a.z - b.z);
    for (const p of giftPts) drawGlyphPoint(ctx, p);
  }
}

export function detectInitialPerformanceTier(): PerformanceTier {
  if (typeof navigator === "undefined") return "high";
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const mobile = isIOS || /Android|Mobile/i.test(ua);
  const cores = navigator.hardwareConcurrency ?? 8;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;

  // iOS Safari caps/spoofs hardwareConcurrency (often 4 or 2) and omits deviceMemory;
  // modern iPhones handle "balanced" (with Bloom & crisp DPR) smoothly.
  if (isIOS) return "balanced";
  if ((memory !== undefined && memory <= 2) || (!mobile && cores <= 2)) return "lite";
  if (mobile || cores <= 4 || (memory !== undefined && memory <= 4)) return "balanced";
  return "high";
}
