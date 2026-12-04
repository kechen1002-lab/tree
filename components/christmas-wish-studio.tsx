"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, RotateCcw, Square, Video, X } from "lucide-react";
import { detectInitialPerformanceTier } from "../lib/ascii-scene";
import type { PublicWishItem } from "../lib/blessing-cards";
import type { QualityTier } from "../lib/douyin-tree-geometry";
import {
  MediaPipeHandsController,
  type HandsTelemetry,
} from "../lib/mediapipe-hands";
import {
  RECORDING_MAX_SECONDS,
  startCanvasVideoRecording,
  type CanvasRecorderSession,
  type RecordedVideoResult,
  type VideoAspectRatio,
} from "../lib/video-recorder";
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
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const recorderSessionRef = useRef<CanvasRecorderSession | null>(null);
  const recordingStartTimerRef = useRef<number>(0);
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

  // Responsive video recording state (PC: 16:9, Mobile: 9:16)
  const [recordRatio, setRecordRatio] = useState<VideoAspectRatio>("16:9");
  const [isRecording, setIsRecording] = useState(false);
  const [recordingRemainingSec, setRecordingRemainingSec] = useState(RECORDING_MAX_SECONDS);
  const [recordedVideo, setRecordedVideo] = useState<RecordedVideoResult | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [savingVideo, setSavingVideo] = useState(false);

  useEffect(() => {
    const syncRatio = () => {
      const mobileOrPortrait =
        window.innerWidth < 900 || window.innerHeight > window.innerWidth;
      setRecordRatio(mobileOrPortrait ? "9:16" : "16:9");
    };
    syncRatio();
    window.addEventListener("resize", syncRatio);
    return () => window.removeEventListener("resize", syncRatio);
  }, []);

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
      if (recordingStartTimerRef.current) {
        window.clearTimeout(recordingStartTimerRef.current);
        recordingStartTimerRef.current = 0;
      }
      recorderSessionRef.current?.cancel();
      recorderSessionRef.current = null;
      handsControllerRef.current?.destroy();
      handsControllerRef.current = null;
      cameraActiveRef.current = false;
    };
  }, []);

  useEffect(() => {
    const urlToRevoke = recordedVideo?.url;
    return () => {
      if (urlToRevoke) {
        URL.revokeObjectURL(urlToRevoke);
      }
    };
  }, [recordedVideo]);

  const handleCanvasReady = useCallback((canvas: HTMLCanvasElement) => {
    canvasElRef.current = canvas;
  }, []);

  const stopVideoRecording = useCallback(() => {
    if (recordingStartTimerRef.current) {
      window.clearTimeout(recordingStartTimerRef.current);
      recordingStartTimerRef.current = 0;
    }
    if (!recorderSessionRef.current) {
      setIsRecording(false);
      setRecordingRemainingSec(RECORDING_MAX_SECONDS);
      return;
    }
    recorderSessionRef.current.stop();
  }, []);

  const cancelVideoRecording = useCallback(() => {
    if (recordingStartTimerRef.current) {
      window.clearTimeout(recordingStartTimerRef.current);
      recordingStartTimerRef.current = 0;
    }
    recorderSessionRef.current?.cancel();
    recorderSessionRef.current = null;
    setIsRecording(false);
    setRecordingRemainingSec(RECORDING_MAX_SECONDS);
  }, []);

  const startVideoRecording = useCallback(() => {
    if (isRecording) return;
    const canvas = canvasElRef.current;
    if (!canvas) {
      setRecordError("3D 画布仍在初始化，请稍后再试。");
      return;
    }

    setRecordError(null);
    setRecordedVideo(null);
    setInviteDismissed(true);
    setIsRecording(true);
    setRecordingRemainingSec(RECORDING_MAX_SECONDS);

    // Wait briefly so the 16:9 viewport layout & R3F camera resize settle cleanly before frame 1
    recordingStartTimerRef.current = window.setTimeout(() => {
      recordingStartTimerRef.current = 0;
      const liveCanvas = canvasElRef.current;
      if (!liveCanvas) {
        setIsRecording(false);
        return;
      }
      try {
        const session = startCanvasVideoRecording({
          sourceCanvas: liveCanvas,
          ratio: recordRatio,
          durationSec: RECORDING_MAX_SECONDS,
          fps: 30,
          onTick: (_elapsed, remaining) => {
            setRecordingRemainingSec(Math.ceil(remaining));
          },
        });
        recorderSessionRef.current = session;
        void session.done
          .then((result) => {
            recorderSessionRef.current = null;
            setIsRecording(false);
            setRecordingRemainingSec(RECORDING_MAX_SECONDS);
            if (result) {
              setRecordedVideo(result);
            }
          })
          .catch((err: unknown) => {
            recorderSessionRef.current = null;
            setIsRecording(false);
            setRecordingRemainingSec(RECORDING_MAX_SECONDS);
            setRecordError(
              err instanceof Error ? err.message : "录制视频失败，请重试。",
            );
          });
      } catch (err: unknown) {
        recorderSessionRef.current = null;
        setIsRecording(false);
        setRecordingRemainingSec(RECORDING_MAX_SECONDS);
        setRecordError(
          err instanceof Error ? err.message : "当前浏览器不支持录制视频。",
        );
      }
    }, 180);
  }, [isRecording, recordRatio]);

  const triggerVideoDownload = useCallback((video: RecordedVideoResult) => {
    const link = document.createElement("a");
    link.href = video.url;
    link.download = video.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, []);

  const handleSaveRecordedVideo = useCallback(async () => {
    if (!recordedVideo || savingVideo) return;
    setSavingVideo(true);
    try {
      const isTouchMobile =
        typeof navigator !== "undefined" &&
        /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent);
      if (isTouchMobile && typeof navigator.share === "function") {
        const file = new File([recordedVideo.blob], recordedVideo.filename, {
          type: recordedVideo.mimeType,
        });
        if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({
              files: [file],
              title: `3D 圣诞树 ${recordedVideo.ratioLabel} 视频`,
            });
            return;
          } catch (err: unknown) {
            // User explicitly dismissed the share sheet; do not force a duplicate download
            if (err instanceof DOMException && err.name === "AbortError") {
              return;
            }
          }
        }
      }
      triggerVideoDownload(recordedVideo);
    } finally {
      setSavingVideo(false);
    }
  }, [recordedVideo, savingVideo, triggerVideoDownload]);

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
    stage === "tree" &&
    inviteReady &&
    !inviteDismissed &&
    !showCameraHud &&
    !isRecording &&
    !recordedVideo;

  const showRecordControl =
    (stage === "tree" || stage === "wish") && !recordedVideo;

  return (
    <div className="fixed inset-0 flex h-dvh w-screen items-center justify-center overflow-hidden bg-[#060b1d] text-slate-100 select-none">
      {/* Hidden local-only camera video element for MediaPipe Hands (off by default; press C to toggle) */}
      <video ref={videoRef} playsInline muted className="hidden" />

      {/* Fullscreen Pure 3D Christmas Tree Stage (switches to exact 16:9 on PC / 9:16 on mobile while recording) */}
      <div
        className={
          isRecording
            ? recordRatio === "9:16"
              ? "relative aspect-[9/16] h-full max-w-full max-h-[calc(100vw*16/9)] cursor-grab overflow-hidden ring-1 ring-amber-200/35 active:cursor-grabbing"
              : "relative aspect-video w-full max-h-full max-w-[calc(100dvh*16/9)] cursor-grab overflow-hidden ring-1 ring-amber-200/35 active:cursor-grabbing"
            : "absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        }
        aria-label="3D 圣诞树互动舞台"
      >
        <ChristmasTreeCanvas
          tier={effectiveTier}
          wishText={activeWishText}
          wishRevealed={stage === "wish"}
          auroraOpen={stage === "aurora"}
          galaxyOpen={stage === "galaxy"}
          recordingMode={isRecording}
          indexSwipeImpulseRef={indexSwipeImpulseRef}
          keyboardYawVelRef={keyboardYawVelRef}
          resetSignal={resetSignal}
          starKindleSignal={starKindleSignal}
          onStarClick={openAurora}
          onCanvasReady={handleCanvasReady}
          onFpsSample={handleFpsSample}
        />
      </div>

      {/* Top-right restrained 16:9 video recording pill */}
      {showRecordControl && (
        <div
          className="fixed top-4 right-4 z-40 flex flex-col items-end gap-2 sm:top-5 sm:right-5"
          style={{ fontFamily: "var(--font-wish)" }}
        >
          {!isRecording ? (
            <button
              type="button"
              onClick={startVideoRecording}
              className="inline-flex items-center gap-2 rounded-full border border-white/[0.14] bg-[#0a1636]/[0.42] px-3.5 py-2 text-xs font-medium tracking-[0.03em] text-[#FAF5EC]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_12px_32px_rgba(2,8,28,0.42)] backdrop-blur-[16px] transition duration-200 hover:border-amber-200/45 hover:bg-[#10204c]/[0.58] hover:text-amber-100 active:scale-95"
            >
              <Video className="h-3.5 w-3.5 text-amber-200/90" />
              <span>保存 {recordRatio} 视频</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-200/35 bg-[#0a1636]/[0.72] py-1.5 pr-2 pl-3.5 text-xs text-[#FAF5EC] shadow-[0_12px_36px_rgba(2,8,28,0.55)] backdrop-blur-[16px]">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.95)]" />
              <span className="tabular-nums">
                {recordRatio} 录制中 · {String(recordingRemainingSec).padStart(2, "0")}s
              </span>
              <button
                type="button"
                onClick={stopVideoRecording}
                className="inline-flex items-center gap-1 rounded-full border border-amber-200/35 bg-amber-200/[0.16] px-2.5 py-1 text-[11px] font-medium text-amber-100 transition hover:bg-amber-200/[0.28]"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>完成</span>
              </button>
              <button
                type="button"
                onClick={cancelVideoRecording}
                aria-label="取消录制"
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[#E6DDD0]/70 transition hover:bg-white/[0.1] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {recordError && (
            <div className="flex max-w-[280px] items-center gap-2 rounded-2xl border border-rose-300/30 bg-[#1a0d1e]/80 px-3 py-2 text-[11px] leading-relaxed text-rose-100 backdrop-blur-md">
              <span>{recordError}</span>
              <button
                type="button"
                onClick={() => setRecordError(null)}
                aria-label="关闭提示"
                className="shrink-0 text-rose-200/75 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* 16:9 Recorded Video Preview & Save Overlay */}
      {recordedVideo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#03081a]/72 px-4 backdrop-blur-md"
          style={{ fontFamily: "var(--font-wish)" }}
          onClick={() => setRecordedVideo(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-[min(94vw,640px)] overflow-hidden rounded-[26px] border border-amber-200/28 bg-[#0b1736]/[0.86] p-5 shadow-[inset_0_1px_0_rgba(255,250,238,0.2),0_32px_90px_rgba(0,0,0,0.62)] backdrop-blur-2xl sm:p-6"
          >
            <div className="mb-3.5 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-medium tracking-[0.04em] text-[#FFFBF2]">
                  {recordedVideo.ratioLabel} 圣诞树视频已生成
                </h2>
                <p
                  style={{ fontFamily: "var(--font-meta)" }}
                  className="mt-0.5 text-[11px] tracking-[0.06em] text-[#E6DDD0]/68 tabular-nums"
                >
                  {recordedVideo.width}×{recordedVideo.height} · {recordedVideo.label} ·{" "}
                  {recordedVideo.durationSec}s
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecordedVideo(null)}
                aria-label="关闭视频预览"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.06] text-[#EFE7D8]/75 transition hover:border-amber-200/35 hover:bg-white/[0.14] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex justify-center overflow-hidden rounded-2xl border border-white/[0.12] bg-[#040814]">
              <video
                src={recordedVideo.url}
                playsInline
                autoPlay
                loop
                muted
                controls
                className={
                  recordedVideo.ratioLabel === "9:16"
                    ? "block aspect-[9/16] max-h-[56dvh] w-auto bg-[#060b1d] object-contain"
                    : "block aspect-video w-full bg-[#060b1d] object-contain"
                }
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={startVideoRecording}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/[0.14] bg-white/[0.06] px-4 text-xs font-medium text-[#FAF5EC]/88 transition hover:border-amber-200/35 hover:bg-white/[0.12]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重新录制</span>
              </button>
              <button
                type="button"
                onClick={() => triggerVideoDownload(recordedVideo)}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-amber-200/28 bg-amber-200/[0.10] px-4 text-xs font-medium text-amber-100 transition hover:border-amber-200/50 hover:bg-amber-200/[0.20] sm:hidden"
              >
                <Download className="h-3.5 w-3.5" />
                <span>下载文件</span>
              </button>
              <button
                type="button"
                disabled={savingVideo}
                onClick={() => void handleSaveRecordedVideo()}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-amber-200/50 bg-gradient-to-br from-[#f6dda0] to-[#d4ab5a] px-5 text-xs font-semibold text-[#081229] shadow-[0_8px_24px_rgba(246,204,116,0.28)] transition hover:brightness-105 active:scale-95 disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{savingVideo ? "准备保存…" : "保存视频"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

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
