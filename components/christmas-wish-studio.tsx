"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { detectInitialPerformanceTier } from "../lib/ascii-scene";
import type { PublicWishItem } from "../lib/blessing-cards";
import type { QualityTier } from "../lib/douyin-tree-geometry";
import {
  MediaPipeHandsController,
  type HandsTelemetry,
} from "../lib/mediapipe-hands";
import { DEFAULT_WISH_TEXT, validateWish } from "../lib/wish-rules";
import { ChristmasTreeCanvas } from "./christmas-tree-canvas";
import {
  FlyingWishesGalaxy,
  type PinchTrigger,
} from "./flying-wishes-galaxy";
import { WarmAuroraWishScreen } from "./warm-aurora-wish-screen";

type StudioStage = "tree" | "aurora" | "wish" | "galaxy";

async function fetchPublicWishes(limit = 40): Promise<PublicWishItem[] | null> {
  try {
    const response = await fetch(`/api/wishes?limit=${limit}`, {
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json().catch(() => null)) as {
      wishes?: PublicWishItem[];
    } | null;
    return Array.isArray(data?.wishes) ? data.wishes : null;
  } catch {
    return null;
  }
}

export function ChristmasWishStudio() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const handsControllerRef = useRef<MediaPipeHandsController | null>(null);
  const indexSwipeImpulseRef = useRef<number>(0);
  const keyboardYawVelRef = useRef<number>(0);
  const lowFpsStreakRef = useRef<number>(0);
  const mountedAtRef = useRef<number>(0);

  const [stage, setStage] = useState<StudioStage>("tree");
  const stageRef = useRef<StudioStage>("tree");
  useEffect(() => {
    stageRef.current = stage;
    // Clear any stale DOM focus from hidden aurora inputs when entering tree/wish/galaxy
    if (stage !== "aurora" && typeof document !== "undefined") {
      (document.activeElement as HTMLElement | null)?.blur?.();
    }
  }, [stage]);

  const [starKindleSignal, setStarKindleSignal] = useState(0);
  const [starFlareKey, setStarFlareKey] = useState(0);
  const [resetSignal, setResetSignal] = useState(0);
  const [effectiveTier, setEffectiveTier] = useState<QualityTier>("high");

  // Wish state
  const [wishInput, setWishInput] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [activeWishText, setActiveWishText] = useState(DEFAULT_WISH_TEXT);
  const [savedWishId, setSavedWishId] = useState<string | undefined>(undefined);
  const [communityWishes, setCommunityWishes] = useState<PublicWishItem[]>([]);
  const [savingWish, setSavingWish] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);

  // Galaxy pinch-zoom state
  const [pinchTrigger, setPinchTrigger] = useState<PinchTrigger | null>(null);
  const [closeFocusedSignal, setCloseFocusedSignal] = useState(0);
  const galaxyFocusedRef = useRef(false);

  // On-demand gesture camera state (NEVER starts automatically on page load)
  const [indexTip, setIndexTip] = useState<{ x: number; y: number } | null>(null);
  const [cameraTelemetry, setCameraTelemetry] = useState<HandsTelemetry | null>(null);
  const cameraActiveRef = useRef(false);

  // Plan A: gentle delayed snow-mist invite capsule (appears at ~1.25s, disappears permanently once chosen/dismissed)
  const [inviteReady, setInviteReady] = useState(false);
  const [inviteDismissed, setInviteDismissed] = useState(false);

  useEffect(() => {
    mountedAtRef.current = performance.now();
    setEffectiveTier(detectInitialPerformanceTier());
    let cancelled = false;
    void fetchPublicWishes(40).then((items) => {
      if (!cancelled && items) {
        setCommunityWishes(items);
      }
    });
    const timer = setTimeout(() => {
      setInviteReady(true);
    }, 1250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (stage !== "galaxy") return;
    let cancelled = false;
    void fetchPublicWishes(40).then((items) => {
      if (!cancelled && items) {
        setCommunityWishes(items);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [stage]);

  const openAurora = useCallback(() => {
    setInviteDismissed(true);
    setInputError(null);
    if (stageRef.current === "tree") {
      setStarFlareKey((k) => k + 1);
    }
    setStage("aurora");
  }, []);

  const returnToTree = useCallback(() => {
    setInputError(null);
    setStage("tree");
    setStarKindleSignal((n) => n + 1);
  }, []);

  const triggerPinchAt = useCallback((x: number, y: number) => {
    setPinchTrigger((prev) => ({ key: (prev?.key ?? 0) + 1, x, y }));
  }, []);

  // On-demand local MediaPipe Hands toggle (NEVER runs automatically on load; press C to enable/disable)
  const toggleGestureCamera = useCallback(() => {
    setInviteDismissed(true);
    const video = videoRef.current;
    if (!video) return;

    if (cameraActiveRef.current) {
      handsControllerRef.current?.stop();
      cameraActiveRef.current = false;
      setIndexTip(null);
      setCameraTelemetry(null);
      return;
    }

    if (!handsControllerRef.current) {
      handsControllerRef.current = new MediaPipeHandsController({
        onTelemetry: (next) => {
          const live = next.status === "active" || next.status === "loading";
          cameraActiveRef.current = live;
          setCameraTelemetry(next.status === "idle" ? null : next);
        },
        // 4. 初始界面：食指左右滑动旋转圣诞树
        onIndexSwipeDelta: (dx) => {
          if (stageRef.current === "tree") {
            indexSwipeImpulseRef.current += dx;
          }
        },
        onIndexMove: (tip) => {
          if (stageRef.current === "tree" || stageRef.current === "galaxy") {
            setIndexTip(tip);
          } else {
            setIndexTip(null);
          }
        },
        // 1. 张开手掌唤醒许愿界面（若心愿纷飞界面正处于放大状态，则先松开放大）
        onOpenPalmConfirmed: () => {
          if (stageRef.current === "galaxy" && galaxyFocusedRef.current) {
            setCloseFocusedSignal((n) => n + 1);
            return;
          }
          if (
            stageRef.current === "tree" ||
            stageRef.current === "wish" ||
            stageRef.current === "galaxy"
          ) {
            openAurora();
          }
        },
        // 2. 独享愿望界面：握拳进入无数心愿纷飞；在心愿纷飞界面（未放大）握拳可回到圣诞树
        onClosedFistConfirmed: () => {
          if (stageRef.current === "wish") {
            setStage("galaxy");
          } else if (stageRef.current === "galaxy" && !galaxyFocusedRef.current) {
            returnToTree();
          }
        },
        // 3. 心愿纷飞界面：食指与大拇指相捏放大其中一个心愿查看（再次相捏可收起）
        onPinchConfirmed: (pos) => {
          if (stageRef.current === "galaxy") {
            triggerPinchAt(pos.x, pos.y);
          }
        },
      });
    }

    cameraActiveRef.current = true;
    void handsControllerRef.current.start(video);
  }, [openAurora, returnToTree, triggerPinchAt]);

  useEffect(() => {
    return () => {
      handsControllerRef.current?.destroy();
      handsControllerRef.current = null;
      cameraActiveRef.current = false;
    };
  }, []);

  // Keyboard shortcuts (zero UI clutter):
  // - C: toggle gesture camera on/off
  // - Space / G: wish -> galaxy (countless flying wishes), tree -> aurora
  // - P: in galaxy, simulate pinch to zoom/release a wish
  // - Escape: close magnified wish -> back to tree
  // - Left/Right: rotate tree, R: reset 3D camera
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (stageRef.current === "aurora" && (tag === "INPUT" || tag === "TEXTAREA")) {
        return;
      }

      if (e.code === "Space" || e.code === "KeyG" || e.key === "g" || e.key === "G") {
        e.preventDefault();
        if (stageRef.current === "wish") {
          setStage("galaxy");
        } else if (stageRef.current === "tree") {
          openAurora();
        } else if (stageRef.current === "galaxy") {
          returnToTree();
        }
      } else if (e.code === "KeyP" || e.key === "p" || e.key === "P") {
        if (stageRef.current === "galaxy") {
          e.preventDefault();
          triggerPinchAt(0.5, 0.5);
        }
      } else if (e.key === "Escape") {
        if (stageRef.current === "galaxy" && galaxyFocusedRef.current) {
          setCloseFocusedSignal((n) => n + 1);
        } else if (stageRef.current !== "tree") {
          returnToTree();
        }
      } else if (e.code === "KeyC" || e.key === "c" || e.key === "C") {
        toggleGestureCamera();
      } else if (e.code === "KeyR" || e.key === "r" || e.key === "R") {
        setResetSignal((n) => n + 1);
      } else if (e.key === "ArrowLeft") {
        keyboardYawVelRef.current = -1.1;
      } else if (e.key === "ArrowRight") {
        keyboardYawVelRef.current = 1.1;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        keyboardYawVelRef.current = 0;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [openAurora, returnToTree, toggleGestureCamera, triggerPinchAt]);

  const handleFpsSample = useCallback((fps: number) => {
    if (performance.now() - mountedAtRef.current < 5000) return;
    // Allow 30fps devices (e.g. iPhone Low Power Mode) to keep full Bloom & balanced fidelity;
    // only step down if sustained FPS drops below 22.
    if (fps < 22) {
      lowFpsStreakRef.current += 1;
      if (lowFpsStreakRef.current >= 5) {
        setEffectiveTier((prev) =>
          prev === "high" ? "balanced" : prev === "balanced" ? "lite" : "lite",
        );
        lowFpsStreakRef.current = 0;
      }
    } else {
      lowFpsStreakRef.current = 0;
    }
  }, []);

  const handleSubmitWish = async (overrideText?: string) => {
    if (savingWish) return;
    const candidate = overrideText ?? wishInput;
    const validated = validateWish(candidate);
    if (!validated.ok) {
      setInputError(validated.error);
      return;
    }

    setInputError(null);
    setSavingWish(true);
    setActiveWishText(validated.content);
    setWishInput(validated.content);

    try {
      const response = await fetch("/api/wishes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: validated.content }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        id?: string;
        content?: string;
        createdAt?: string;
      };
      if (response.ok && data.id) {
        setSavedWishId(data.id);
        const savedItem: PublicWishItem = {
          id: data.id,
          content: data.content ?? validated.content,
          createdAt: data.createdAt ?? new Date().toISOString(),
        };
        setCommunityWishes((prev) => [
          savedItem,
          ...prev.filter((item) => item.id !== savedItem.id),
        ]);
      }
    } catch {
      // Still reveal the user's exclusive wish smoothly even if offline
    } finally {
      setSavingWish(false);
      setStage("wish");
    }
  };

  const showCameraHud =
    cameraTelemetry !== null &&
    (cameraTelemetry.status === "active" ||
      cameraTelemetry.status === "loading" ||
      cameraTelemetry.status === "denied" ||
      cameraTelemetry.status === "error");

  const stageGestureHint =
    stage === "tree"
      ? "食指左右滑转树 · 张手唤醒许愿"
      : stage === "wish"
        ? "握拳看万千心愿纷飞 · 张手再许一愿"
        : stage === "galaxy"
          ? "食指拇指相捏放大心愿 · 张手松开"
          : "输入心愿并点击提交";

  const showGestureInvite =
    stage === "tree" && inviteReady && !inviteDismissed && !showCameraHud;

  return (
    <div className="fixed inset-0 h-dvh w-screen overflow-hidden bg-[#060b1d] text-slate-100 select-none">
      {/* Hidden local-only camera video element for MediaPipe Hands (off by default; press C to toggle) */}
      <video ref={videoRef} playsInline muted className="hidden" />

      {/* Fullscreen Pure 3D Christmas Tree, Exclusive Wish Particles, & Galaxy Starfield Stage */}
      <div
        className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        aria-label="3D 圣诞树互动舞台"
      >
        <ChristmasTreeCanvas
          tier={effectiveTier}
          wishText={activeWishText}
          wishRevealed={stage === "wish"}
          auroraOpen={stage === "aurora"}
          galaxyOpen={stage === "galaxy"}
          indexSwipeImpulseRef={indexSwipeImpulseRef}
          keyboardYawVelRef={keyboardYawVelRef}
          resetSignal={resetSignal}
          starKindleSignal={starKindleSignal}
          onStarClick={openAurora}
          onFpsSample={handleFpsSample}
        />
      </div>

      {/* Subtle golden starlight fingertip dot ONLY while gesture camera is active and pointing/pinching */}
      {(stage === "tree" || stage === "galaxy") && indexTip && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-100 shadow-[0_0_16px_4px_rgba(255,224,140,0.85)] transition-transform duration-75"
          style={{
            left: `${Math.round(indexTip.x * 1000) / 10}%`,
            top: `${Math.round(indexTip.y * 1000) / 10}%`,
          }}
        />
      )}

      {/* Restrained, diffused warm candlelight mist breath exhaling gently from the star */}
      {starFlareKey > 0 && (
        <div
          key={starFlareKey}
          aria-hidden="true"
          className="star-candle-exhale pointer-events-none fixed top-[15%] left-1/2 z-40 h-[56vmax] w-[56vmax] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgba(255,236,184,0.65) 0%, rgba(246,196,108,0.28) 38%, rgba(235,168,72,0) 70%)",
          }}
        />
      )}

      {/* Stage 2: Bottom-Up Warm-Gold Aurora & Snow-Night Mist Glass Wish Input */}
      <WarmAuroraWishScreen
        visible={stage === "aurora"}
        value={wishInput}
        recipientEmail={recipientEmail}
        submitting={savingWish}
        errorText={inputError}
        onChange={(next) => {
          setWishInput(next);
          if (inputError) setInputError(null);
        }}
        onEmailChange={setRecipientEmail}
        onSubmit={handleSubmitWish}
        onBackToTree={returnToTree}
      />

      {/* Stage 4: Countless Flying Wishes Galaxy + Pinch-to-Magnify Spotlight */}
      <FlyingWishesGalaxy
        visible={stage === "galaxy"}
        userWishText={activeWishText}
        userWishId={savedWishId}
        communityWishes={communityWishes}
        pinchTrigger={pinchTrigger}
        aimPos={indexTip}
        closeFocusedSignal={closeFocusedSignal}
        onFocusedChange={(isFocused) => {
          galaxyFocusedRef.current = isFocused;
        }}
      />

      {/* Plan A: Delayed text-only snow-mist invite capsule (no emoji, disappears permanently once chosen) */}
      <div
        aria-hidden={!showGestureInvite}
        className={`fixed bottom-7 left-1/2 z-40 -translate-x-1/2 transition-all ${
          showGestureInvite
            ? "pointer-events-auto translate-y-0 opacity-100 blur-0 duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
            : "pointer-events-none translate-y-2.5 opacity-0 blur-[3px] duration-350 ease-out"
        }`}
        style={{ fontFamily: "var(--font-wish)" }}
      >
        <div className="inline-flex items-center gap-3 rounded-full border border-white/[0.13] bg-[#0a1636]/[0.36] py-1.5 pr-2 pl-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_16px_44px_rgba(2,8,28,0.42)] backdrop-blur-[18px]">
          <span className="whitespace-nowrap text-xs tracking-[0.03em] text-[#FAF5EC]/88">
            开启手势互动
          </span>
          <span className="hidden whitespace-nowrap text-[11px] text-[#E6DDD0]/50 sm:inline">
            仅本地识别
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleGestureCamera}
              className="rounded-full border border-amber-200/32 bg-amber-200/[0.14] px-3 py-1 text-xs font-medium text-amber-100 transition duration-200 hover:border-amber-200/50 hover:bg-amber-200/[0.24] active:scale-95"
            >
              开启
            </button>
            <button
              type="button"
              onClick={() => setInviteDismissed(true)}
              className="rounded-full px-2.5 py-1 text-xs text-[#E6DDD0]/62 transition duration-200 hover:bg-white/[0.08] hover:text-[#FAF5EC] active:scale-95"
            >
              暂不
            </button>
          </div>
        </div>
      </div>

      {/* Ultra-minimal frosted gesture status pill — ONLY visible when user explicitly turned on camera */}
      {showCameraHud && cameraTelemetry && (
        <div className="pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#0a1533]/65 px-3.5 py-1.5 text-[11px] text-[#F5EFE4]/85 backdrop-blur-md">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                cameraTelemetry.status === "active"
                  ? "bg-amber-200 shadow-[0_0_8px_rgba(255,222,144,0.9)]"
                  : cameraTelemetry.status === "loading"
                    ? "animate-pulse bg-sky-300"
                    : "bg-rose-300"
              }`}
            />
            <span>
              {cameraTelemetry.status === "active"
                ? cameraTelemetry.holdProgress > 0
                  ? cameraTelemetry.message
                  : stageGestureHint
                : cameraTelemetry.message}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
