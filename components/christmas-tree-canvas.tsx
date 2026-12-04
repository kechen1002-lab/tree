"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import {
  TREE_GROUND_Y,
  TREE_TOP_Y,
  buildFairyLightsData,
  buildFallingSnow,
  buildFoliageData,
  buildGroundSparkles,
  buildOrnamentSpecs,
  buildPineSprays,
  buildSpiralVelvetMist,
  buildWindingTrailData,
  createFivePointStarGeometry,
  createPineNeedleAtlas,
  sampleWishTextLayout,
  type QualityTier,
} from "../lib/douyin-tree-geometry";

export interface ChristmasTreeCanvasProps {
  tier: QualityTier;
  wishText: string;
  wishRevealed: boolean;
  auroraOpen?: boolean;
  galaxyOpen?: boolean;
  recordingMode?: boolean;
  indexSwipeImpulseRef: React.MutableRefObject<number>;
  keyboardYawVelRef: React.MutableRefObject<number>;
  resetSignal: number;
  starKindleSignal?: number;
  onStarClick?: () => void;
  onCanvasReady?: (canvas: HTMLCanvasElement) => void;
  onFpsSample: (fps: number) => void;
}

// Pre-allocated scratch objects so useFrame NEVER allocates memory.
const DUMMY_OBJ = new THREE.Object3D();
const CAM_DIR_SCRATCH = new THREE.Vector3();

function computeResponsiveFraming(width: number, height: number) {
  const aspect = height > 0 ? width / height : 1.6;
  const isPortrait = aspect < 0.85;
  // Pull camera smoothly back on portrait phones so the full tree skirt & outer spiral
  // fit comfortably inside the screen with balanced vertical breathing room.
  const rawDistance = aspect < 1 ? 6.6 / Math.max(0.38, aspect) : 9.5;
  const distance = Math.max(9.5, Math.min(14.8, rawDistance));
  const cameraY = isPortrait ? 0.30 : 0.35;
  const targetY = isPortrait ? 0.05 : 0.15;
  // Compensate point sprite size when further away on portrait screens so foliage & mist stay lush.
  const pointScale = Math.min(1.42, Math.max(1.0, Math.pow(distance / 9.5, 0.78)));
  return { aspect, isPortrait, distance, cameraY, targetY, pointScale };
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uWish;
  uniform float uAurora;
  varying vec3 vWorldPos;
  void main() {
    vec3 dir = normalize(vWorldPos);
    float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 zenith = vec3(0.0012, 0.0024, 0.0085);
    vec3 midSky = vec3(0.0030, 0.0065, 0.0240);
    vec3 horizon = vec3(0.0095, 0.0195, 0.0680);
    float horizonBand = smoothstep(0.66, 0.44, h);
    vec3 col = mix(zenith, midSky, smoothstep(0.95, 0.52, h));
    col = mix(col, horizon, horizonBand * 0.78);
    // Deepen upper midnight sapphire blue cleanly when aurora wish dialog floats over the tree
    vec3 deepSapphire = mix(vec3(0.0010, 0.0032, 0.0160), vec3(0.0045, 0.0125, 0.0520), smoothstep(0.92, 0.48, h));
    col = mix(col, deepSapphire, uAurora * 0.75);
    // Deepen the midnight backdrop during wish reveal for crisp high contrast
    col *= mix(1.0, 0.26, uWish);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const GROUND_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GROUND_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTreeVis;
  uniform float uWish;
  varying vec3 vWorldPos;
  void main() {
    float r = length(vWorldPos.xz);
    vec3 outerSnow = vec3(0.0028, 0.0058, 0.0235);
    vec3 midSnow = vec3(0.0082, 0.0165, 0.0560);
    vec3 poolGlow = vec3(0.0240, 0.0460, 0.1400);

    float pool = exp(-r * r * 0.095);
    float horizonMist = smoothstep(5.5, 22.0, r);

    vec3 col = mix(outerSnow, midSnow, smoothstep(14.0, 1.2, r));
    col = mix(col, poolGlow, pool * 0.92 * mix(1.0, 0.22, uWish));
    float trunkShadow = exp(-r * r * 1.35) * 0.64 * uTreeVis;
    col *= (1.0 - trunkShadow);
    col = mix(col, vec3(0.0078, 0.0160, 0.0560), horizonMist * 0.85);
    col *= mix(1.0, 0.26, uWish);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const FOLIAGE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uScatter;
  uniform float uWish;
  uniform float uAurora;
  uniform float uGalaxy;
  uniform float uPixelRatio;
  uniform float uPointScale;

  attribute vec3 aScatterPos;
  attribute vec3 aWishPos;
  attribute float aIsText;
  attribute vec3 aColor;
  attribute float aSize;
  attribute vec4 aRandom; // x: phase, y: swirl, z: glyphIndex, w: reserved

  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlyph;
  varying float vWish;
  varying float vSparkle;
  varying float vAngle;

  void main() {
    float phase = aRandom.x * 6.2831853;
    float swirl = sin(uScatter * 3.1415926) * (0.9 + aRandom.y * 1.2);

    vec3 p = mix(position, aScatterPos, uScatter);
    float ang = swirl * 0.55;
    float cs = cos(ang);
    float sn = sin(ang);
    p = vec3(
      p.x * cs - p.z * sn + cos(phase + uTime * 1.2) * swirl * 0.25,
      p.y + sin(phase + uTime * 1.1) * (0.008 + swirl * 0.16),
      p.x * sn + p.z * cs + sin(phase + uTime * 1.0) * swirl * 0.25
    );

    float wSwirl = sin(uWish * 3.1415926) * 0.72;
    p = mix(p, aWishPos, uWish);
    p.x += cos(phase + uTime * 1.5) * wSwirl * 0.24;
    p.y += sin(phase + uTime * 1.5) * wSwirl * 0.24;

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPos;

    // Fine spiky pine-needle fan sprigs on the tree -> ultra-crisp slender glowing star-dots for wish text
    float depthScale = clamp(9.8 / max(1.8, -mvPos.z), 0.48, 1.9);
    float isTextParticle = aIsText;
    // Surplus non-text particles smoothly dissolve to zero (NO glowing curtain behind the text!)
    float nonTextFade = smoothstep(0.50, 0.0, uWish);
    float wishAlphaMask = mix(nonTextFade, 1.0, isTextParticle);

    float wishSize = mix(1.2, 2.0 + aRandom.y * 0.9, isTextParticle);
    float ptScale = mix(uPointScale, 1.0 + (uPointScale - 1.0) * 0.55, uWish);
    float ptSize = mix(aSize, wishSize, uWish) * depthScale * uPixelRatio * ptScale;
    float maxSize = mix(15.5, 3.6, uWish) * uPixelRatio * ptScale;
    gl_PointSize = (isTextParticle < 0.5 && uWish > 0.52)
      ? 0.0
      : clamp(ptSize, mix(2.8, 1.5, uWish), maxSize);

    float twinkle = 0.86 + 0.14 * sin(uTime * (1.3 + aRandom.y * 1.6) + phase);

    // Gentle organic candlelight flicker (~1.27s primary cadence, 1-1.5s cycle) that dips softly without ever extinguishing
    float candlePhase = aWishPos.x * 0.10 + aRandom.x * 0.16;
    float candlePrimary = sin(uTime * 4.95 + candlePhase);             // ~1.27s cycle
    float candleDrift   = sin(uTime * 2.55 + 1.3 + candlePhase * 0.5); // ~2.46s organic depth variation
    float candleNuance  = sin(uTime * 7.20 + 2.7 + aRandom.x * 0.8);   // soft flame breath
    float candleWave = clamp(
      0.5 + 0.36 * candlePrimary + 0.10 * candleDrift + 0.04 * candleNuance,
      0.0,
      1.0
    );
    float candleSmooth = smoothstep(0.06, 0.94, candleWave);
    // Keeps current bright peak (~1.05x) and dips softly to ~0.42x (still warmly glowing, never dark)
    float candleBrightness = mix(0.42, 1.05, candleSmooth);

    vec3 mistCol = mix(vec3(0.42, 0.64, 0.92), vec3(0.92, 0.78, 0.46), aRandom.y);
    // Radiant incandescent ivory-gold & diamond-white HDR emission, warming subtly toward candle-amber on dips
    vec3 wishGold = mix(vec3(1.0, 0.97, 0.88), vec3(1.0, 0.90, 0.62), aRandom.y * 0.48);
    vec3 wishPeakCol = mix(wishGold, vec3(1.0, 1.0, 0.98), step(0.75, aRandom.y));
    vec3 wishWarmDip = vec3(1.0, 0.80, 0.48);
    vec3 wishCol = mix(wishWarmDip, wishPeakCol, 0.48 + 0.52 * candleSmooth);

    vec3 col = mix(aColor, mistCol, uScatter * 0.72);
    vColor = mix(col * 0.95, wishCol * (2.70 * candleBrightness), uWish);
    float candleAlpha = mix(0.68, 1.0, candleSmooth);
    // Keep the Christmas tree softly visible behind the frosted aurora card so the UI feels floating over the tree
    float auroraFade = 1.0 - 0.54 * uAurora * (1.0 - uWish);
    // In flying-wishes galaxy mode, dissolve pine foliage quietly into ultra-faint distant starlight
    float galaxyFade = mix(1.0, 0.09, uGalaxy);
    vAlpha = mix(0.96, 0.62, uScatter * (1.0 - uWish)) * mix(1.0, wishAlphaMask * candleAlpha, uWish) * auroraFade * galaxyFade;
    vGlyph = aRandom.z;
    vWish = uWish;
    vSparkle = twinkle;
    vAngle = phase;
  }
`;

const FOLIAGE_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uPineAtlas;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlyph;
  varying float vWish;
  varying float vSparkle;
  varying float vAngle;

  void main() {
    vec2 uv = gl_PointCoord;
    float idx = floor(vGlyph);
    float col = mod(idx, 4.0);
    float row = floor(idx / 4.0);

    // 1. Sample rotated feathery pine-needle fan sprig from uPineAtlas
    vec2 centered = uv - 0.5;
    float ca = cos(vAngle);
    float sa = sin(vAngle);
    vec2 rotUv = vec2(centered.x * ca - centered.y * sa, centered.x * sa + centered.y * ca) + 0.5;
    float inBox = step(0.0, rotUv.x) * step(rotUv.x, 1.0) * step(0.0, rotUv.y) * step(rotUv.y, 1.0);
    vec2 pineCellUv = (vec2(col, row) + clamp(rotUv, 0.01, 0.99)) / 4.0;
    vec4 pineSample = texture2D(uPineAtlas, pineCellUv);
    float needleAlpha = pineSample.a * inBox;
    // Preserve needle stem-to-tip shading baked inside the sprig texture!
    vec3 needleColor = vColor * (0.72 + 0.42 * pineSample.rgb) * (0.88 + 0.14 * vSparkle);

    // 2. Crisp radiant starlight pinpoint for slender Inter / TencentSans wish letterforms
    float dist2 = dot(centered, centered);
    float edgeMask = smoothstep(0.25, 0.12, dist2);
    float wishCore = exp(-dist2 * 26.0);
    float wishHalo = exp(-dist2 * 8.8) * 0.34;
    float wishAlpha = clamp(wishCore + wishHalo, 0.0, 1.0) * edgeMask;
    vec3 wishColor = vColor * (0.95 + 0.60 * wishCore);

    float alpha = mix(needleAlpha, wishAlpha, vWish) * vAlpha;
    if (alpha < 0.025) discard;

    vec3 finalCol = mix(needleColor, wishColor, vWish);
    gl_FragColor = vec4(finalCol, alpha);
  }
`;

/**
 * Velvety blurred Gaussian spiral mist band (ZERO hard edges, ZERO seam!).
 * Smoothly climbs upward along the outer spiral, creating a dreamy soft-focus light aura.
 */
const VELVET_MIST_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uPointScale;
  uniform float uTreeVis;

  attribute float aProgress;
  attribute float aSize;
  attribute float aPhase;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    pos.x += sin(uTime * 0.9 + aPhase) * 0.03;
    pos.y += cos(uTime * 0.8 + aPhase * 1.3) * 0.025;
    pos.z += cos(uTime * 0.9 + aPhase) * 0.03;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    // Seamless upward-climbing comet wave with silky rounded front fade (zero hard step!)
    float head1 = fract(uTime * 0.15);
    float tail1 = fract(head1 - aProgress);
    float leadSoft1 = smoothstep(0.0, 0.075, tail1);
    float wave1 = leadSoft1 * exp(-tail1 * 4.8);

    float head2 = fract(uTime * 0.15 + 0.5);
    float tail2 = fract(head2 - aProgress);
    float leadSoft2 = smoothstep(0.0, 0.075, tail2);
    float wave2 = leadSoft2 * exp(-tail2 * 5.8) * 0.55;

    float wave = clamp(wave1 + wave2, 0.0, 1.15);
    float endFade = smoothstep(0.0, 0.07, aProgress) * smoothstep(1.0, 0.93, aProgress);

    float depthScale = clamp(9.8 / max(2.0, -mvPos.z), 0.45, 1.9);
    gl_PointSize = clamp(aSize * (0.85 + 0.45 * wave) * depthScale * uPixelRatio * uPointScale, 6.0, 44.0 * uPixelRatio * uPointScale);

    // Subtle warm ivory-champagne tint for the velvety soft-focus spiral glow
    vec3 mistTint = mix(vec3(0.96, 0.93, 0.86), vec3(1.0, 0.90, 0.68), 0.44 + 0.40 * wave1);
    vColor = mistTint * (0.50 + wave * 1.12);
    vAlpha = (0.025 + wave * 0.086) * endFade * uTreeVis;
  }
`;

const VELVET_MIST_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    // Extra-soft Gaussian velvet falloff for seamless hazy glow
    float velvet = exp(-d * d * 3.6) * (1.0 - d * d);
    float alpha = velvet * vAlpha;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

/**
 * Ultra-fine diamond stardust particles swirling inside the velvety blurred spiral band.
 */
const TRAIL_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uPointScale;
  uniform float uTreeVis;

  attribute float aProgress;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  attribute float aCore;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    float drift = sin(uTime * 1.4 + aPhase) * (0.022 + (1.0 - aCore) * 0.04);
    pos.x += drift * cos(aPhase);
    pos.y += sin(uTime * 1.1 + aPhase * 1.6) * 0.028;
    pos.z += drift * sin(aPhase);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    // Synchronized seamless upward wave matching the velvet mist band
    float head1 = fract(uTime * 0.15);
    float tail1 = fract(head1 - aProgress);
    float wave1 = smoothstep(0.0, 0.06, tail1) * exp(-tail1 * 4.8);

    float head2 = fract(uTime * 0.15 + 0.5);
    float tail2 = fract(head2 - aProgress);
    float wave2 = smoothstep(0.0, 0.06, tail2) * exp(-tail2 * 5.8) * 0.55;

    float wave = clamp(wave1 + wave2, 0.0, 1.2);
    float endFade = smoothstep(0.0, 0.05, aProgress) * smoothstep(1.0, 0.94, aProgress);

    float twinkle = 0.42 + 0.58 * sin(uTime * 3.4 + aPhase);
    float depthScale = clamp(9.8 / max(1.8, -mvPos.z), 0.42, 1.9);
    float sizeBoost = 1.0 + wave * 0.55 * aCore;
    gl_PointSize = clamp(aSize * sizeBoost * depthScale * uPixelRatio * uPointScale, 1.1, 5.2 * uPixelRatio * uPointScale);

    // Delicate shimmering stardust hugging the soft velvet mist band
    vColor = aColor * (0.48 + wave * (0.85 + 0.52 * aCore));
    vAlpha = (0.14 + 0.22 * twinkle + wave * (0.34 + 0.30 * aCore)) * endFade * uTreeVis;
  }
`;

const TRAIL_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float soft = exp(-d * d * 15.0);
    float alpha = soft * vAlpha;
    if (alpha < 0.015) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

/**
 * Cozy, delicate warm glowing fairy-light pinpoints nestled inside the pine boughs
 * so the tree itself glows softly from within without overpowering the outer velvet spiral.
 */
const FAIRY_LIGHT_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uPointScale;
  uniform float uTreeVis;

  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float pulse = 0.38 + 0.62 * pow(0.5 + 0.5 * sin(uTime * 2.1 + aPhase), 2.0);
    float depthScale = clamp(9.8 / max(2.0, -mvPos.z), 0.42, 1.85);
    gl_PointSize = clamp(aSize * (0.8 + 0.42 * pulse) * depthScale * uPixelRatio * uPointScale, 2.0, 7.2 * uPixelRatio * uPointScale);

    // Peak twinkle delicately kisses Bloom threshold (~1.05) for warm cozy tree-interior glow
    vColor = aColor * (0.68 + pulse * 0.52);
    vAlpha = (0.46 + 0.5 * pulse) * uTreeVis;
  }
`;

const FAIRY_LIGHT_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float core = exp(-d * d * 24.0);
    float softHalo = exp(-d * d * 7.5) * 0.35;
    float alpha = (core + softHalo) * vAlpha;
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

const GROUND_SPARKLE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uPointScale;
  uniform float uWish;
  attribute float aSize;
  attribute float aPhase;
  varying float vAlpha;

  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float r = length(position.xz);
    float pool = smoothstep(14.5, 0.8, r);
    float twinkle = 0.48 + 0.52 * sin(uTime * 1.8 + aPhase);
    float depthScale = clamp(9.8 / max(2.0, -mvPos.z), 0.38, 1.8);
    gl_PointSize = clamp(aSize * depthScale * uPixelRatio * uPointScale, 1.1, 3.8 * uPixelRatio * uPointScale);
    vAlpha = (0.18 + 0.58 * pool) * (0.55 + 0.45 * twinkle) * mix(1.0, 0.24, uWish);
  }
`;

const GROUND_SPARKLE_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float s = smoothstep(0.5, 0.08, d);
    gl_FragColor = vec4(vec3(0.68, 0.78, 0.95), s * vAlpha);
  }
`;

const SNOW_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uPointScale;
  uniform float uWish;
  attribute float aScale;
  attribute float aPhase;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    pos.y = mod(pos.y - uTime * (0.46 + aScale * 0.52) + 3.5, 14.0) - 3.5;
    pos.x += sin(uTime * 0.52 + aPhase) * 0.42;
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp((4.2 + aScale * 6.8) * uPixelRatio * uPointScale / max(2.6, -mvPos.z), 1.4, 5.8 * uPixelRatio * uPointScale);
    vAlpha = (0.30 + 0.58 * aScale) * smoothstep(-22.0, -2.0, mvPos.z) * mix(1.0, 0.32, uWish);
  }
`;

const SNOW_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float s = smoothstep(0.5, 0.08, d);
    gl_FragColor = vec4(vec3(0.84, 0.91, 1.0), s * vAlpha);
  }
`;

const STAR_HALO_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    // Billboard plane always faces the camera cleanly around the star center
    vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec2 scale = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
    mvCenter.xy += position.xy * scale;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const STAR_HALO_FRAGMENT_SHADER = /* glsl */ `
  uniform float uIntensity;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv - 0.5;
    float r = length(p) * 2.0;
    if (r >= 1.0) discard;
    // Ultra-smooth Gaussian falloff that reaches exact zero well before r=1 (zero circular edge!)
    float edgeFade = pow(1.0 - r, 2.6);
    float core = exp(-r * r * 14.0);
    float aura = exp(-r * r * 5.2) * 0.48;
    float crossRay = (exp(-abs(p.x) * 30.0) * exp(-abs(p.y) * 6.5)
                    + exp(-abs(p.y) * 30.0) * exp(-abs(p.x) * 6.5)) * 0.24;
    float glow = (core * 0.85 + aura + crossRay) * edgeFade;
    vec3 col = mix(vec3(1.0, 0.78, 0.36), vec3(1.0, 0.97, 0.86), clamp(core * 1.4, 0.0, 1.0));
    float alpha = clamp(glow * uIntensity, 0.0, 1.0);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col * (1.15 + uIntensity * 0.5), alpha);
  }
`;

function ChristmasSceneContent({
  tier,
  wishText,
  wishRevealed,
  auroraOpen = false,
  galaxyOpen = false,
  indexSwipeImpulseRef,
  keyboardYawVelRef,
  resetSignal,
  starKindleSignal = 0,
  onStarClick,
  onFpsSample,
}: ChristmasTreeCanvasProps) {
  const { gl, camera, size } = useThree();
  const framing = useMemo(
    () => computeResponsiveFraming(size.width, size.height),
    [size.width, size.height],
  );
  const framingRef = useRef(framing);
  const lastFramingKeyRef = useRef("");
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const treeGroupRef = useRef<THREE.Group | null>(null);
  const trunkRef = useRef<THREE.Mesh | null>(null);
  const starRef = useRef<THREE.Mesh | null>(null);
  const starMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const starHaloRef = useRef<THREE.Mesh | null>(null);
  const starHitRef = useRef<THREE.Mesh | null>(null);
  const starLightRef = useRef<THREE.PointLight | null>(null);
  const starHoveredRef = useRef(false);
  const starKindleClockRef = useRef(0);
  const starExhaleClockRef = useRef(99);
  const auroraProgressRef = useRef(0);
  const galaxyProgressRef = useRef(0);
  const swipeYawVelRef = useRef(0);
  const prevAuroraCamOffsetRef = useRef(0);
  const ornamentsRef = useRef<THREE.InstancedMesh | null>(null);
  const ornamentCapsRef = useRef<THREE.InstancedMesh | null>(null);
  const ornamentStringsRef = useRef<THREE.InstancedMesh | null>(null);
  const foliageGeoRef = useRef<THREE.BufferGeometry | null>(null);

  const morphProgressRef = useRef(0);
  const clockRef = useRef(0);
  const fpsStartRef = useRef(0);
  const fpsFramesRef = useRef(0);

  const sprays = useMemo(() => buildPineSprays(260), []);
  const foliage = useMemo(
    () => buildFoliageData(sprays, tier, wishText),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sprays, tier],
  );
  const velvetMist = useMemo(() => buildSpiralVelvetMist(tier), [tier]);
  const trail = useMemo(() => buildWindingTrailData(tier), [tier]);
  const fairyLights = useMemo(() => buildFairyLightsData(sprays, tier), [sprays, tier]);
  const ornaments = useMemo(() => buildOrnamentSpecs(sprays), [sprays]);
  const groundSparkles = useMemo(() => buildGroundSparkles(tier), [tier]);
  const fallingSnow = useMemo(() => buildFallingSnow(tier), [tier]);
  const starGeo = useMemo(() => createFivePointStarGeometry(), []);
  const pineAtlas = useMemo(() => createPineNeedleAtlas(), []);
  const [fontVersion, setFontVersion] = useState(0);

  useEffect(() => {
    return () => {
      starGeo.dispose();
      pineAtlas.dispose();
    };
  }, [starGeo, pineAtlas]);

  // Re-sample wish text once Nunito & Resource Han Rounded SC (Regular) unicode-range chunks for this wish finish loading
  useEffect(() => {
    if (typeof document === "undefined" || !("fonts" in document)) return;
    let active = true;
    const sampleChars = wishText || "Make a Wish";
    const loadFonts = async () => {
      try {
        await Promise.allSettled([
          document.fonts.load('400 90px "Nunito"', sampleChars),
          document.fonts.load('400 90px "Resource Han Rounded SC"', sampleChars),
          document.fonts.ready,
        ]);
      } finally {
        if (active) setFontVersion((v) => v + 1);
      }
    };
    void loadFonts();
    return () => {
      active = false;
    };
  }, [wishText]);

  // Eagerly update precomputed wish coordinates & active text mask whenever wish text, orientation, or loaded fonts change
  useEffect(() => {
    const geo = foliageGeoRef.current;
    if (!geo) return;
    const { positions: nextPositions, textMask: nextMask } = sampleWishTextLayout(
      wishText,
      foliage.count,
      { portrait: framing.isPortrait },
    );
    const posAttr = geo.getAttribute("aWishPos") as THREE.BufferAttribute | undefined;
    if (posAttr && posAttr.array.length === nextPositions.length) {
      (posAttr.array as Float32Array).set(nextPositions);
      posAttr.needsUpdate = true;
    } else {
      geo.setAttribute("aWishPos", new THREE.BufferAttribute(nextPositions, 3));
    }

    const maskAttr = geo.getAttribute("aIsText") as THREE.BufferAttribute | undefined;
    if (maskAttr && maskAttr.array.length === nextMask.length) {
      (maskAttr.array as Float32Array).set(nextMask);
      maskAttr.needsUpdate = true;
    } else {
      geo.setAttribute("aIsText", new THREE.BufferAttribute(nextMask, 1));
    }
  }, [wishText, foliage.count, fontVersion, framing.isPortrait]);

  useEffect(() => {
    if (auroraOpen) {
      starExhaleClockRef.current = 0;
    }
  }, [auroraOpen]);

  useEffect(() => {
    starKindleClockRef.current = 0;
  }, [starKindleSignal]);

  useEffect(() => {
    if (wishRevealed) {
      starHoveredRef.current = false;
      document.body.style.cursor = "";
    }
    return () => {
      document.body.style.cursor = "";
    };
  }, [wishRevealed]);

  // Sync camera framing on initial mount and orientation/aspect changes so portrait phones frame the whole tree cleanly
  useEffect(() => {
    framingRef.current = framing;
    const key = `${framing.isPortrait ? "P" : "L"}-${Math.round(framing.distance * 10)}`;
    if (lastFramingKeyRef.current === key) return;
    lastFramingKeyRef.current = key;
    prevAuroraCamOffsetRef.current = 0;
    camera.position.set(0, framing.cameraY, framing.distance);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, framing.targetY, 0);
      controlsRef.current.update();
    }
  }, [framing, camera]);

  useEffect(() => {
    if (resetSignal === 0) return;
    prevAuroraCamOffsetRef.current = 0;
    const cur = framingRef.current;
    camera.position.set(0, cur.cameraY, cur.distance);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, cur.targetY, 0);
      controlsRef.current.update();
    }
  }, [resetSignal, camera]);

  const skyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uWish: { value: 0 }, uAurora: { value: 0 } },
        vertexShader: SKY_VERTEX_SHADER,
        fragmentShader: SKY_FRAGMENT_SHADER,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    [],
  );

  const groundMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTreeVis: { value: 1 }, uWish: { value: 0 } },
        vertexShader: GROUND_VERTEX_SHADER,
        fragmentShader: GROUND_FRAGMENT_SHADER,
      }),
    [],
  );

  const foliageMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uScatter: { value: 0 },
          uWish: { value: 0 },
          uAurora: { value: 0 },
          uGalaxy: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
          uPointScale: { value: 1.0 },
          uPineAtlas: { value: pineAtlas },
        },
        vertexShader: FOLIAGE_VERTEX_SHADER,
        fragmentShader: FOLIAGE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
      }),
    [pineAtlas],
  );

  const velvetMistMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
          uPointScale: { value: 1.0 },
          uTreeVis: { value: 1 },
        },
        vertexShader: VELVET_MIST_VERTEX_SHADER,
        fragmentShader: VELVET_MIST_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  const trailMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
          uPointScale: { value: 1.0 },
          uTreeVis: { value: 1 },
        },
        vertexShader: TRAIL_VERTEX_SHADER,
        fragmentShader: TRAIL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  const fairyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
          uPointScale: { value: 1.0 },
          uTreeVis: { value: 1 },
        },
        vertexShader: FAIRY_LIGHT_VERTEX_SHADER,
        fragmentShader: FAIRY_LIGHT_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  const groundSparkleMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
          uPointScale: { value: 1.0 },
          uWish: { value: 0 },
        },
        vertexShader: GROUND_SPARKLE_VERTEX_SHADER,
        fragmentShader: GROUND_SPARKLE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const snowMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
          uPointScale: { value: 1.0 },
          uWish: { value: 0 },
        },
        vertexShader: SNOW_VERTEX_SHADER,
        fragmentShader: SNOW_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const starHaloMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uIntensity: { value: 0.05 },
        },
        vertexShader: STAR_HALO_VERTEX_SHADER,
        fragmentShader: STAR_HALO_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      skyMaterial.dispose();
      groundMaterial.dispose();
      foliageMaterial.dispose();
      velvetMistMaterial.dispose();
      trailMaterial.dispose();
      fairyMaterial.dispose();
      groundSparkleMaterial.dispose();
      snowMaterial.dispose();
      starHaloMaterial.dispose();
    };
  }, [
    skyMaterial,
    groundMaterial,
    foliageMaterial,
    velvetMistMaterial,
    trailMaterial,
    fairyMaterial,
    groundSparkleMaterial,
    snowMaterial,
    starHaloMaterial,
  ]);

  // Set static per-instance bauble colors once
  useEffect(() => {
    const mesh = ornamentsRef.current;
    if (!mesh) return;
    const colorScratch = new THREE.Color();
    for (let i = 0; i < ornaments.length; i++) {
      colorScratch.set(ornaments[i].color);
      mesh.setColorAt(i, colorScratch);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [ornaments]);

  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta);
    clockRef.current += dt;
    const t = clockRef.current;
    const pr = gl.getPixelRatio();

    const targetMorph = wishRevealed ? 1 : 0;
    const morphSpeed = wishRevealed ? 0.34 : 0.44;
    const diff = targetMorph - morphProgressRef.current;
    if (Math.abs(diff) <= morphSpeed * dt) {
      morphProgressRef.current = targetMorph;
    } else {
      morphProgressRef.current += Math.sign(diff) * morphSpeed * dt;
    }

    // Silky exponential ease (~0.95s deceleration) so the tree retreats gracefully into atmospheric depth
    const targetAurora = auroraOpen && !wishRevealed && !galaxyOpen ? 1 : 0;
    const auroraRate = targetAurora > auroraProgressRef.current ? 2.6 : 3.2;
    auroraProgressRef.current +=
      (targetAurora - auroraProgressRef.current) * (1 - Math.exp(-dt * auroraRate));
    if (Math.abs(targetAurora - auroraProgressRef.current) < 0.001) {
      auroraProgressRef.current = targetAurora;
    }
    const a = auroraProgressRef.current;
    const auroraSmooth = a * a * (3 - 2 * a);

    const targetGalaxy = galaxyOpen ? 1 : 0;
    galaxyProgressRef.current +=
      (targetGalaxy - galaxyProgressRef.current) * (1 - Math.exp(-dt * 2.8));
    if (Math.abs(targetGalaxy - galaxyProgressRef.current) < 0.001) {
      galaxyProgressRef.current = targetGalaxy;
    }
    const g = galaxyProgressRef.current;
    const galaxySmooth = g * g * (3 - 2 * g);

    // Subtle 3D camera depth breath (+0.75 units pullback when aurora opens, gliding back on return)
    const desiredCamOffset = auroraSmooth * 0.75;
    const deltaCamOffset = desiredCamOffset - prevAuroraCamOffsetRef.current;
    if (Math.abs(deltaCamOffset) > 0.0001) {
      const target = controlsRef.current?.target;
      if (target) {
        CAM_DIR_SCRATCH.subVectors(camera.position, target);
      } else {
        CAM_DIR_SCRATCH.copy(camera.position);
      }
      if (CAM_DIR_SCRATCH.lengthSq() > 0.001) {
        CAM_DIR_SCRATCH.normalize();
        camera.position.addScaledVector(CAM_DIR_SCRATCH, deltaCamOffset);
      }
      prevAuroraCamOffsetRef.current = desiredCamOffset;
    }

    const m = morphProgressRef.current;
    const scatter = Math.min(1, m / 0.42);
    const scatterSmooth = Math.max(scatter * scatter * (3 - 2 * scatter), galaxySmooth);
    const wishRaw = Math.max(0, (m - 0.42) / 0.58);
    const wishSmooth = wishRaw * wishRaw * (3 - 2 * wishRaw) * (1 - galaxySmooth);
    // Keep tree softly present (~0.48) behind the floating frosted input screen; hide cleanly in wish/galaxy modes
    const treeVis =
      Math.max(0, 1 - scatterSmooth * 1.25) * (1 - 0.52 * auroraSmooth) * (1 - galaxySmooth);

    const ps = framingRef.current.pointScale;

    foliageMaterial.uniforms.uTime.value = t;
    foliageMaterial.uniforms.uScatter.value = scatterSmooth;
    foliageMaterial.uniforms.uWish.value = wishSmooth;
    foliageMaterial.uniforms.uAurora.value = auroraSmooth;
    foliageMaterial.uniforms.uGalaxy.value = galaxySmooth;
    foliageMaterial.uniforms.uPixelRatio.value = pr;
    foliageMaterial.uniforms.uPointScale.value = ps;

    velvetMistMaterial.uniforms.uTime.value = t;
    velvetMistMaterial.uniforms.uTreeVis.value = treeVis;
    velvetMistMaterial.uniforms.uPixelRatio.value = pr;
    velvetMistMaterial.uniforms.uPointScale.value = ps;

    trailMaterial.uniforms.uTime.value = t;
    trailMaterial.uniforms.uTreeVis.value = treeVis;
    trailMaterial.uniforms.uPixelRatio.value = pr;
    trailMaterial.uniforms.uPointScale.value = ps;

    fairyMaterial.uniforms.uTime.value = t;
    fairyMaterial.uniforms.uTreeVis.value = treeVis;
    fairyMaterial.uniforms.uPixelRatio.value = pr;
    fairyMaterial.uniforms.uPointScale.value = ps;

    const backdropDarken = Math.max(wishSmooth, galaxySmooth * 0.78);
    skyMaterial.uniforms.uWish.value = backdropDarken;
    skyMaterial.uniforms.uAurora.value = auroraSmooth;
    groundMaterial.uniforms.uTreeVis.value = treeVis;
    groundMaterial.uniforms.uWish.value = backdropDarken;
    groundSparkleMaterial.uniforms.uTime.value = t;
    groundSparkleMaterial.uniforms.uPixelRatio.value = pr;
    groundSparkleMaterial.uniforms.uPointScale.value = ps;
    groundSparkleMaterial.uniforms.uWish.value = backdropDarken;

    snowMaterial.uniforms.uTime.value = t;
    snowMaterial.uniforms.uPixelRatio.value = pr;
    snowMaterial.uniforms.uPointScale.value = ps;
    snowMaterial.uniforms.uWish.value = backdropDarken * 0.7;

    // Consume index-finger horizontal swipe impulse into buttery rotational inertia
    const pendingImpulse = indexSwipeImpulseRef.current;
    if (pendingImpulse !== 0) {
      indexSwipeImpulseRef.current = 0;
      swipeYawVelRef.current = Math.max(
        -5.5,
        Math.min(5.5, swipeYawVelRef.current + pendingImpulse * 18.0),
      );
    }
    swipeYawVelRef.current *= Math.exp(-dt * 3.4);
    if (Math.abs(swipeYawVelRef.current) < 0.002) {
      swipeYawVelRef.current = 0;
    }

    const group = treeGroupRef.current;
    if (group) {
      if (wishSmooth > 0.35) {
        group.rotation.y *= Math.exp(-dt * 4.5);
      } else {
        group.rotation.y +=
          (0.14 + keyboardYawVelRef.current + swipeYawVelRef.current) * dt;
      }
    }

    // Star topper: kindles smoothly from dim to radiant, breathes with slow candlelight, and gives a gentle restrained exhale when tapped
    starKindleClockRef.current += dt;
    starExhaleClockRef.current += dt;
    const kt = Math.max(0, Math.min(1, starKindleClockRef.current / 2.35));
    const kindle = kt * kt * (3 - 2 * kt);
    const exhaleT = Math.max(0, Math.min(1, starExhaleClockRef.current / 0.75));
    const starExhale = exhaleT < 1 ? Math.sin(exhaleT * Math.PI) * 0.55 : 0;
    const c1 = Math.sin(t * 4.2);
    const c2 = Math.sin(t * 2.15 + 1.1);
    const c3 = Math.sin(t * 6.3 + 2.4);
    const candleRaw = Math.max(0, Math.min(1, 0.5 + 0.35 * c1 + 0.11 * c2 + 0.04 * c3));
    const candle = candleRaw * candleRaw * (3 - 2 * candleRaw);
    const hoverBoost = starHoveredRef.current ? 1.22 : 1.0;

    if (trunkRef.current) {
      trunkRef.current.visible = treeVis > 0.04;
    }

    if (starRef.current) {
      starRef.current.visible = treeVis > 0.02;
      starRef.current.rotation.y = Math.sin(t * 0.68) * 0.24;
      const starScale =
        (0.88 + kindle * (0.10 + 0.075 * candle) + starExhale * 0.12) *
        (starHoveredRef.current ? 1.14 : 1.0);
      starRef.current.scale.setScalar(treeVis * starScale);
    }

    if (starMatRef.current) {
      // Dim warm antique gold at start -> crisp, unmistakable 5-pointed candlelight star flickering warmly
      starMatRef.current.emissiveIntensity =
        (0.12 + kindle * (0.82 + 1.55 * candle) + starExhale * 1.1) * hoverBoost;
    }

    if (starHaloRef.current) {
      starHaloRef.current.visible = treeVis > 0.04;
      const haloSize =
        (0.72 + kindle * (0.55 + 0.35 * candle) + starExhale * 0.45) *
        (starHoveredRef.current ? 1.18 : 1.0);
      starHaloRef.current.scale.setScalar(treeVis * haloSize);
      starHaloMaterial.uniforms.uIntensity.value =
        (0.02 + kindle * (0.15 + 0.28 * candle) + starExhale * 0.14) * hoverBoost * treeVis;
    }

    if (starHitRef.current) {
      starHitRef.current.visible = treeVis > 0.4;
    }

    if (starLightRef.current) {
      starLightRef.current.intensity = (0.2 + kindle * (1.0 + 1.9 * candle)) * treeVis;
    }

    // Update gently swaying hanging ornaments (thread + gold cap + satin glass bauble) with zero allocations
    const showOrnaments = treeVis > 0.04;
    const balls = ornamentsRef.current;
    const caps = ornamentCapsRef.current;
    const strings = ornamentStringsRef.current;
    if (balls && caps && strings) {
      balls.visible = showOrnaments;
      caps.visible = showOrnaments;
      strings.visible = showOrnaments;
      if (showOrnaments) {
        for (let i = 0; i < ornaments.length; i++) {
          const o = ornaments[i];
          const [ax, ay, az] = o.anchor;
          const swayZ = Math.sin(t * o.swaySpeed + o.swayPhase) * 0.065;
          const swayX = Math.cos(t * o.swaySpeed * 0.78 + o.swayPhase * 1.3) * 0.045;

          // Unit pendulum direction pointing downward from the pine twig anchor
          const dx = Math.sin(swayZ);
          const dz = -Math.sin(swayX);
          const dy = -Math.cos(swayZ) * Math.cos(swayX);
          const len = o.stringLen * treeVis;
          const rad = o.radius * treeVis;

          // 1. Delicate golden hanging thread connecting twig to ornament cap
          DUMMY_OBJ.position.set(
            ax + dx * (len * 0.5),
            ay + dy * (len * 0.5),
            az + dz * (len * 0.5),
          );
          DUMMY_OBJ.rotation.set(swayX, 0, swayZ);
          DUMMY_OBJ.scale.set(1, Math.max(0.001, len), 1);
          DUMMY_OBJ.updateMatrix();
          strings.setMatrixAt(i, DUMMY_OBJ.matrix);

          // 2. Sculpted antique-gold crown cap atop the bauble
          const capDist = len + rad * 0.1;
          DUMMY_OBJ.position.set(
            ax + dx * capDist,
            ay + dy * capDist,
            az + dz * capDist,
          );
          DUMMY_OBJ.rotation.set(swayX, 0, swayZ);
          DUMMY_OBJ.scale.set(rad * 0.34, rad * 0.32, rad * 0.34);
          DUMMY_OBJ.updateMatrix();
          caps.setMatrixAt(i, DUMMY_OBJ.matrix);

          // 3. Satin-glass bauble hanging right beneath the cap
          const ballDist = len + rad * 0.98;
          DUMMY_OBJ.position.set(
            ax + dx * ballDist,
            ay + dy * ballDist,
            az + dz * ballDist,
          );
          DUMMY_OBJ.rotation.set(swayX, 0, swayZ);
          DUMMY_OBJ.scale.setScalar(Math.max(0.001, rad));
          DUMMY_OBJ.updateMatrix();
          balls.setMatrixAt(i, DUMMY_OBJ.matrix);
        }
        strings.instanceMatrix.needsUpdate = true;
        caps.instanceMatrix.needsUpdate = true;
        balls.instanceMatrix.needsUpdate = true;
      }
    }

    const now = state.clock.elapsedTime;
    if (!fpsStartRef.current) fpsStartRef.current = now;
    fpsFramesRef.current += 1;
    if (now - fpsStartRef.current >= 1.0) {
      const fps = Math.round(fpsFramesRef.current / (now - fpsStartRef.current));
      fpsFramesRef.current = 0;
      fpsStartRef.current = now;
      onFpsSample(fps);
    }
  });

  return (
    <>
      <ambientLight intensity={0.44} color="#9bb8e8" />
      <directionalLight position={[-3, 6, 5]} intensity={1.1} color="#fff3d6" />
      <pointLight
        ref={starLightRef}
        position={[0, TREE_TOP_Y + 0.3, 0.4]}
        intensity={0.3}
        distance={6.8}
        color="#ffe394"
      />

      {/* Deep Midnight Indigo Sky Dome */}
      <mesh material={skyMaterial}>
        <sphereGeometry args={[42, 32, 24]} />
      </mesh>

      {/* Moonlit Snowfield Ground Plane */}
      <mesh
        position={[0, TREE_GROUND_Y, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={groundMaterial}
      >
        <planeGeometry args={[52, 52]} />
      </mesh>

      {/* Fine Sparkling Snow Flecks on Ground */}
      <points material={groundSparkleMaterial}>
        <bufferGeometry key={`ground-${tier}`}>
          <bufferAttribute
            attach="attributes-position"
            args={[groundSparkles.positions, 3]}
          />
          <bufferAttribute
            attach="attributes-aSize"
            args={[groundSparkles.sizes, 1]}
          />
          <bufferAttribute
            attach="attributes-aPhase"
            args={[groundSparkles.phases, 1]}
          />
        </bufferGeometry>
      </points>

      {/* Fine Ambient Falling Snow */}
      <points material={snowMaterial}>
        <bufferGeometry key={`snow-${tier}`}>
          <bufferAttribute
            attach="attributes-position"
            args={[fallingSnow.positions, 3]}
          />
          <bufferAttribute
            attach="attributes-aScale"
            args={[fallingSnow.scales, 1]}
          />
          <bufferAttribute
            attach="attributes-aPhase"
            args={[fallingSnow.phases, 1]}
          />
        </bufferGeometry>
      </points>

      {/* Rotating Christmas Tree Assembly */}
      <group ref={treeGroupRef}>
        {/* Grounded Cedar Wooden Trunk (short & cozy beneath lush lowest green skirt) */}
        <mesh ref={trunkRef} position={[0, TREE_GROUND_Y + 0.32, 0]}>
          <cylinderGeometry args={[0.105, 0.165, 0.72, 16]} />
          <meshStandardMaterial color="#3c2112" roughness={0.9} metalness={0.04} />
        </mesh>

        {/* Dense Micro-Needle Botanical Evergreen Foliage + Wish Morph Field */}
        <points material={foliageMaterial} frustumCulled={false}>
          <bufferGeometry key={`foliage-${tier}`} ref={foliageGeoRef}>
            <bufferAttribute
              attach="attributes-position"
              args={[foliage.positions, 3]}
            />
            <bufferAttribute
              attach="attributes-aScatterPos"
              args={[foliage.scatterPositions, 3]}
            />
            <bufferAttribute
              attach="attributes-aWishPos"
              args={[foliage.wishPositions, 3]}
            />
            <bufferAttribute
              attach="attributes-aIsText"
              args={[foliage.wishTextMask, 1]}
            />
            <bufferAttribute
              attach="attributes-aColor"
              args={[foliage.colors, 3]}
            />
            <bufferAttribute
              attach="attributes-aSize"
              args={[foliage.sizes, 1]}
            />
            <bufferAttribute
              attach="attributes-aRandom"
              args={[foliage.randoms, 4]}
            />
          </bufferGeometry>
        </points>

        {/* Cozy Subtle Warm Glowing Fairy Lights Inside the Pine Boughs */}
        <points material={fairyMaterial} frustumCulled={false}>
          <bufferGeometry key={`fairy-${tier}`}>
            <bufferAttribute
              attach="attributes-position"
              args={[fairyLights.positions, 3]}
            />
            <bufferAttribute
              attach="attributes-aColor"
              args={[fairyLights.colors, 3]}
            />
            <bufferAttribute
              attach="attributes-aSize"
              args={[fairyLights.sizes, 1]}
            />
            <bufferAttribute
              attach="attributes-aPhase"
              args={[fairyLights.phases, 1]}
            />
          </bufferGeometry>
        </points>

        {/* HERO Layer 1: Velvety Blurred Gaussian Mist Band Spiraling Upward (ZERO hard edges!) */}
        <points material={velvetMistMaterial} frustumCulled={false}>
          <bufferGeometry key={`velvet-${tier}`}>
            <bufferAttribute
              attach="attributes-position"
              args={[velvetMist.positions, 3]}
            />
            <bufferAttribute
              attach="attributes-aProgress"
              args={[velvetMist.progress, 1]}
            />
            <bufferAttribute
              attach="attributes-aSize"
              args={[velvetMist.sizes, 1]}
            />
            <bufferAttribute
              attach="attributes-aPhase"
              args={[velvetMist.phases, 1]}
            />
          </bufferGeometry>
        </points>

        {/* HERO Layer 2: Ultra-Fine Diamond Stardust Dancing Inside the Velvet Spiral */}
        <points material={trailMaterial} frustumCulled={false}>
          <bufferGeometry key={`trail-${tier}`}>
            <bufferAttribute
              attach="attributes-position"
              args={[trail.positions, 3]}
            />
            <bufferAttribute
              attach="attributes-aProgress"
              args={[trail.progress, 1]}
            />
            <bufferAttribute
              attach="attributes-aColor"
              args={[trail.colors, 3]}
            />
            <bufferAttribute
              attach="attributes-aSize"
              args={[trail.sizes, 1]}
            />
            <bufferAttribute
              attach="attributes-aPhase"
              args={[trail.phases, 1]}
            />
            <bufferAttribute
              attach="attributes-aCore"
              args={[trail.coreMask, 1]}
            />
          </bufferGeometry>
        </points>

        {/* Hanging Ornaments: delicate threads + antique-gold caps + satin-glass baubles (3 InstancedMeshes) */}
        <instancedMesh
          ref={ornamentStringsRef}
          args={[undefined, undefined, ornaments.length]}
          frustumCulled={false}
        >
          <cylinderGeometry args={[0.0024, 0.0024, 1, 5]} />
          <meshStandardMaterial
            color="#cbb37a"
            roughness={0.45}
            metalness={0.65}
            transparent
            opacity={0.78}
          />
        </instancedMesh>

        <instancedMesh
          ref={ornamentCapsRef}
          args={[undefined, undefined, ornaments.length]}
          frustumCulled={false}
        >
          <cylinderGeometry args={[0.72, 1.0, 1.0, 10]} />
          <meshStandardMaterial
            color="#d8b56a"
            roughness={0.3}
            metalness={0.82}
          />
        </instancedMesh>

        <instancedMesh
          ref={ornamentsRef}
          args={[undefined, undefined, ornaments.length]}
          frustumCulled={false}
        >
          <sphereGeometry args={[1, 16, 16]} />
          <meshStandardMaterial
            roughness={0.34}
            metalness={0.5}
            emissive="#120906"
            emissiveIntensity={0.45}
            toneMapped
          />
        </instancedMesh>

        {/* Radiant 5-Pointed Golden Star Topper (kindles dim->bright + slow candlelight flicker + clickable beacon) */}
        <mesh
          ref={starRef}
          geometry={starGeo}
          position={[0, TREE_TOP_Y + 0.14, 0]}
        >
          <meshStandardMaterial
            ref={starMatRef}
            color="#fff7d4"
            emissive="#ffdc7a"
            emissiveIntensity={0.14}
            roughness={0.22}
            metalness={0.12}
            toneMapped={false}
          />
        </mesh>

        {/* Warm Candlelight Star Corona Billboard */}
        <mesh
          ref={starHaloRef}
          position={[0, TREE_TOP_Y + 0.14, 0]}
          material={starHaloMaterial}
          renderOrder={5}
        >
          <planeGeometry args={[1.6, 1.6]} />
        </mesh>

        {/* Forgiving Invisible Hit Sphere Around the Star Topper for Effortless Click/Tap */}
        <mesh
          ref={starHitRef}
          position={[0, TREE_TOP_Y + 0.14, 0]}
          onPointerOver={(e) => {
            if (wishRevealed) return;
            e.stopPropagation();
            starHoveredRef.current = true;
            document.body.style.cursor = "pointer";
          }}
          onPointerOut={() => {
            starHoveredRef.current = false;
            document.body.style.cursor = "";
          }}
          onClick={(e) => {
            if (wishRevealed) return;
            e.stopPropagation();
            onStarClick?.();
          }}
        >
          <sphereGeometry args={[0.56, 16, 16]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </group>

      {/* Mouse & Touch Orbit Controls */}
      <OrbitControls
        ref={controlsRef}
        target={[0, framing.targetY, 0]}
        enablePan={false}
        enableDamping
        dampingFactor={0.06}
        minDistance={framing.isPortrait ? 6.2 : 4.8}
        maxDistance={Math.max(12.5, framing.distance + 4.5)}
        minPolarAngle={Math.PI * 0.22}
        maxPolarAngle={Math.PI * 0.525}
      />

      {/* Tuned Bloom: Keep soft velvety aura active across desktop and mobile */}
      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={0.84}
          luminanceSmoothing={0.30}
          intensity={tier === "lite" ? 0.58 : 0.68}
        />
      </EffectComposer>
    </>
  );
}

export function ChristmasTreeCanvas(props: ChristmasTreeCanvasProps) {
  return (
    <Canvas
      dpr={props.recordingMode ? [1.5, 3] : props.tier === "lite" ? [1, 1.5] : [1, 2]}
      camera={{ position: [0, 0.35, 9.5], fov: 42, near: 0.1, far: 100 }}
      gl={{
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.05,
      }}
      onCreated={({ gl }) => {
        props.onCanvasReady?.(gl.domElement);
      }}
      style={{ width: "100%", height: "100%", display: "block" }}
    >
      <ChristmasSceneContent {...props} />
    </Canvas>
  );
}
