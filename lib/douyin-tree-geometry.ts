import * as THREE from "three";
import { DEFAULT_WISH_TEXT, normalizeWish, wrapWishLines } from "./wish-rules.ts";

export type QualityTier = "high" | "balanced" | "lite";

/**
 * Exact crown profile visible in the Douyin reference video (depth 0 = tip, 1 = lowest boughs).
 */
const CROWN_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.0, 0.015],
  [0.12, 0.075],
  [0.26, 0.16],
  [0.42, 0.25],
  [0.58, 0.37],
  [0.74, 0.48],
  [0.85, 0.55],
  [0.93, 0.46],
  [1.0, 0.29],
];

export const TREE_TOP_Y = 2.65;
export const TREE_CROWN_HEIGHT = 4.35;
export const TREE_GROUND_Y = -2.28;
export const TREE_RADIUS_SCALE = 3.5;

export function crownRadius(depth: number): number {
  const d = Math.max(0, Math.min(1, depth));
  for (let i = 1; i < CROWN_PROFILE.length; i++) {
    const [top, small] = CROWN_PROFILE[i - 1];
    const [bottom, large] = CROWN_PROFILE[i];
    if (d <= bottom) {
      const part = (d - top) / (bottom - top);
      return small + (large - small) * part;
    }
  }
  return CROWN_PROFILE[CROWN_PROFILE.length - 1][1];
}

function createRng(seedInit = 51225) {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface PineSpray {
  originX: number;
  originY: number;
  originZ: number;
  angle: number;
  length: number;
  width: number;
  lift: number;
  curl: number;
  level: number;
  tierIndex: number;
  tint: number;
}

/**
 * Builds distinct stepped botanical branch tiers (whorls) with organic radial boughs,
 * drooping tips, and real shadow crevices between tiers — never a uniform cone!
 */
export function buildPineSprays(count = 260): PineSpray[] {
  const rand = createRng(51225);
  const sprays: PineSpray[] = [];
  const tierCount = 13;

  // Allocate sprays across 13 distinct stepped whorls (fewer near tip, fuller on lower boughs)
  const weights: number[] = [];
  let weightSum = 0;
  for (let t = 0; t < tierCount; t++) {
    const frac = (t + 0.5) / tierCount;
    const w = 0.35 + Math.pow(frac, 0.85) * 1.45;
    weights.push(w);
    weightSum += w;
  }

  let built = 0;
  for (let tierIdx = 0; tierIdx < tierCount; tierIdx++) {
    const isLast = tierIdx === tierCount - 1;
    const tierSprays = isLast
      ? Math.max(8, count - built)
      : Math.max(6, Math.round((weights[tierIdx] / weightSum) * count));
    built += tierSprays;

    // Stepped tier height with subtle natural organic jitter so tiers visibly layer like a real spruce
    const baseLevel = 0.025 + (tierIdx / (tierCount - 1)) * 0.945;
    const tierOffsetAngle = tierIdx * 2.39996 + rand() * 0.4;

    for (let k = 0; k < tierSprays; k++) {
      const slotAngle = tierOffsetAngle + (k / tierSprays) * Math.PI * 2;
      const angle = slotAngle + (rand() - 0.5) * (0.45 / Math.sqrt(tierSprays));
      const level = Math.min(0.992, Math.max(0.015, baseLevel + (rand() - 0.5) * 0.032));

      // Prominent organic branch-length variation creates jagged, feathery spruce silhouette
      const prominence = k % 3 === 0 ? 1.12 + rand() * 0.14 : 0.78 + rand() * 0.24;
      let reach = crownRadius(level) * TREE_RADIUS_SCALE * prominence;
      reach *= 1 + 0.12 * Math.sin(3 * angle + level * 6.5);

      const bend = 0.28 + 0.22 * level + (rand() - 0.5) * 0.12;
      const originY = TREE_TOP_Y - TREE_CROWN_HEIGHT * level + (rand() - 0.5) * 0.035;
      const originX = 0.04 * Math.sin(4 * level) + (rand() - 0.5) * 0.03;
      const originZ = 0.04 * Math.cos(4 * level + 1) + (rand() - 0.5) * 0.03;

      sprays.push({
        originX,
        originY,
        originZ,
        angle,
        length: reach,
        width: Math.max(0.16, reach * (0.28 + rand() * 0.16)),
        lift: (0.04 + 0.12 * level) * (0.7 + rand() * 0.5),
        curl: bend,
        level,
        tierIndex: tierIdx,
        tint: rand(),
      });
    }
  }

  return sprays.slice(0, count);
}

export const WISH_FONT_FAMILY =
  '"Nunito", "Resource Han Rounded SC", "Resource Han Rounded CN", "Yuanti SC", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif';

export interface WishSampleResult {
  positions: Float32Array;
  textMask: Float32Array;
}

function splitGraphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const seg = new Intl.Segmenter("zh-CN", { granularity: "grapheme" });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

function measureTrackedWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  trackingPx: number,
): number {
  const chars = splitGraphemes(text);
  if (chars.length === 0) return 0;
  let width = 0;
  for (let i = 0; i < chars.length; i++) {
    width += ctx.measureText(chars[i]).width;
    if (i < chars.length - 1) width += trackingPx;
  }
  return width;
}

function fillTrackedTextCentered(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  y: number,
  trackingPx: number,
): void {
  const chars = splitGraphemes(text);
  if (chars.length === 0) return;
  const totalWidth = measureTrackedWidth(ctx, text, trackingPx);
  let cursorX = centerX - totalWidth / 2;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = "left";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    ctx.fillText(ch, cursorX, y);
    cursorX += ctx.measureText(ch).width + trackingPx;
  }
  ctx.textAlign = prevAlign;
}

/**
 * Sample slender, high-resolution 3D particle coordinates for a 40-char Chinese/English wish sentence.
 * English renders in Inter (light sans-serif); Chinese renders in TencentSans (腾讯体).
 * Only actual glyph pixels receive textMask = 1.0; surplus particles receive 0.0 so they fade away cleanly with zero backdrop curtain.
 */
export function sampleWishTextLayout(
  wishText: string,
  count: number,
  options?: { portrait?: boolean },
): WishSampleResult {
  const normalized = normalizeWish(wishText) || DEFAULT_WISH_TEXT;
  const out = new Float32Array(count * 3);
  const textMask = new Float32Array(count);
  const rand = createRng(73319);

  if (typeof document === "undefined") {
    return { positions: out, textMask };
  }

  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 720;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const portrait = Boolean(options?.portrait);
  const maxWidth = portrait ? 920 : 1320;
  const fontWeight = 400;
  const trackingRatio = 0.085;
  let fontSize = portrait ? 82 : 90;
  let lines: string[] = [];

  for (const size of portrait ? [82, 74, 66, 58, 50] : [90, 80, 70, 60, 52]) {
    ctx.font = `${fontWeight} ${size}px ${WISH_FONT_FAMILY}`;
    const trackingPx = size * trackingRatio;
    const wrapped = wrapWishLines(
      normalized,
      maxWidth,
      (s) => measureTrackedWidth(ctx, s, trackingPx),
      5,
    );
    fontSize = size;
    lines = wrapped;
    if (wrapped.length <= (portrait ? 4 : 3) || size === (portrait ? 50 : 52)) {
      lines = wrapped.slice(0, portrait ? 5 : 4);
      break;
    }
  }

  ctx.font = `${fontWeight} ${fontSize}px ${WISH_FONT_FAMILY}`;
  const trackingPx = fontSize * trackingRatio;
  const spacing = Math.round(fontSize * 1.66);
  lines.forEach((line, row) => {
    const y = canvas.height / 2 + (row - (lines.length - 1) / 2) * spacing;
    fillTrackedTextCentered(ctx, line, canvas.width / 2, y, trackingPx);
  });

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const pts: Array<[number, number]> = [];
  const step = 2;
  for (let y = 16; y < canvas.height - 16; y += step) {
    for (let x = 16; x < canvas.width - 16; x += step) {
      if (data[(y * canvas.width + x) * 4 + 3] > 96) {
        pts.push([x, y]);
      }
    }
  }

  for (let i = pts.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }

  // Gently flatten vertical height (~0.88x) for sleeker, slightly wider letter proportions.
  // On portrait phones, keep horizontal span compact so text never clips past screen edges.
  const scaleX = (portrait ? 4.6 : 6.4) / canvas.width;
  const scaleY = (portrait ? 2.55 : 2.88 * 0.88) / canvas.height;
  // Allocate 1-2 crisp particles per sampled thin-stroke pixel; NEVER assign surplus particles as text!
  const textSlots =
    pts.length > 0
      ? Math.min(count, Math.max(pts.length, Math.min(Math.floor(count * 0.72), pts.length * 2)))
      : 0;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    if (i < textSlots && pts.length > 0) {
      const [px, py] = pts[i % pts.length];
      out[i3] = (px - canvas.width / 2) * scaleX + (rand() - 0.5) * 0.003;
      out[i3 + 1] = -(py - canvas.height / 2) * scaleY + 0.25 + (rand() - 0.5) * 0.003;
      out[i3 + 2] = (rand() - 0.5) * 0.032;
      textMask[i] = 1.0;
    } else {
      // Gently disperse non-text particles far outward as they fade to 0 alpha (no curtain behind text)
      const angle = rand() * Math.PI * 2;
      const radius = 7.5 + rand() * 6.5;
      out[i3] = Math.cos(angle) * radius;
      out[i3 + 1] = (rand() - 0.5) * 8.0 + 0.5;
      out[i3 + 2] = -4.0 - rand() * 6.0;
      textMask[i] = 0.0;
    }
  }

  return { positions: out, textMask };
}

export function sampleWishTextPositions(
  wishText: string,
  count: number,
): Float32Array {
  return sampleWishTextLayout(wishText, count).positions;
}

export interface FoliageData {
  count: number;
  positions: Float32Array;
  scatterPositions: Float32Array;
  wishPositions: Float32Array;
  wishTextMask: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  randoms: Float32Array;
}

/**
 * Generates authentic forked evergreen pine-needle clusters along each stepped bough
 * with dramatic light-green outer tips to deep shadowed-green inner boughs!
 */
export function buildFoliageData(
  sprays: PineSpray[],
  tier: QualityTier,
  wishText: string,
): FoliageData {
  const tuftsPerSpray = tier === "lite" ? 34 : tier === "balanced" ? 56 : 68;
  const count = sprays.length * tuftsPerSpray;
  const rand = createRng(20261201);

  const positions = new Float32Array(count * 3);
  const scatterPositions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const randoms = new Float32Array(count * 4);

  // Distinct botanical pine-needle gradient: deep shadowed fir -> rich spruce -> luminous light pine green
  const cDeepShadow = new THREE.Color("#03150a");
  const cDarkPine = new THREE.Color("#0a3219");
  const cMidSpruce = new THREE.Color("#195b2f");
  const cFreshGreen = new THREE.Color("#3b914c");
  const cLightSprout = new THREE.Color("#73c978");
  const cFrostedTip = new THREE.Color("#b8e6c6");
  const tmpColor = new THREE.Color();

  let idx = 0;
  for (const sp of sprays) {
    const cosA = Math.cos(sp.angle);
    const sinA = Math.sin(sp.angle);
    const perpX = -sinA;
    const perpZ = cosA;

    for (let j = 0; j < tuftsPerSpray; j++) {
      // Arrange tufts along the main bough spine AND left/right forked lateral sub-twigs!
      const along = Math.pow(rand(), 0.78); // 0 = trunk core, 1 = outer tip
      const forkMode = j % 3; // 0 = central shoot, 1 = left lateral twig, 2 = right lateral twig
      const sideSign = forkMode === 1 ? -1 : forkMode === 2 ? 1 : 0;
      const twigReach = forkMode === 0 ? 0 : (0.28 + rand() * 0.72) * sp.width * (1.0 - along * 0.45);
      // Lateral twigs angle slightly forward along the main bough like real spruce needles
      const forwardFromTwig = forkMode === 0 ? 0 : Math.abs(twigReach) * 0.48;
      const effAlong = Math.min(1.08, along + forwardFromTwig / Math.max(0.25, sp.length));

      // Vertical bough droop + slight upward feathered tip turn (signature spruce shape!)
      const droop = -sp.curl * effAlong * effAlong * 0.68 + Math.pow(effAlong, 3.0) * sp.lift * 0.45;
      // Upper needles sit slightly higher and catch light; lower needles sit in deep bough shadow
      const heightOffset = (rand() - 0.52) * 0.14 * (1.0 - along * 0.35);

      const px = sp.originX + cosA * sp.length * effAlong + perpX * (sideSign * twigReach + (rand() - 0.5) * 0.045);
      const py = sp.originY + droop + heightOffset;
      const pz = sp.originZ + sinA * sp.length * effAlong + perpZ * (sideSign * twigReach + (rand() - 0.5) * 0.045);

      const i3 = idx * 3;
      const i4 = idx * 4;
      positions[i3] = px;
      positions[i3 + 1] = py;
      positions[i3 + 2] = pz;

      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      const sr = 2.6 + Math.pow(rand(), 0.68) * 6.8;
      scatterPositions[i3] = Math.sin(phi) * Math.cos(theta) * sr * 1.2;
      scatterPositions[i3 + 1] = Math.cos(phi) * sr * 0.78 + 0.3;
      scatterPositions[i3 + 2] = Math.sin(phi) * Math.sin(theta) * sr - 0.4;

      // Strong, natural light-green to dark-green layering:
      // - inner core & underside of bough = deep shadowed pine green
      // - mid bough = classic forest spruce
      // - outer upper tips = bright light pine green & occasional frosted tip
      const upperLit = heightOffset > -0.01 ? 1.0 : 0.0;
      const lightScore =
        effAlong * 0.72 +
        upperLit * 0.24 +
        (1.0 - sp.level) * 0.1 +
        (rand() - 0.5) * 0.14;

      if (lightScore > 1.02 && rand() > 0.58) {
        tmpColor.copy(cLightSprout).lerp(cFrostedTip, rand() * 0.55);
      } else if (lightScore > 0.78) {
        tmpColor.copy(cFreshGreen).lerp(cLightSprout, Math.min(1, (lightScore - 0.78) * 3.4));
      } else if (lightScore > 0.5) {
        tmpColor.copy(cMidSpruce).lerp(cFreshGreen, (lightScore - 0.5) / 0.28);
      } else if (lightScore > 0.26) {
        tmpColor.copy(cDarkPine).lerp(cMidSpruce, (lightScore - 0.26) / 0.24);
      } else {
        tmpColor.copy(cDeepShadow).lerp(cDarkPine, Math.max(0, lightScore / 0.26));
      }

      colors[i3] = tmpColor.r;
      colors[i3 + 1] = tmpColor.g;
      colors[i3 + 2] = tmpColor.b;

      // Sized specifically so each procedural pine-needle fan sprig shows fine spiky individual needles!
      sizes[idx] = 4.6 + rand() * 4.4 + (effAlong > 0.72 ? 1.4 : 0);
      randoms[i4] = rand(); // rotation + twinkle phase
      randoms[i4 + 1] = rand(); // swirl factor
      randoms[i4 + 2] = Math.floor(rand() * 16); // sprig & ASCII atlas cell index (0..15)
      randoms[i4 + 3] = 0;
      idx++;
    }
  }

  const wishLayout = sampleWishTextLayout(wishText, count);
  for (let i = 0; i < count; i++) {
    randoms[i * 4 + 3] = wishLayout.textMask[i];
  }

  return {
    count,
    positions,
    scatterPositions,
    wishPositions: wishLayout.positions,
    wishTextMask: wishLayout.textMask,
    colors,
    sizes,
    randoms,
  };
}

/**
 * Procedural 4x4 Pine-Needle Sprig Texture Atlas!
 * Every cell draws a real radiating fan of fine spiky pine needles (7-13 thin needles)
 * with slightly brighter needle tips and darker twig base, giving authentic botanical pine texture.
 */
export function createPineNeedleAtlas(): THREE.CanvasTexture {
  const cell = 128;
  const cols = 4;
  const canvas = document.createElement("canvas");
  canvas.width = cell * cols;
  canvas.height = cell * cols;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const rand = createRng(918273);

  for (let i = 0; i < 16; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = col * cell + cell / 2;
    const cy = row * cell + cell / 2;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rand() * Math.PI * 2);

    // Draw a realistic feathery conifer twig with fine spiky needles radiating out from a short stem
    const stemLen = 20 + rand() * 14;
    const needlePairs = 7 + Math.floor(rand() * 5);

    // Central woody/dark needle spine
    ctx.strokeStyle = "rgba(185, 195, 185, 0.75)";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-stemLen * 0.7, 0);
    ctx.lineTo(stemLen * 0.85, 0);
    ctx.stroke();

    // Fine individual spiky pine needles branching off at natural 35-65° angles
    for (let n = 0; n < needlePairs; n++) {
      const f = n / Math.max(1, needlePairs - 1);
      const sx = -stemLen * 0.65 + f * stemLen * 1.4;
      const needleLen = (18 + rand() * 16) * (0.68 + 0.38 * Math.sin(f * Math.PI));

      for (const side of [-1, 1]) {
        const ang = side * (0.42 + rand() * 0.45);
        const ex = sx + Math.cos(ang) * needleLen;
        const ey = Math.sin(ang) * needleLen;

        // Gradient along each needle: darker near stem -> brighter crisp tip!
        const grad = ctx.createLinearGradient(sx, 0, ex, ey);
        grad.addColorStop(0, "rgba(170, 182, 172, 0.85)");
        grad.addColorStop(0.65, "rgba(235, 248, 236, 0.96)");
        grad.addColorStop(1, "rgba(255, 255, 255, 0.0)");

        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.1 + rand() * 1.1;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }

    // Star-burst crown needles right at the shoot tip
    for (let t = -2; t <= 2; t++) {
      const ang = t * 0.28 + (rand() - 0.5) * 0.1;
      const len = 14 + rand() * 12;
      const sx = stemLen * 0.72;
      const ex = sx + Math.cos(ang) * len;
      const ey = Math.sin(ang) * len;
      const grad = ctx.createLinearGradient(sx, 0, ex, ey);
      grad.addColorStop(0, "rgba(220, 240, 224, 0.92)");
      grad.addColorStop(1, "rgba(255, 255, 255, 0.0)");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/**
 * Exact outer spiral spine coordinate at progress u in [0..1] (bottom skirt -> star spire).
 */
export function evaluateWindingSpinePoint(progress: number): THREE.Vector3 {
  const depth = 0.955 - 0.925 * progress;
  const ripple = Math.sin(8.7 * depth + 0.6);
  const turns = 2.65 * (1 - progress) + 0.045 * Math.sin(Math.PI * progress);
  const angle = Math.PI * 2 * (turns + 0.03 * ripple) + 1.06;
  const spread = 1.015 + 0.045 * Math.cos(2.4 * angle + depth);
  const radius = (crownRadius(depth) * spread + 0.012 + 0.012 * depth) * TREE_RADIUS_SCALE;
  const drop = (0.035 + 0.065 * depth) * Math.sin(angle + 0.45);
  const y = TREE_TOP_Y - TREE_CROWN_HEIGHT * depth + drop;
  return new THREE.Vector3(radius * Math.cos(angle), y, radius * Math.sin(angle));
}

export interface VelvetMistData {
  count: number;
  positions: Float32Array;
  progress: Float32Array;
  sizes: Float32Array;
  phases: Float32Array;
}

/**
 * Pure-particle velvety blurred mist puffs hugging the outer spiral (ZERO sharp tube edges!).
 */
export function buildSpiralVelvetMist(tier: QualityTier): VelvetMistData {
  const count = tier === "lite" ? 520 : tier === "balanced" ? 880 : 1050;
  const rand = createRng(77123);

  const positions = new Float32Array(count * 3);
  const progressArr = new Float32Array(count);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const progress = i / (count - 1);
    const spine = evaluateWindingSpinePoint(progress);
    const spread = 0.09 + 0.14 * (1 - progress);
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const dist = Math.pow(rand(), 1.3) * spread;

    const i3 = i * 3;
    positions[i3] = spine.x + Math.sin(phi) * Math.cos(theta) * dist;
    positions[i3 + 1] = spine.y + Math.cos(phi) * dist * 0.68;
    positions[i3 + 2] = spine.z + Math.sin(phi) * Math.sin(theta) * dist;
    progressArr[i] = progress;
    sizes[i] = 16.0 + rand() * 18.0 * (0.65 + 0.35 * (1 - progress));
    phases[i] = rand() * Math.PI * 2;
  }

  return { count, positions, progress: progressArr, sizes, phases };
}

export interface WindingTrailData {
  count: number;
  positions: Float32Array;
  progress: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  phases: Float32Array;
  coreMask: Float32Array;
}

/**
 * Ultra-fine diamond stardust particles swirling gracefully around the velvety blurred spiral band.
 */
export function buildWindingTrailData(tier: QualityTier): WindingTrailData {
  const samples = tier === "lite" ? 2200 : tier === "balanced" ? 3800 : 4800;
  const rand = createRng(88421);

  const positions = new Float32Array(samples * 3);
  const progressArr = new Float32Array(samples);
  const colors = new Float32Array(samples * 3);
  const sizes = new Float32Array(samples);
  const phases = new Float32Array(samples);
  const coreMask = new Float32Array(samples);

  const cPureStar = new THREE.Color("#fffaf0");
  const cWarmGold = new THREE.Color("#ffe096");
  const cIceSilver = new THREE.Color("#ece7dc");
  const tmp = new THREE.Color();

  for (let i = 0; i < samples; i++) {
    const progress = i / (samples - 1);
    const spine = evaluateWindingSpinePoint(progress);
    const isCore = rand() < 0.42;

    const envelope = isCore
      ? 0.08 + 0.11 * (1 - progress)
      : 0.25 + 0.38 * (1 - progress);
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const dist = Math.pow(rand(), isCore ? 1.35 : 0.82) * envelope;

    const i3 = i * 3;
    positions[i3] = spine.x + Math.sin(phi) * Math.cos(theta) * dist;
    positions[i3 + 1] = spine.y + Math.cos(phi) * dist * 0.72;
    positions[i3 + 2] = spine.z + Math.sin(phi) * Math.sin(theta) * dist;
    progressArr[i] = progress;
    coreMask[i] = isCore ? 1.0 : 0.0;

    const pick = rand();
    if (pick < 0.48) tmp.copy(cPureStar);
    else if (pick < 0.68) tmp.copy(cIceSilver);
    else tmp.copy(cWarmGold);

    colors[i3] = tmp.r;
    colors[i3 + 1] = tmp.g;
    colors[i3 + 2] = tmp.b;

    sizes[i] = isCore
      ? 1.5 + rand() * 1.8
      : 1.1 + Math.pow(rand(), 1.8) * 1.9;
    phases[i] = rand() * Math.PI * 2;
  }

  return {
    count: samples,
    positions,
    progress: progressArr,
    colors,
    sizes,
    phases,
    coreMask,
  };
}

export interface FairyLightsData {
  count: number;
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  phases: Float32Array;
}

/**
 * Delicate warm glowing fairy lights nestled inside the pine boughs.
 */
export function buildFairyLightsData(
  sprays: PineSpray[],
  tier: QualityTier,
): FairyLightsData {
  const count = tier === "lite" ? 240 : tier === "balanced" ? 360 : 420;
  const rand = createRng(314159);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  const palette = [
    new THREE.Color("#fff5cc"),
    new THREE.Color("#ffe291"),
    new THREE.Color("#ffd06b"),
    new THREE.Color("#f0f5ff"),
  ];

  for (let i = 0; i < count; i++) {
    const sp = sprays[Math.floor(rand() * sprays.length)];
    const t = 0.36 + rand() * 0.58;
    const side = (rand() - 0.5) * sp.width * (1 - t * 0.5);
    const cosA = Math.cos(sp.angle);
    const sinA = Math.sin(sp.angle);
    const droop = -sp.curl * t * t * 0.68 + Math.pow(t, 3.0) * sp.lift * 0.45;

    const i3 = i * 3;
    positions[i3] = sp.originX + cosA * sp.length * t - sinA * side;
    positions[i3 + 1] = sp.originY + droop + (rand() - 0.45) * 0.12;
    positions[i3 + 2] = sp.originZ + sinA * sp.length * t + cosA * side;

    const c = palette[Math.floor(rand() * palette.length)];
    colors[i3] = c.r;
    colors[i3 + 1] = c.g;
    colors[i3 + 2] = c.b;

    sizes[i] = 2.4 + rand() * 2.2;
    phases[i] = rand() * Math.PI * 2;
  }

  return { count, positions, colors, sizes, phases };
}

export interface OrnamentSpec {
  /** Attachment point on the underside of the outer pine twig */
  anchor: [number, number, number];
  /** Length of the delicate hanging thread from twig to bauble cap */
  stringLen: number;
  /** Radius of the satin-glass bauble */
  radius: number;
  color: string;
  swayPhase: number;
  swaySpeed: number;
}

/**
 * Hanging crimson, wine-red, and antique-gold ornaments suspended gently beneath
 * outer drooping pine boughs with delicate threads & gold caps (rendered via InstancedMesh).
 */
export function buildOrnamentSpecs(sprays: PineSpray[]): OrnamentSpec[] {
  const rand = createRng(20251225);
  const specs: OrnamentSpec[] = [];
  const count = 46;

  // Prefer outer-reaching boughs across middle-to-lower tiers so ornaments hang naturally in the silhouette
  const eligible = sprays.filter((sp) => sp.level >= 0.14 && sp.level <= 0.92);
  const pool = eligible.length ? eligible : sprays;

  const palette = [
    "#9e1b24", // velvet crimson
    "#ba272f", // warm holiday red
    "#7c1623", // deep wine burgundy
    "#c9973a", // antique champagne gold
    "#dbb35c", // soft satin gold
    "#cfc2a6", // warm winter pearl
  ];

  for (let i = 0; i < count; i++) {
    const sp = pool[Math.floor(((i + 0.3 + rand() * 0.4) / count) * pool.length) % pool.length];
    // Anchor right near the outer feathery tip so the ornament dangles beneath the bough instead of embedded inside
    const t = 0.78 + rand() * 0.19;
    const sideOffset = (rand() - 0.5) * sp.width * 0.35;
    const cosA = Math.cos(sp.angle);
    const sinA = Math.sin(sp.angle);
    const perpX = -sinA;
    const perpZ = cosA;
    const droop = -sp.curl * t * t * 0.68 + Math.pow(t, 3.0) * sp.lift * 0.45;

    const rPick = rand();
    let color: string;
    if (rPick < 0.34) color = palette[0];
    else if (rPick < 0.58) color = palette[1];
    else if (rPick < 0.7) color = palette[2];
    else if (rPick < 0.84) color = palette[3];
    else if (rPick < 0.94) color = palette[4];
    else color = palette[5];

    specs.push({
      anchor: [
        sp.originX + cosA * sp.length * t + perpX * sideOffset,
        sp.originY + droop - 0.015,
        sp.originZ + sinA * sp.length * t + perpZ * sideOffset,
      ],
      stringLen: 0.06 + rand() * 0.055,
      radius: 0.038 + rand() * 0.02,
      color,
      swayPhase: rand() * Math.PI * 2,
      swaySpeed: 1.15 + rand() * 0.65,
    });
  }

  return specs;
}

/**
 * Fine glittering snow flecks resting on the moonlit winter ground plane.
 */
export function buildGroundSparkles(tier: QualityTier) {
  const count = tier === "lite" ? 900 : tier === "balanced" ? 1500 : 2200;
  const rand = createRng(90909);
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.72) * 14.5;
    const i3 = i * 3;
    positions[i3] = Math.cos(angle) * r;
    positions[i3 + 1] = TREE_GROUND_Y + 0.02 + rand() * 0.02;
    positions[i3 + 2] = Math.sin(angle) * r;
    sizes[i] = 1.3 + Math.pow(rand(), 2.0) * 2.4;
    phases[i] = rand() * Math.PI * 2;
  }

  return { count, positions, sizes, phases };
}

/**
 * Fine ambient 3D falling winter snow particles drifting across the midnight sky.
 */
export function buildFallingSnow(tier: QualityTier) {
  const count = tier === "lite" ? 580 : tier === "balanced" ? 980 : 1480;
  const rand = createRng(444111);
  const positions = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    positions[i3] = (rand() - 0.5) * 22;
    positions[i3 + 1] = rand() * 14 - 3.5;
    positions[i3 + 2] = (rand() - 0.5) * 18 - 1.5;
    scales[i] = rand();
    phases[i] = rand() * Math.PI * 2;
  }

  return { count, positions, scales, phases };
}

/**
 * Classic 3D extruded 5-pointed star geometry for the golden tree topper.
 */
export function createFivePointStarGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const points = 5;
  const outerR = 0.25;
  const innerR = 0.098;

  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points + Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.018,
    bevelThickness: 0.02,
  });
  geo.center();
  return geo;
}

/**
 * Crisp 4x4 English ASCII letter texture atlas used when tree particles morph into the user's wish.
 */
export function createAsciiLetterAtlas(): THREE.CanvasTexture {
  const letters = "MERRYCHRISTMAS*+";
  const cell = 128;
  const cols = 4;
  const canvas = document.createElement("canvas");
  canvas.width = cell * cols;
  canvas.height = cell * cols;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < 16; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = col * cell + cell / 2;
    const cy = row * cell + cell / 2;

    ctx.save();
    ctx.font = '400 76px "Nunito", -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(letters[i % letters.length], cx, cy + 4);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}
