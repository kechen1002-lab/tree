import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import {
  CURATED_BLESSING_CARDS,
  buildUserWishCard,
  type BlessingCardData,
} from "./blessing-cards";
import { DEFAULT_WISH_TEXT, normalizeWish, wrapWishLines } from "./wish-rules";
import type { PerformanceTier } from "./ascii-scene";

export type VisualTheme = "ice" | "gold";
export type SceneStage = "tree" | "nebula" | "wishText";

export interface ThreeChristmasCallbacks {
  onCardSelect: (card: BlessingCardData) => void;
  onFpsUpdate?: (fps: number, tier: PerformanceTier) => void;
}

const ASCII_LETTERS = "MERRYCHRISTMAS*+";

function createSeededRandom(initial = 20261225) {
  let s = initial >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Crisp 4x4 English ASCII glyph atlas for the wish-text sculpting mode.
 */
function createAsciiGlyphAtlas(): THREE.CanvasTexture {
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
    const glyph = ASCII_LETTERS[i % ASCII_LETTERS.length];

    ctx.save();
    ctx.font = "800 84px Menlo, Monaco, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(255,255,255,0.6)";
    ctx.shadowBlur = 8;
    ctx.fillText(glyph, cx, cy + 4);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

/**
 * Generates a high-DPI frosted glass blessing/wish card texture for floating 3D planes.
 */
function createFloatingCardTexture(
  card: BlessingCardData,
  theme: VisualTheme,
): THREE.CanvasTexture {
  const width = 512;
  const height = 660;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;

  const isGold = theme === "gold";
  const isHero = Boolean(card.isUserWish);

  const bg = ctx.createLinearGradient(0, 0, width, height);
  if (isHero) {
    bg.addColorStop(
      0,
      isGold ? "rgba(38, 26, 11, 0.92)" : "rgba(12, 24, 48, 0.92)",
    );
    bg.addColorStop(
      1,
      isGold ? "rgba(15, 11, 6, 0.96)" : "rgba(6, 11, 24, 0.96)",
    );
  } else {
    bg.addColorStop(
      0,
      isGold ? "rgba(22, 16, 10, 0.84)" : "rgba(10, 18, 36, 0.84)",
    );
    bg.addColorStop(
      1,
      isGold ? "rgba(9, 7, 5, 0.92)" : "rgba(4, 8, 18, 0.92)",
    );
  }

  const r = 34;
  ctx.beginPath();
  ctx.moveTo(r, 12);
  ctx.lineTo(width - r, 12);
  ctx.quadraticCurveTo(width - 12, 12, width - 12, r);
  ctx.lineTo(width - 12, height - r);
  ctx.quadraticCurveTo(width - 12, height - 12, width - r, height - 12);
  ctx.lineTo(r, height - 12);
  ctx.quadraticCurveTo(12, height - 12, 12, height - r);
  ctx.lineTo(12, r);
  ctx.quadraticCurveTo(12, 12, r, 12);
  ctx.closePath();
  ctx.fillStyle = bg;
  ctx.fill();

  const innerGlow = ctx.createRadialGradient(
    width * 0.5,
    height * 0.42,
    20,
    width * 0.5,
    height * 0.42,
    250,
  );
  innerGlow.addColorStop(
    0,
    isGold
      ? isHero
        ? "rgba(246, 204, 112, 0.18)"
        : "rgba(246, 204, 112, 0.08)"
      : isHero
        ? "rgba(130, 198, 255, 0.18)"
        : "rgba(130, 198, 255, 0.08)",
  );
  innerGlow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = innerGlow;
  ctx.fill();

  ctx.strokeStyle = isGold
    ? isHero
      ? "rgba(248, 214, 134, 0.9)"
      : "rgba(226, 186, 108, 0.56)"
    : isHero
      ? "rgba(200, 232, 255, 0.9)"
      : "rgba(150, 198, 245, 0.54)";
  ctx.lineWidth = isHero ? 4 : 2.6;
  ctx.stroke();

  ctx.fillStyle = isGold
    ? "rgba(242, 206, 130, 0.85)"
    : "rgba(182, 220, 255, 0.85)";
  ctx.font = "600 18px Menlo, Monaco, Consolas, monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(card.tag, 42, 60);

  ctx.strokeStyle = isGold
    ? "rgba(242, 206, 130, 0.68)"
    : "rgba(182, 220, 255, 0.68)";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(width - 52, 60, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = isGold ? "#ffe49e" : "#d8f0ff";
  ctx.beginPath();
  ctx.arc(width - 52, 60, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = isGold
    ? "rgba(246, 208, 124, 0.2)"
    : "rgba(165, 212, 255, 0.2)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(42, 92);
  ctx.lineTo(width - 42, 92);
  ctx.stroke();

  const serifFont =
    '"Songti SC", "STSong", "Noto Serif SC", "PingFang SC", Georgia, serif';
  const rawLines = card.text.split("\n");
  const maxTextW = width - 92;
  let fontSize = isHero ? 42 : 38;
  let wrappedLines: string[] = [];

  for (const size of [42, 38, 34, 30]) {
    ctx.font = `600 ${size}px ${serifFont}`;
    const candidate: string[] = [];
    for (const part of rawLines) {
      candidate.push(
        ...wrapWishLines(part, maxTextW, (s) => ctx.measureText(s).width, 6),
      );
    }
    fontSize = size;
    wrappedLines = candidate.slice(0, 6);
    if (wrappedLines.length <= 4 || size === 30) break;
  }

  ctx.font = `600 ${fontSize}px ${serifFont}`;
  ctx.fillStyle = isGold ? "#fff4d8" : "#eff6ff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const lineGap = Math.round(fontSize * 1.55);
  const blockCenterY = height * 0.47;
  wrappedLines.forEach((line, idx) => {
    const y = blockCenterY + (idx - (wrappedLines.length - 1) / 2) * lineGap;
    ctx.fillText(line, width / 2, y, maxTextW);
  });

  ctx.font =
    '400 18px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillStyle = isGold
    ? "rgba(226, 198, 146, 0.68)"
    : "rgba(172, 204, 236, 0.68)";
  ctx.textAlign = "center";
  const subLines = wrapWishLines(
    card.subtext,
    maxTextW,
    (s) => ctx.measureText(s).width,
    2,
  );
  subLines.forEach((line, idx) => {
    ctx.fillText(line, width / 2, height - 86 + idx * 26, maxTextW);
  });

  ctx.fillStyle = isGold ? "#f6cf73" : "#b2deff";
  ctx.save();
  ctx.translate(width / 2, height - 34);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-5, -5, 10, 10);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Sample crisp 3D particle coordinates for a user's Chinese/English wish sentence.
 */
function sampleWishPositions3D(
  wishText: string,
  count: number,
): Float32Array {
  const normalized = normalizeWish(wishText) || DEFAULT_WISH_TEXT;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 560;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const fontFamily =
    '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", Menlo, sans-serif';
  const maxWidth = 920;
  let fontSize = 84;
  let lines: string[] = [];

  for (const size of [88, 76, 66, 56, 48]) {
    ctx.font = `700 ${size}px ${fontFamily}`;
    const wrapped = wrapWishLines(
      normalized,
      maxWidth,
      (s) => ctx.measureText(s).width,
      5,
    );
    fontSize = size;
    lines = wrapped;
    if (wrapped.length <= 3 || size === 48) {
      lines = wrapped.slice(0, 4);
      break;
    }
  }

  ctx.font = `700 ${fontSize}px ${fontFamily}`;
  const spacing = Math.round(fontSize * 1.48);
  lines.forEach((line, row) => {
    const y = canvas.height / 2 + (row - (lines.length - 1) / 2) * spacing;
    ctx.fillText(line, canvas.width / 2, y, maxWidth + 24);
  });

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const pts: Array<[number, number]> = [];
  const step = fontSize <= 58 ? 3 : 4;
  for (let y = 20; y < canvas.height - 20; y += step) {
    for (let x = 20; x < canvas.width - 20; x += step) {
      if (data[(y * canvas.width + x) * 4 + 3] > 120) {
        pts.push([x, y]);
      }
    }
  }

  const rand = createSeededRandom(7331);
  for (let i = pts.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }

  const out = new Float32Array(count * 3);
  const scaleX = 11.4 / canvas.width;
  const scaleY = 5.9 / canvas.height;
  // Cap text particles so characters stay crisp and never clump into white blobs
  const textSlots = Math.min(Math.floor(count * 0.72), Math.max(pts.length, 1800));

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    if (i < textSlots && pts.length > 0) {
      const [px, py] = pts[i % pts.length];
      out[i3] = (px - canvas.width / 2) * scaleX + (rand() - 0.5) * 0.015;
      out[i3 + 1] = -(py - canvas.height / 2) * scaleY + 0.55 + (rand() - 0.5) * 0.015;
      out[i3 + 2] = (rand() - 0.5) * 0.14;
    } else {
      // Delicate distant starlight frame orbiting behind the wish text
      const angle = rand() * Math.PI * 2;
      const radius = 6.2 + rand() * 8.5;
      out[i3] = Math.cos(angle) * radius;
      out[i3 + 1] = (rand() - 0.5) * 8.2 + 0.4;
      out[i3 + 2] = -3.2 - rand() * 8.0;
    }
  }

  return out;
}

const PARTICLE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uExplode;
  uniform float uWishMorph;
  uniform float uPixelRatio;
  uniform float uTheme;

  attribute vec3 aNebulaPos;
  attribute vec3 aWishPos;
  attribute float aSize;
  attribute vec4 aRandom; // x: phase, y: colorSlot, z: glyphIndex (0..15), w: ornamentKind

  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlyphIndex;
  varying float vWishBlend;
  varying float vSparkle;
  varying float vKind;

  vec3 icePalette(float slot, float kind) {
    if (kind > 0.90) return vec3(0.95, 0.98, 1.0);         // bright silver-white pearl
    if (slot < 0.24) return vec3(0.84, 0.92, 1.0);         // ice silver
    if (slot < 0.54) return vec3(0.46, 0.68, 0.95);        // glacial sky blue
    if (slot < 0.82) return vec3(0.18, 0.34, 0.68);        // deep royal sapphire
    return vec3(0.10, 0.20, 0.46);                         // midnight navy bauble
  }

  vec3 goldPalette(float slot, float kind) {
    if (kind > 0.94) return vec3(0.88, 0.20, 0.26);        // ruby Christmas ornament
    if (kind > 0.88) return vec3(0.18, 0.66, 0.42);        // pine emerald ornament
    if (slot < 0.24) return vec3(1.0, 0.93, 0.72);         // champagne pearl highlight
    if (slot < 0.62) return vec3(0.88, 0.68, 0.28);        // metallic gold
    if (slot < 0.86) return vec3(0.66, 0.44, 0.14);        // warm antique bronze
    return vec3(0.42, 0.26, 0.08);                         // deep amber shadow
  }

  void main() {
    float phase = aRandom.x * 6.2831853;
    float swirlAngle = sin(uExplode * 3.1415926) * (1.5 + aRandom.y * 1.8) + uTime * 0.14 * uExplode;

    // 1. Tree -> Exploded 3D Nebula with spiral vortex burst
    vec3 basePos = mix(position, aNebulaPos, uExplode);
    float burstSwirl = sin(uExplode * 3.1415926) * (0.7 + aRandom.x * 1.2);
    float cs = cos(swirlAngle * 0.35);
    float sn = sin(swirlAngle * 0.35);
    vec3 swirled = vec3(
      basePos.x * cs - basePos.z * sn + cos(phase + uTime * 0.75) * burstSwirl * 0.42,
      basePos.y + sin(phase + uTime * 0.85) * (0.04 + uExplode * 0.24),
      basePos.x * sn + basePos.z * cs + sin(phase + uTime * 0.65) * burstSwirl * 0.42
    );

    // 2. Nebula -> Sculpted 3D Wish Text
    float wishSwirl = sin(uWishMorph * 3.1415926) * 1.4;
    vec3 finalPos = mix(swirled, aWishPos, uWishMorph);
    finalPos.x += cos(phase + uTime * 1.3) * wishSwirl * 0.45;
    finalPos.y += sin(phase + uTime * 1.3) * wishSwirl * 0.45;

    float breathe = 1.0 + 0.012 * sin(uTime * 1.4 + aRandom.x * 2.0) * (1.0 - uExplode * 0.5);
    finalPos *= breathe;

    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float twinkle = 0.72 + 0.28 * sin(uTime * (1.6 + aRandom.y * 2.4) + phase);
    float depthScale = clamp(15.0 / max(2.2, -mvPosition.z), 0.32, 2.2);

    // Compact, razor-sharp ASCII letter size when forming the 3D wish sentence
    float basePtSize = mix(aSize, 6.2 + aRandom.y * 2.4, uWishMorph);
    float nebulaBoost = mix(1.0, 1.18, uExplode * (1.0 - uWishMorph));

    gl_PointSize = basePtSize * depthScale * uPixelRatio * nebulaBoost;
    gl_PointSize = clamp(gl_PointSize, 2.0, mix(26.0, 14.5, uWishMorph) * uPixelRatio);

    vec3 cIce = icePalette(aRandom.y, aRandom.w);
    vec3 cGold = goldPalette(aRandom.y, aRandom.w);
    vec3 themeColor = mix(cIce, cGold, uTheme);

    // Crisp luminous tint for wish text particles (kept under bloom blowout threshold)
    vec3 wishTint = mix(vec3(0.76, 0.90, 1.0), vec3(0.96, 0.84, 0.56), uTheme);
    vColor = mix(themeColor, wishTint, uWishMorph * 0.88);
    vAlpha = clamp((0.76 + 0.24 * twinkle) * smoothstep(-32.0, -2.2, mvPosition.z), 0.0, 1.0);
    vGlyphIndex = aRandom.z;
    vWishBlend = uWishMorph;
    vSparkle = twinkle;
    vKind = aRandom.w;
  }
`;

const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uAtlas;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlyphIndex;
  varying float vWishBlend;
  varying float vSparkle;
  varying float vKind;

  void main() {
    vec2 uv = gl_PointCoord;
    vec2 centered = (uv - 0.5) * 2.0;
    float r2 = dot(centered, centered);

    // 1. 3D Metallic Jewel / Glass Bauble Shading (matches Xiaohongshu silver-blue & gold orbs)
    float sphereMask = smoothstep(1.0, 0.72, r2);
    float nz = sqrt(max(0.0, 1.0 - min(r2, 1.0)));
    vec3 normal = normalize(vec3(centered.x, -centered.y, nz));
    vec3 lightDir = normalize(vec3(-0.42, 0.62, 0.76));
    vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));

    float diff = max(dot(normal, lightDir), 0.0);
    float spec = pow(max(dot(normal, halfVec), 0.0), 18.0);
    float fresnel = pow(1.0 - max(normal.z, 0.0), 2.4);

    // Rich dark-to-bright 3D contrast; only hero highlights cross bloom threshold (> 0.72)
    float sparkleBoost = vKind > 0.88 ? 1.18 : 0.92;
    vec3 sphereColor = vColor * (0.24 + 0.78 * diff) * sparkleBoost
                     + vec3(1.0) * (spec * 0.85 * vSparkle + fresnel * 0.22);

    // 2. Crisp English ASCII letter sprite when sculpting the wish text
    float idx = floor(vGlyphIndex);
    float col = mod(idx, 4.0);
    float row = floor(idx / 4.0);
    vec2 cellUv = (vec2(col, row) + uv) / 4.0;
    float glyphAlpha = texture2D(uAtlas, cellUv).a;
    vec3 glyphColor = vColor * (0.82 + 0.22 * vSparkle);

    float finalAlpha = mix(sphereMask, glyphAlpha, vWishBlend) * vAlpha;
    if (finalAlpha < 0.04) discard;

    vec3 finalColor = mix(sphereColor, glyphColor, vWishBlend);
    gl_FragColor = vec4(finalColor, finalAlpha);
  }
`;

const SNOW_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aScale;
  attribute float aPhase;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    pos.y = mod(pos.y - uTime * (0.38 + aScale * 0.32) + 12.0, 24.0) - 12.0;
    pos.x += sin(uTime * 0.42 + aPhase) * 0.4;
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = clamp((6.0 + aScale * 9.0) * uPixelRatio / max(3.5, -mvPosition.z), 1.2, 5.5);
    vAlpha = (0.14 + 0.42 * aScale) * smoothstep(-30.0, -3.0, mvPosition.z);
  }
`;

const SNOW_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTheme;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float soft = smoothstep(0.5, 0.08, d);
    vec3 tint = mix(vec3(0.78, 0.88, 1.0), vec3(0.95, 0.88, 0.72), uTheme);
    gl_FragColor = vec4(tint, soft * vAlpha);
  }
`;

interface FloatingCardEntry {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  data: BlessingCardData;
  treePos: THREE.Vector3;
  nebulaPos: THREE.Vector3;
  orbitSpeed: number;
  orbitPhase: number;
  tilt: THREE.Euler;
}

export class ThreeChristmasEngine {
  private container: HTMLElement;
  private callbacks: ThreeChristmasCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  private rootGroup = new THREE.Group();
  private particlePoints!: THREE.Points;
  private particleMaterial!: THREE.ShaderMaterial;
  private particleGeo!: THREE.BufferGeometry;
  private snowMaterial!: THREE.ShaderMaterial;
  private topperGroup = new THREE.Group();
  private topperMat!: THREE.MeshBasicMaterial;
  private topperHaloMat!: THREE.SpriteMaterial;
  private cardEntries: FloatingCardEntry[] = [];
  private atlasTexture!: THREE.CanvasTexture;

  private particleCount: number;
  private tier: PerformanceTier;
  private autoAdapt = true;

  private theme: VisualTheme = "ice";
  private themeVal = 0;
  private themeTarget = 0;
  private stage: SceneStage = "tree";
  private explodeVal = 0;
  private explodeTarget = 0;
  private wishMorphVal = 0;
  private wishMorphTarget = 0;

  private rotY = 0;
  private rotX = 0.03;
  private targetRotY = 0;
  private targetRotX = 0.03;
  private dragging = false;
  private dragMoved = false;
  private pointerStartX = 0;
  private pointerStartY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();

  private rafId = 0;
  private disposed = false;
  private paused = false;
  private clockSec = 0;
  private lastNow = 0;
  private fpsStart = 0;
  private fpsFrames = 0;
  private lowFpsStreak = 0;

  private userWishText = DEFAULT_WISH_TEXT;
  private userWishId: string | undefined;

  constructor(
    container: HTMLElement,
    initialTier: PerformanceTier,
    callbacks: ThreeChristmasCallbacks,
  ) {
    this.container = container;
    this.tier = initialTier;
    this.callbacks = callbacks;
    this.particleCount =
      initialTier === "lite" ? 2000 : initialTier === "balanced" ? 3200 : 4400;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#000003");
    this.scene.fog = new THREE.FogExp2("#000003", 0.02);

    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 100);
    this.camera.position.set(0, 0.35, 13.8);

    this.renderer = new THREE.WebGLRenderer({
      antialias: initialTier !== "lite",
      powerPreference: "high-performance",
      alpha: false,
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, initialTier === "lite" ? 1.25 : 2),
    );
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    container.appendChild(this.renderer.domElement);
    this.scene.add(this.rootGroup);

    this.atlasTexture = createAsciiGlyphAtlas();
    this.buildParticles();
    this.buildDiamondTopper();
    this.buildSnow();
    this.buildFloatingCards();
    this.setupPostProcessing(width, height);
    this.bindEvents();

    this.lastNow = performance.now();
    this.startLoop();
  }

  private setupPostProcessing(width: number, height: number) {
    if (this.tier === "lite") {
      this.composer = null;
      this.bloomPass = null;
      return;
    }
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    // Refined high-threshold bloom: only bright specular glints & diamond topper glow softly
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.42,
      0.45,
      0.72,
    );
    composer.addPass(bloom);
    this.composer = composer;
    this.bloomPass = bloom;
  }

  private buildParticles() {
    const count = this.particleCount;
    const rand = createSeededRandom(20261225);

    const treePositions = new Float32Array(count * 3);
    const nebulaPositions = new Float32Array(count * 3);
    const wishPositions = sampleWishPositions3D(this.userWishText, count);
    const sizes = new Float32Array(count);
    const randoms = new Float32Array(count * 4);

    const treeHeight = 7.3;
    const baseY = -3.15;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const i4 = i * 4;

      const isSpiralRibbon = i % 10 === 0;
      const isHeroBauble = i % 15 === 0;
      const u = Math.pow(rand(), 0.78);
      const y = baseY + (1 - u) * treeHeight;
      const coneMaxR = 0.06 + u * 2.55;

      let angle: number;
      let r: number;
      if (isSpiralRibbon) {
        angle = (1 - u) * Math.PI * 13.0 + (rand() - 0.5) * 0.16;
        r = coneMaxR * (0.98 + rand() * 0.09);
      } else {
        const tierWave = 0.88 + 0.16 * Math.sin(u * Math.PI * 11.0);
        angle = rand() * Math.PI * 2;
        const shellBias = isHeroBauble
          ? 0.9 + rand() * 0.14
          : 0.34 + Math.pow(rand(), 0.5) * 0.68;
        r = coneMaxR * tierWave * shellBias;
      }

      treePositions[i3] = Math.cos(angle) * r;
      treePositions[i3 + 1] = y;
      treePositions[i3 + 2] = Math.sin(angle) * r;

      // Vast dark-space 3D nebula with generous negative space around floating cards
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      const nebR = 3.8 + Math.pow(rand(), 0.68) * 15.5;
      nebulaPositions[i3] = Math.sin(phi) * Math.cos(theta) * nebR * 1.18;
      nebulaPositions[i3 + 1] = Math.cos(phi) * nebR * 0.84;
      nebulaPositions[i3 + 2] = Math.sin(phi) * Math.sin(theta) * nebR - 0.8;

      // Crisp jewel size distribution (individual baubles clearly distinguishable!)
      if (isHeroBauble) {
        sizes[i] = 11.5 + rand() * 7.5;
      } else if (isSpiralRibbon) {
        sizes[i] = 7.5 + rand() * 5.0;
      } else {
        sizes[i] = 2.8 + Math.pow(rand(), 2.0) * 7.5;
      }

      randoms[i4] = rand();
      randoms[i4 + 1] = rand();
      randoms[i4 + 2] = Math.floor(rand() * 16);
      randoms[i4 + 3] = isHeroBauble
        ? 0.91 + rand() * 0.09
        : isSpiralRibbon
          ? 0.89
          : rand() * 0.78;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(treePositions, 3));
    geo.setAttribute("aNebulaPos", new THREE.BufferAttribute(nebulaPositions, 3));
    geo.setAttribute("aWishPos", new THREE.BufferAttribute(wishPositions, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aRandom", new THREE.BufferAttribute(randoms, 4));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uExplode: { value: 0 },
        uWishMorph: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uTheme: { value: 0 },
        uAtlas: { value: this.atlasTexture },
      },
      vertexShader: PARTICLE_VERTEX_SHADER,
      fragmentShader: PARTICLE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.particleGeo = geo;
    this.particleMaterial = mat;
    this.particlePoints = new THREE.Points(geo, mat);
    this.rootGroup.add(this.particlePoints);
  }

  private buildDiamondTopper() {
    const geo = new THREE.OctahedronGeometry(0.38, 0);
    this.topperMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#e8f8ff"),
      transparent: true,
      opacity: 0.96,
    });
    const mesh = new THREE.Mesh(geo, this.topperMat);
    mesh.scale.set(0.95, 1.15, 0.95);
    this.topperGroup.add(mesh);

    const haloCanvas = document.createElement("canvas");
    haloCanvas.width = 128;
    haloCanvas.height = 128;
    const hctx = haloCanvas.getContext("2d")!;
    const grad = hctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, "rgba(255,255,255,0.75)");
    grad.addColorStop(0.35, "rgba(210,238,255,0.28)");
    grad.addColorStop(1, "rgba(210,238,255,0)");
    hctx.fillStyle = grad;
    hctx.fillRect(0, 0, 128, 128);
    const haloTex = new THREE.CanvasTexture(haloCanvas);

    this.topperHaloMat = new THREE.SpriteMaterial({
      map: haloTex,
      color: new THREE.Color("#9ad8ff"),
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloSprite = new THREE.Sprite(this.topperHaloMat);
    haloSprite.scale.set(1.9, 1.9, 1);
    this.topperGroup.add(haloSprite);

    this.topperGroup.position.set(0, 4.42, 0);
    this.rootGroup.add(this.topperGroup);
  }

  private buildSnow() {
    const snowCount = this.tier === "lite" ? 420 : 950;
    const rand = createSeededRandom(998877);
    const positions = new Float32Array(snowCount * 3);
    const scales = new Float32Array(snowCount);
    const phases = new Float32Array(snowCount);

    for (let i = 0; i < snowCount; i++) {
      positions[i * 3] = (rand() - 0.5) * 28;
      positions[i * 3 + 1] = (rand() - 0.5) * 24;
      positions[i * 3 + 2] = (rand() - 0.5) * 22 - 2;
      scales[i] = rand();
      phases[i] = rand() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aScale", new THREE.BufferAttribute(scales, 1));
    geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

    this.snowMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() },
        uTheme: { value: 0 },
      },
      vertexShader: SNOW_VERTEX_SHADER,
      fragmentShader: SNOW_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    const snowPoints = new THREE.Points(geo, this.snowMaterial);
    this.scene.add(snowPoints);
  }

  private buildFloatingCards() {
    const rand = createSeededRandom(424242);
    const cardGeo = new THREE.PlaneGeometry(1.16, 1.5);

    const allCards: BlessingCardData[] = [
      buildUserWishCard(this.userWishText, this.userWishId),
      ...CURATED_BLESSING_CARDS,
    ];

    allCards.forEach((data, idx) => {
      const texture = createFloatingCardTexture(data, this.theme);
      const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const mesh = new THREE.Mesh(cardGeo, material);
      mesh.userData = { cardIndex: idx };

      const h = (idx / allCards.length) * 6.0 - 2.6;
      const treePos = new THREE.Vector3(
        (rand() - 0.5) * 0.8,
        h,
        (rand() - 0.5) * 0.8,
      );

      let nebulaPos: THREE.Vector3;
      if (idx === 0) {
        nebulaPos = new THREE.Vector3(0.0, 0.55, 4.3);
      } else {
        const ringAngle =
          ((idx - 1) / (allCards.length - 1)) * Math.PI * 2 + rand() * 0.35;
        const radius = 3.4 + rand() * 4.5;
        nebulaPos = new THREE.Vector3(
          Math.cos(ringAngle) * radius,
          (rand() - 0.5) * 5.6 + 0.3,
          Math.sin(ringAngle) * radius * 0.85 + 0.4,
        );
      }

      const tilt = new THREE.Euler(
        (rand() - 0.5) * 0.24,
        (rand() - 0.5) * 0.42,
        (rand() - 0.5) * 0.2,
      );

      mesh.position.copy(treePos);
      mesh.scale.setScalar(0.01);
      this.rootGroup.add(mesh);

      this.cardEntries.push({
        mesh,
        material,
        data,
        treePos,
        nebulaPos,
        orbitSpeed: 0.08 + rand() * 0.14,
        orbitPhase: rand() * Math.PI * 2,
        tilt,
      });
    });
  }

  private refreshCardTextures() {
    for (const entry of this.cardEntries) {
      entry.material.map?.dispose();
      entry.material.map = createFloatingCardTexture(entry.data, this.theme);
      entry.material.needsUpdate = true;
    }
  }

  setTheme(next: VisualTheme) {
    if (this.theme === next) return;
    this.theme = next;
    this.themeTarget = next === "gold" ? 1 : 0;
    this.refreshCardTextures();
  }

  setStage(next: SceneStage) {
    this.stage = next;
    if (next === "tree") {
      this.explodeTarget = 0;
      this.wishMorphTarget = 0;
    } else if (next === "nebula") {
      this.explodeTarget = 1;
      this.wishMorphTarget = 0;
    } else {
      this.explodeTarget = 1;
      this.wishMorphTarget = 1;
    }
  }

  setUserWish(wishText: string, wishId?: string) {
    const normalized = normalizeWish(wishText) || DEFAULT_WISH_TEXT;
    this.userWishText = normalized;
    this.userWishId = wishId;

    const wishPositions = sampleWishPositions3D(normalized, this.particleCount);
    this.particleGeo.setAttribute(
      "aWishPos",
      new THREE.BufferAttribute(wishPositions, 3),
    );
    (this.particleGeo.attributes.aWishPos as THREE.BufferAttribute).needsUpdate =
      true;

    const hero = this.cardEntries[0];
    if (hero) {
      hero.data = buildUserWishCard(normalized, wishId);
      hero.material.map?.dispose();
      hero.material.map = createFloatingCardTexture(hero.data, this.theme);
      hero.material.needsUpdate = true;
    }
  }

  getHeroWishCard(): BlessingCardData {
    return (
      this.cardEntries[0]?.data ??
      buildUserWishCard(this.userWishText, this.userWishId)
    );
  }

  setQuality(choice: "auto" | PerformanceTier) {
    this.autoAdapt = choice === "auto";
    if (choice !== "auto") {
      this.applyTier(choice);
    }
  }

  private applyTier(next: PerformanceTier) {
    if (this.tier === next) return;
    this.tier = next;
    const dpr = Math.min(window.devicePixelRatio || 1, next === "lite" ? 1.15 : 2);
    this.renderer.setPixelRatio(dpr);
    this.particleMaterial.uniforms.uPixelRatio.value = dpr;
    this.snowMaterial.uniforms.uPixelRatio.value = dpr;

    if (next === "lite") {
      this.composer = null;
      this.bloomPass = null;
    } else if (!this.composer) {
      this.setupPostProcessing(
        Math.max(1, this.container.clientWidth),
        Math.max(1, this.container.clientHeight),
      );
    }
  }

  setPaused(paused: boolean) {
    this.paused = paused;
  }

  private bindEvents() {
    const dom = this.renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      this.dragging = true;
      this.dragMoved = false;
      this.pointerStartX = e.clientX;
      this.pointerStartY = e.clientY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (
        Math.hypot(
          e.clientX - this.pointerStartX,
          e.clientY - this.pointerStartY,
        ) > 6
      ) {
        this.dragMoved = true;
      }
      this.targetRotY += dx * 0.0065;
      this.targetRotX = Math.max(
        -0.55,
        Math.min(0.55, this.targetRotX + dy * 0.0045),
      );
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasClick = this.dragging && !this.dragMoved;
      this.dragging = false;
      if (!wasClick || this.explodeVal < 0.35 || this.wishMorphVal > 0.5) return;

      const rect = dom.getBoundingClientRect();
      this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);

      const meshes = this.cardEntries.map((c) => c.mesh);
      const hits = this.raycaster.intersectObjects(meshes, false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.cardIndex as number;
        const entry = this.cardEntries[idx];
        if (entry) {
          this.callbacks.onCardSelect(entry.data);
        }
      }
    };

    const onResize = () => {
      if (this.disposed) return;
      const w = Math.max(1, this.container.clientWidth);
      const h = Math.max(1, this.container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer?.setSize(w, h);
      this.bloomPass?.setSize(w, h);
    };

    dom.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("resize", onResize);

    this.cleanupEvents = () => {
      dom.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("resize", onResize);
    };
  }

  private cleanupEvents: () => void = () => {};

  private startLoop() {
    const tick = (now: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);

      if (document.hidden || this.paused) {
        this.lastNow = now;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
      this.lastNow = now;
      this.clockSec += dt;

      const lerpRate = 1 - Math.exp(-dt * 2.4);
      const morphRate = 1 - Math.exp(-dt * 2.0);
      this.themeVal += (this.themeTarget - this.themeVal) * lerpRate;
      this.explodeVal += (this.explodeTarget - this.explodeVal) * morphRate;
      this.wishMorphVal += (this.wishMorphTarget - this.wishMorphVal) * morphRate;

      if (!this.dragging) {
        if (this.stage === "wishText") {
          this.targetRotY *= Math.exp(-dt * 3.0);
          this.targetRotX += (0 - this.targetRotX) * (1 - Math.exp(-dt * 3.0));
        } else {
          this.targetRotY += dt * (this.stage === "nebula" ? 0.09 : 0.22);
        }
      }
      this.rotY += (this.targetRotY - this.rotY) * (1 - Math.exp(-dt * 6));
      this.rotX += (this.targetRotX - this.rotX) * (1 - Math.exp(-dt * 6));
      this.rootGroup.rotation.y = this.rotY;
      this.rootGroup.rotation.x = this.rotX;

      const targetZ =
        this.stage === "nebula" ? 12.0 : this.stage === "wishText" ? 12.6 : 13.8;
      this.camera.position.z += (targetZ - this.camera.position.z) * lerpRate;

      this.particleMaterial.uniforms.uTime.value = this.clockSec;
      this.particleMaterial.uniforms.uExplode.value = this.explodeVal;
      this.particleMaterial.uniforms.uWishMorph.value = this.wishMorphVal;
      this.particleMaterial.uniforms.uTheme.value = this.themeVal;
      this.snowMaterial.uniforms.uTime.value = this.clockSec;
      this.snowMaterial.uniforms.uTheme.value = this.themeVal;

      const topperVis = Math.max(0, 1 - this.explodeVal * 1.9);
      this.topperGroup.visible = topperVis > 0.01;
      if (this.topperGroup.visible) {
        this.topperGroup.rotation.y = this.clockSec * 0.85;
        this.topperGroup.scale.setScalar(
          topperVis * (0.95 + 0.07 * Math.sin(this.clockSec * 2.4)),
        );
        const iceDiamond = new THREE.Color("#dff6ff");
        const goldDiamond = new THREE.Color("#fff1b8");
        this.topperMat.color.copy(iceDiamond).lerp(goldDiamond, this.themeVal);
        const iceHalo = new THREE.Color("#7cd4ff");
        const goldHalo = new THREE.Color("#ffd36e");
        this.topperHaloMat.color.copy(iceHalo).lerp(goldHalo, this.themeVal);
      }

      const cardVisibility =
        Math.max(0, (this.explodeVal - 0.12) / 0.88) *
        Math.max(0, 1 - this.wishMorphVal * 1.6);

      for (let i = 0; i < this.cardEntries.length; i++) {
        const c = this.cardEntries[i];
        c.mesh.visible = cardVisibility > 0.01;
        if (!c.mesh.visible) continue;

        const drift = this.clockSec * c.orbitSpeed + c.orbitPhase;
        const targetPos = new THREE.Vector3(
          c.nebulaPos.x + Math.sin(drift) * 0.32,
          c.nebulaPos.y + Math.cos(drift * 0.85) * 0.25,
          c.nebulaPos.z + Math.cos(drift * 0.6) * 0.28,
        );
        c.mesh.position.lerpVectors(c.treePos, targetPos, cardVisibility);

        const baseScale = i === 0 ? 1.15 : 0.76;
        c.mesh.scale.setScalar(Math.max(0.01, cardVisibility * baseScale));
        c.material.opacity = cardVisibility * (i === 0 ? 0.96 : 0.86);

        c.mesh.quaternion.copy(this.rootGroup.quaternion).invert();
        c.mesh.rotateX(c.tilt.x + Math.sin(drift) * 0.04);
        c.mesh.rotateY(c.tilt.y + Math.cos(drift) * 0.05);
        c.mesh.rotateZ(c.tilt.z);
      }

      if (this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      if (!this.fpsStart) this.fpsStart = now;
      this.fpsFrames += 1;
      const elapsedMs = now - this.fpsStart;
      if (elapsedMs >= 1000) {
        const fps = Math.round((this.fpsFrames * 1000) / elapsedMs);
        this.fpsFrames = 0;
        this.fpsStart = now;

        if (this.autoAdapt) {
          if (fps < 40) {
            this.lowFpsStreak += 1;
            if (this.lowFpsStreak >= 2 && this.tier !== "lite") {
              this.applyTier(this.tier === "high" ? "balanced" : "lite");
              this.lowFpsStreak = 0;
            }
          } else {
            this.lowFpsStreak = 0;
          }
        }
        this.callbacks.onFpsUpdate?.(fps, this.tier);
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  dispose() {
    this.disposed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.cleanupEvents();
    this.atlasTexture.dispose();
    this.particleGeo.dispose();
    this.particleMaterial.dispose();
    this.snowMaterial.dispose();
    for (const c of this.cardEntries) {
      c.material.map?.dispose();
      c.material.dispose();
    }
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
