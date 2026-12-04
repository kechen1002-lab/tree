"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";
import {
  CURATED_BLESSING_CARDS,
  buildGalaxyWishCards,
  type BlessingCardData,
  type PublicWishItem,
} from "../lib/blessing-cards";

const EXTRA_WINTER_WISHES: BlessingCardData[] = [
  {
    id: "wish-13",
    tag: "12/05 · WINTER",
    text: "愿冬天所有的寒冷\n都在拥抱里融化成光",
    subtext: "May winter cold melt into warmth",
  },
  {
    id: "wish-14",
    tag: "12/07 · DREAM",
    text: "May your heart stay light\nand your nights stay golden",
    subtext: "愿心怀轻盈，夜夜有暖金相伴",
  },
  {
    id: "wish-15",
    tag: "12/09 · REUNION",
    text: "愿想见的人\n都在雪停之前来到身边",
    subtext: "May those you miss arrive before the snow stops",
  },
  {
    id: "wish-16",
    tag: "12/11 · LUCKY",
    text: "今年所有的遗憾\n都是明年惊喜的铺垫",
    subtext: "Every quiet pause prepares next year's wonder",
  },
  {
    id: "wish-17",
    tag: "12/13 · CALM",
    text: "Stay gentle, stay bright,\nthe stars are listening",
    subtext: "保持温柔与明亮，星空正在倾听",
  },
  {
    id: "wish-18",
    tag: "12/15 · BLOOM",
    text: "愿所行之处皆有微风\n所遇之人皆怀善意",
    subtext: "Gentle winds and kind souls along every path",
  },
  {
    id: "wish-19",
    tag: "12/17 · CANDLE",
    text: "把这一刻的烛光\n存进整个新一年的口袋",
    subtext: "Keep tonight's candlelight warm all year long",
  },
  {
    id: "wish-20",
    tag: "12/19 · STAR",
    text: "Under the midnight spruce,\nevery wish finds its way home",
    subtext: "在午夜松影下，每个心愿都会抵达归途",
  },
  {
    id: "wish-21",
    tag: "12/21 · SWEET",
    text: "愿来年三餐四季\n温柔有趣，不必太匆忙",
    subtext: "Warm meals, unhurried seasons, quiet joy",
  },
  {
    id: "wish-22",
    tag: "12/23 · LIGHT",
    text: "愿你成为自己的光\n也被世界悄悄偏爱",
    subtext: "Be your own light, gently favored by the world",
  },
  {
    id: "wish-23",
    tag: "12/24 · AURORA",
    text: "May warm aurora light\nguide your bravest step",
    subtext: "愿暖色极光照亮你勇敢迈出的每一步",
  },
  {
    id: "wish-24",
    tag: "12/25 · FOREVER",
    text: "岁岁常欢愉\n年年皆胜意，圣诞快乐",
    subtext: "Joyful seasons and brighter years ahead",
  },
];

interface DriftParticle {
  card: BlessingCardData;
  depth: 0 | 1 | 2; // 0 = far, 1 = mid, 2 = near
  x: number; // px
  y: number; // px
  baseY: number; // ratio 0..1
  speedX: number; // px/sec
  floatAmp: number;
  floatSpeed: number;
  phase: number;
  tilt: number;
  scale: number;
}

export interface PinchTrigger {
  key: number;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export interface FlyingWishesGalaxyProps {
  visible: boolean;
  userWishText: string;
  userWishId?: string;
  communityWishes?: PublicWishItem[];
  pinchTrigger: PinchTrigger | null;
  aimPos: { x: number; y: number } | null;
  onFocusedChange?: (focused: boolean) => void;
  closeFocusedSignal?: number;
}

function seededRand(seedInit: number) {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function FlyingWishesGalaxy({
  visible,
  userWishText,
  userWishId,
  communityWishes = [],
  pinchTrigger,
  aimPos,
  onFocusedChange,
  closeFocusedSignal = 0,
}: FlyingWishesGalaxyProps) {
  const [entered, setEntered] = useState(false);
  const [focusedCard, setFocusedCard] = useState<BlessingCardData | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const focusedRef = useRef<BlessingCardData | null>(null);
  useEffect(() => {
    focusedRef.current = focusedCard;
    onFocusedChange?.(focusedCard !== null);
  }, [focusedCard, onFocusedChange]);

  const cards = useMemo(() => {
    return buildGalaxyWishCards({
      userWishText,
      userWishId,
      communityWishes,
      fallbackCards: [...CURATED_BLESSING_CARDS, ...EXTRA_WINTER_WISHES],
      minCards: 25,
      maxCards: 40,
    });
  }, [userWishText, userWishId, communityWishes]);

  const particlesRef = useRef<DriftParticle[]>([]);
  const cardElRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lastPinchKeyRef = useRef<number>(0);

  // Build deterministic stratified 3-depth drift descriptors whenever cards change
  const initialLayouts = useMemo(() => {
    const rand = seededRand(20261225);
    const total = cards.length;
    const rows = 5;
    return cards.map((card, idx) => {
      const depth = (idx === 0 ? 2 : idx % 3) as 0 | 1 | 2;
      const row = idx % rows;
      const col = Math.floor(idx / rows);
      const colsPerRow = Math.ceil(total / rows);
      const xFrac = ((col + 0.15 + rand() * 0.72) / colsPerRow) * 1.15 - 0.08;
      const baseY = 0.12 + (row / (rows - 1)) * 0.74 + (rand() - 0.5) * 0.07;
      const speedByDepth = depth === 0 ? 15 : depth === 1 ? 26 : 38;
      const scale = depth === 0 ? 0.76 : depth === 1 ? 0.90 : 1.02;
      return {
        card,
        depth,
        xFrac,
        baseY: Math.max(0.09, Math.min(0.89, baseY)),
        speedX: (speedByDepth + rand() * 11) * (row % 2 === 0 ? -1 : 1),
        floatAmp: 8 + rand() * 14,
        floatSpeed: 0.45 + rand() * 0.55,
        phase: rand() * Math.PI * 2,
        tilt: (rand() - 0.5) * 3.2,
        scale,
      };
    });
  }, [cards]);

  // Smooth staggered entrance & cleanup on visibility toggle
  useEffect(() => {
    if (!visible) {
      setEntered(false);
      setFocusedCard(null);
      setHighlightedId(null);
      return;
    }
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [visible]);

  useEffect(() => {
    if (closeFocusedSignal > 0) {
      setFocusedCard(null);
    }
  }, [closeFocusedSignal]);

  // 60fps GPU-only drift animation loop (zero React re-renders per frame)
  useEffect(() => {
    if (!visible) {
      particlesRef.current = [];
      return;
    }

    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;

    const prevById = new Map(particlesRef.current.map((p) => [p.card.id, p]));
    particlesRef.current = initialLayouts.map((item) => {
      const prev = prevById.get(item.card.id);
      if (prev) {
        return {
          ...prev,
          card: item.card,
        };
      }
      return {
        card: item.card,
        depth: item.depth,
        x: item.xFrac * vw,
        y: item.baseY * vh,
        baseY: item.baseY,
        speedX: item.speedX,
        floatAmp: item.floatAmp,
        floatSpeed: item.floatSpeed,
        phase: item.phase,
        tilt: item.tilt,
        scale: item.scale,
      };
    });

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const slowFactor = focusedRef.current ? 0.16 : 1.0;
      elapsed += dt * slowFactor;

      const curW = window.innerWidth;
      const curH = window.innerHeight;
      const wrapMargin = 260;

      const list = particlesRef.current;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        p.x += p.speedX * dt * slowFactor;
        if (p.speedX < 0 && p.x < -wrapMargin) {
          p.x = curW + wrapMargin * 0.7;
        } else if (p.speedX > 0 && p.x > curW + wrapMargin) {
          p.x = -wrapMargin * 0.7;
        }
        p.y = p.baseY * curH + Math.sin(elapsed * p.floatSpeed + p.phase) * p.floatAmp;

        const el = cardElRefs.current[i];
        if (el) {
          el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -50%) rotate(${p.tilt.toFixed(2)}deg) scale(${p.scale})`;
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [visible, initialLayouts]);

  // Helper: pick the visible drifting card closest to a normalized screen point (x, y)
  const findNearestCard = useCallback((nx: number, ny: number): BlessingCardData | null => {
    const list = particlesRef.current;
    if (list.length === 0) return cards[0] ?? null;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const tx = nx * vw;
    const ty = ny * vh;

    let best: DriftParticle | null = null;
    let bestScore = Infinity;

    for (const p of list) {
      // Strongly prefer cards currently inside the viewport
      const inView = p.x >= 40 && p.x <= vw - 40 && p.y >= 40 && p.y <= vh - 40;
      const dx = p.x - tx;
      const dy = p.y - ty;
      const dist = Math.hypot(dx, dy);
      const depthBonus = p.depth === 2 ? 0.85 : p.depth === 1 ? 0.95 : 1.15;
      const score = (inView ? dist : dist + 1400) * depthBonus;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }

    return best?.card ?? cards[0] ?? null;
  }, [cards]);

  // Subtle proximity highlight when the user aims with hand cursor in galaxy mode
  useEffect(() => {
    if (!visible || !aimPos || focusedCard) {
      setHighlightedId(null);
      return;
    }
    const nearest = findNearestCard(aimPos.x, aimPos.y);
    setHighlightedId(nearest?.id ?? null);
  }, [visible, aimPos, focusedCard, findNearestCard]);

  // Handle Pinch gesture (食指与大拇指相捏): magnify nearest wish, or release if already magnified
  useEffect(() => {
    if (!visible || !pinchTrigger || pinchTrigger.key === lastPinchKeyRef.current) {
      return;
    }
    lastPinchKeyRef.current = pinchTrigger.key;

    if (focusedRef.current) {
      setFocusedCard(null);
      return;
    }

    const picked = findNearestCard(pinchTrigger.x, pinchTrigger.y);
    if (picked) {
      setFocusedCard(picked);
    }
  }, [visible, pinchTrigger, findNearestCard]);

  return (
    <div
      aria-hidden={!visible}
      className={`fixed inset-0 z-30 overflow-hidden transition-opacity duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        visible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
      }`}
      style={{ fontFamily: "var(--font-wish)" }}
    >
      {/* Subtle warm golden aurora mist at bottom horizon tying the galaxy into our snow-night palette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[34vh] mix-blend-screen opacity-60"
        style={{
          background:
            "linear-gradient(0deg, rgba(252, 212, 128, 0.24) 0%, rgba(235, 174, 80, 0.08) 48%, transparent 100%)",
        }}
      />

      {/* Drifting 3D-Parallax River of Countless Wishes */}
      <div
        className={`absolute inset-0 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          focusedCard
            ? "scale-[0.97] opacity-25 blur-[3px]"
            : entered
              ? "scale-100 opacity-100 blur-0"
              : "scale-[0.96] opacity-0"
        }`}
      >
        {initialLayouts.map((item, idx) => {
          const isHighlighted = highlightedId === item.card.id;
          const isUser = Boolean(item.card.isUserWish);
          const depthOpacity =
            item.depth === 0
              ? "opacity-45"
              : item.depth === 1
                ? "opacity-75"
                : "opacity-95";
          const depthBlur = item.depth === 0 ? "blur-[0.8px]" : "";

          return (
            <button
              key={item.card.id}
              ref={(el) => {
                cardElRefs.current[idx] = el;
              }}
              type="button"
              onClick={() => setFocusedCard(item.card)}
              className={`group absolute top-0 left-0 w-[228px] cursor-pointer rounded-2xl border px-4 py-3.5 text-left backdrop-blur-[14px] transition-[border-color,background-color,box-shadow] duration-250 will-change-transform sm:w-[252px] ${depthOpacity} ${depthBlur} ${
                isHighlighted
                  ? "z-20 border-amber-200/55 bg-[#12224a]/[0.46] shadow-[0_0_32px_rgba(252,212,126,0.28)]"
                  : isUser
                    ? "z-10 border-amber-200/38 bg-[#122044]/[0.38] shadow-[0_12px_36px_rgba(0,0,0,0.34),0_0_26px_rgba(248,204,114,0.16)] hover:border-amber-200/60 hover:bg-[#162752]/[0.50]"
                    : "border-white/[0.13] bg-[#0b1736]/[0.26] shadow-[0_10px_30px_rgba(0,0,0,0.28)] hover:border-amber-200/38 hover:bg-[#112047]/[0.42]"
              }`}
              style={{
                zIndex: isHighlighted ? 20 : item.depth + 1,
              }}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span
                  style={{ fontFamily: "var(--font-meta)" }}
                  className={`text-[9px] font-semibold tracking-[0.09em] tabular-nums ${
                    isUser ? "text-amber-200/92" : "text-[#DDD2C0]/65"
                  }`}
                >
                  {item.card.tag}
                </span>
                {isUser && <Sparkles className="h-3 w-3 text-amber-200/90" />}
              </div>
              <p className="line-clamp-3 whitespace-pre-line text-[13.5px] leading-[1.6] tracking-[0.03em] text-[#FAF5EC]/92">
                {item.card.text}
              </p>
            </button>
          );
        })}
      </div>

      {/* Magnified Wish Spotlight Overlay (triggered by Thumb+Index Pinch or clicking any card) */}
      <div
        onClick={() => setFocusedCard(null)}
        className={`fixed inset-0 z-40 flex items-center justify-center px-5 transition-all duration-450 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          focusedCard
            ? "pointer-events-auto bg-[#03081a]/45 opacity-100"
            : "pointer-events-none bg-transparent opacity-0"
        }`}
      >
        {focusedCard && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-[min(90vw,560px)] overflow-hidden rounded-[28px] border border-amber-200/32 bg-[#0b1736]/[0.62] px-7 py-9 text-center shadow-[inset_0_1px_0_rgba(255,250,238,0.24),0_32px_90px_rgba(0,0,0,0.58),0_0_64px_rgba(248,204,114,0.16)] backdrop-blur-[26px] backdrop-saturate-[130%] transition-all duration-450 ease-[cubic-bezier(0.16,1,0.3,1)] sm:px-10 sm:py-11"
          >
            {/* Soft warm champagne top candle aura inside the magnified card */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 left-1/2 h-52 w-80 -translate-x-1/2 rounded-full blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(255, 224, 152, 0.24) 0%, rgba(246, 196, 108, 0.08) 52%, transparent 78%)",
              }}
            />

            <button
              type="button"
              onClick={() => setFocusedCard(null)}
              aria-label="收起放大的心愿"
              className="absolute top-4 right-4 inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.06] text-[#EFE7D8]/70 transition hover:border-amber-200/35 hover:bg-white/[0.14] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="relative z-10">
              <div
                style={{ fontFamily: "var(--font-meta)" }}
                className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-amber-200/25 bg-amber-200/[0.10] px-3 py-1 text-[10px] font-semibold tracking-[0.10em] tabular-nums text-amber-100/92"
              >
                <Sparkles className="h-2.5 w-2.5 text-amber-200" />
                <span>{focusedCard.tag}</span>
              </div>

              <p className="whitespace-pre-line text-[clamp(1.35rem,2.7vw,1.9rem)] leading-[1.65] font-normal tracking-[0.06em] text-[#FFFBF2] drop-shadow-[0_2px_20px_rgba(255,222,154,0.28)]">
                {focusedCard.text}
              </p>

              {focusedCard.subtext && (
                <p className="mt-5 text-xs tracking-[0.04em] text-[#E6DDD0]/62 sm:text-[13px]">
                  {focusedCard.subtext}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
