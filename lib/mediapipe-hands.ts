import { PalmHoldTracker } from "./gesture-controller.ts";

export type HandStatus =
  | "idle"
  | "loading"
  | "active"
  | "denied"
  | "unavailable"
  | "error";

export interface HandLandmark {
  x: number;
  y: number;
  z: number;
}

export type HandGestureKind =
  | "Open_Palm"
  | "Closed_Fist"
  | "Index_Point"
  | "Pinch"
  | "None";

export interface HandsTelemetry {
  status: HandStatus;
  gesture: HandGestureKind;
  extendedFingers: number;
  holdProgress: number;
  holdingGesture: "Open_Palm" | "Closed_Fist" | "Pinch" | null;
  handX: number | null;
  indexTip: { x: number; y: number } | null;
  latencyMs: number | null;
  message: string;
}

export interface MediaPipeHandsCallbacks {
  onTelemetry: (telemetry: HandsTelemetry) => void;
  onOpenPalmConfirmed: () => void;
  onClosedFistConfirmed: () => void;
  onPinchConfirmed?: (pos: { x: number; y: number }) => void;
  onIndexSwipeDelta?: (dx: number) => void;
  onIndexMove?: (tip: { x: number; y: number } | null) => void;
}

/**
 * Pure landmark classifier for MediaPipe Hands (21 keypoints).
 * Recognizes:
 * - Pinch: thumb tip (4) & index tip (8) pinched closely together relative to palm size
 * - Open_Palm: 4+ fingers extended
 * - Index_Point: index extended while middle/ring/pinky are curled (used for left/right swipe rotation)
 * - Closed_Fist: <= 1 finger extended and not pinching
 */
export function classifyHandLandmarks(landmarks: HandLandmark[]): {
  gesture: HandGestureKind;
  extendedFingers: number;
  pinchRatio: number;
} {
  if (!landmarks || landmarks.length < 21) {
    return { gesture: "None", extendedFingers: 0, pinchRatio: 1 };
  }

  const wrist = landmarks[0];
  const dist2 = (a: HandLandmark, b: HandLandmark) => {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return dx * dx + dy * dy;
  };
  const dist = (a: HandLandmark, b: HandLandmark) => Math.sqrt(dist2(a, b));

  const isExtended = (tipIdx: number, pipIdx: number) =>
    dist2(landmarks[tipIdx], wrist) > dist2(landmarks[pipIdx], wrist) * 1.16;

  const indexExt = isExtended(8, 6);
  const middleExt = isExtended(12, 10);
  const ringExt = isExtended(16, 14);
  const pinkyExt = isExtended(20, 18);
  const thumbExt =
    dist2(landmarks[4], landmarks[17]) > dist2(landmarks[3], landmarks[17]) * 1.12;

  const extended =
    (indexExt ? 1 : 0) +
    (middleExt ? 1 : 0) +
    (ringExt ? 1 : 0) +
    (pinkyExt ? 1 : 0) +
    (thumbExt ? 1 : 0);

  // Palm reference length (wrist -> middle MCP) makes pinch detection scale-invariant
  const palmSize = Math.max(0.06, dist(wrist, landmarks[9]));
  const pinchDist = dist(landmarks[4], landmarks[8]);
  const pinchRatio = pinchDist / palmSize;

  // Pinch: thumb & index tips touching closely while hand isn't a tight closed fist
  const indexReachFromMcp = dist(landmarks[8], landmarks[5]);
  const isPinchPose =
    pinchRatio < 0.35 &&
    (middleExt || ringExt || pinkyExt || indexReachFromMcp > palmSize * 0.44);

  if (isPinchPose) {
    return { gesture: "Pinch", extendedFingers: extended, pinchRatio };
  }
  if (extended >= 4) {
    return { gesture: "Open_Palm", extendedFingers: extended, pinchRatio };
  }
  if (indexExt && !middleExt && !ringExt && !pinkyExt) {
    return { gesture: "Index_Point", extendedFingers: extended, pinchRatio };
  }
  if (extended <= 1) {
    return { gesture: "Closed_Fist", extendedFingers: extended, pinchRatio };
  }
  return { gesture: "None", extendedFingers: extended, pinchRatio };
}

const MEDIAPIPE_HANDS_CDN_BASE =
  "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240";

type MediaPipeHandsInstance = {
  setOptions: (options: Record<string, unknown>) => void;
  onResults: (
    cb: (results: { multiHandLandmarks?: HandLandmark[][] }) => void,
  ) => void;
  send: (input: { image: HTMLVideoElement }) => Promise<void>;
  close?: () => Promise<void> | void;
};

type WindowWithHands = Window & {
  Hands?: new (config: {
    locateFile: (file: string) => string;
  }) => MediaPipeHandsInstance;
};

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    callback: (now: number, metadata: { mediaTime: number }) => void,
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

function loadMediaPipeHandsScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser environment required"));
  }
  if ((window as WindowWithHands).Hands) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-mediapipe-hands="cdn"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("CDN load failed")), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.src = `${MEDIAPIPE_HANDS_CDN_BASE}/hands.js`;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.dataset.mediapipeHands = "cdn";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load MediaPipe Hands CDN"));
    document.head.appendChild(script);
  });
}

/**
 * MediaPipe Hands (CDN) on-device controller.
 * - Requests camera permission ONLY after explicit user click
 * - Video only (audio: false), never uploads video frames
 * - Uses requestVideoFrameCallback throttled (~16Hz) so the 60fps R3F scene stays smooth
 * - Requires 300ms continuous Open_Palm or Closed_Fist hold to prevent false triggers
 */
export class MediaPipeHandsController {
  private stream: MediaStream | null = null;
  private hands: MediaPipeHandsInstance | null = null;
  private video: VideoWithFrameCallback | null = null;
  private running = false;
  private sending = false;
  private vfcId: number | null = null;
  private rafId: number | null = null;
  private lastSendAt = 0;
  private lastVideoTime = -1;
  private inferStartedAt = 0;

  private palmTracker = new PalmHoldTracker({
    targetGesture: "Open_Palm",
    minScore: 0.9,
    stabilityMs: 280,
    cooldownMs: 1400,
  });
  private fistTracker = new PalmHoldTracker({
    targetGesture: "Closed_Fist",
    minScore: 0.9,
    stabilityMs: 280,
    cooldownMs: 1400,
  });
  private pinchTracker = new PalmHoldTracker({
    targetGesture: "Pinch",
    minScore: 0.9,
    stabilityMs: 200,
    cooldownMs: 1100,
  });
  private prevIndexX: number | null = null;

  private callbacks: MediaPipeHandsCallbacks;

  constructor(callbacks: MediaPipeHandsCallbacks) {
    this.callbacks = callbacks;
  }

  async start(videoEl: HTMLVideoElement): Promise<boolean> {
    this.stop();
    this.video = videoEl as VideoWithFrameCallback;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      this.emit({
        status: "unavailable",
        gesture: "None",
        extendedFingers: 0,
        holdProgress: 0,
        holdingGesture: null,
        handX: null,
        indexTip: null,
        latencyMs: null,
        message: "当前浏览器不支持摄像头，可使用鼠标点击星星或空格键互动。",
      });
      return false;
    }

    this.emit({
      status: "loading",
      gesture: "None",
      extendedFingers: 0,
      holdProgress: 0,
      holdingGesture: null,
      handX: null,
      indexTip: null,
      latencyMs: null,
      message: "正在请求摄像头权限并加载 MediaPipe Hands（CDN）…",
    });

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      const denied =
        name === "NotAllowedError" || name === "PermissionDeniedError";
      this.emit({
        status: denied ? "denied" : "unavailable",
        gesture: "None",
        extendedFingers: 0,
        holdProgress: 0,
        holdingGesture: null,
        handX: null,
        indexTip: null,
        latencyMs: null,
        message: denied
          ? "未获得摄像头权限；可直接点击树顶星星或按空格键互动。"
          : "未检测到可用摄像头；可直接点击树顶星星或按空格键互动。",
      });
      return false;
    }

    try {
      this.video.srcObject = this.stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();

      await loadMediaPipeHandsScript();
      const HandsCtor = (window as WindowWithHands).Hands;
      if (!HandsCtor) {
        throw new Error("MediaPipe Hands global unavailable");
      }

      if (!this.hands) {
        const hands = new HandsCtor({
          locateFile: (file: string) => `${MEDIAPIPE_HANDS_CDN_BASE}/${file}`,
        });
        hands.setOptions({
          maxNumHands: 1,
          modelComplexity: 0, // fast on-device inference for smooth 60fps 3D scene
          minDetectionConfidence: 0.65,
          minTrackingConfidence: 0.6,
        });
        hands.onResults((results) => this.handleResults(results));
        this.hands = hands;
      }
    } catch {
      this.releaseStream();
      this.emit({
        status: "error",
        gesture: "None",
        extendedFingers: 0,
        holdProgress: 0,
        holdingGesture: null,
        handX: null,
        indexTip: null,
        latencyMs: null,
        message:
          "MediaPipe Hands 模型加载受限（请检查网络），可直接点击树顶星星或按空格键互动。",
      });
      return false;
    }

    this.running = true;
    this.sending = false;
    this.palmTracker.reset();
    this.fistTracker.reset();
    this.pinchTracker.reset();
    this.prevIndexX = null;
    this.lastSendAt = 0;
    this.lastVideoTime = -1;

    this.emit({
      status: "active",
      gesture: "None",
      extendedFingers: 0,
      holdProgress: 0,
      holdingGesture: null,
      handX: null,
      indexTip: null,
      latencyMs: null,
      message:
        "手势已开启：食指左右滑转树 · 张手许愿 · 握拳万千心愿 · 捏合放大查看",
    });

    this.scheduleNextFrame();
    return true;
  }

  private scheduleNextFrame() {
    if (!this.running || !this.video) return;

    if (typeof this.video.requestVideoFrameCallback === "function") {
      this.vfcId = this.video.requestVideoFrameCallback((now) => {
        this.vfcId = null;
        void this.maybeInfer(now);
        this.scheduleNextFrame();
      });
    } else {
      this.rafId = requestAnimationFrame((now) => {
        this.rafId = null;
        if (this.video && this.video.currentTime !== this.lastVideoTime) {
          this.lastVideoTime = this.video.currentTime;
          void this.maybeInfer(now);
        }
        this.scheduleNextFrame();
      });
    }
  }

  private async maybeInfer(now: number) {
    if (!this.running || !this.video || !this.hands || this.sending) return;
    if (document.hidden || this.video.readyState < 2) return;
    if (now - this.lastSendAt < 65) return;

    this.lastSendAt = now;
    this.sending = true;
    this.inferStartedAt = performance.now();
    try {
      await this.hands.send({ image: this.video });
    } catch {
      // ignore transient video frame errors
    } finally {
      this.sending = false;
    }
  }

  private handleResults(results: { multiHandLandmarks?: HandLandmark[][] }) {
    if (!this.running) return;
    const now = performance.now();
    const latencyMs = Math.round(now - this.inferStartedAt);
    const landmarks = results.multiHandLandmarks?.[0];

    if (!landmarks) {
      this.palmTracker.update(null, 0, now);
      this.fistTracker.update(null, 0, now);
      this.pinchTracker.update(null, 0, now);
      this.prevIndexX = null;
      this.callbacks.onIndexMove?.(null);
      this.emit({
        status: "active",
        gesture: "None",
        extendedFingers: 0,
        holdProgress: 0,
        holdingGesture: null,
        handX: null,
        indexTip: null,
        latencyMs,
        message:
          "手势已开启：食指左右滑转树 · 张手许愿 · 握拳万千心愿 · 捏合放大查看",
      });
      return;
    }

    const { gesture, extendedFingers } = classifyHandLandmarks(landmarks);
    const handX = 1 - landmarks[9].x; // mirrored palm center (0..1)
    const mirroredIndexX = 1 - landmarks[8].x;
    const mirroredIndexY = landmarks[8].y;
    const pinchPos = {
      x: 1 - (landmarks[4].x + landmarks[8].x) * 0.5,
      y: (landmarks[4].y + landmarks[8].y) * 0.5,
    };

    // Index finger left/right swipe tracking (only active while pointing with index finger!)
    if (gesture === "Index_Point") {
      if (this.prevIndexX !== null) {
        const dx = mirroredIndexX - this.prevIndexX;
        if (Math.abs(dx) > 0.0022 && Math.abs(dx) < 0.28) {
          this.callbacks.onIndexSwipeDelta?.(dx);
        }
      }
      this.prevIndexX = mirroredIndexX;
      this.callbacks.onIndexMove?.({ x: mirroredIndexX, y: mirroredIndexY });
    } else if (gesture === "Pinch") {
      this.prevIndexX = null;
      this.callbacks.onIndexMove?.(pinchPos);
    } else {
      this.prevIndexX = null;
      this.callbacks.onIndexMove?.(null);
    }

    const score = gesture === "None" ? 0 : 1;
    const palm = this.palmTracker.update(gesture, score, now);
    const fist = this.fistTracker.update(gesture, score, now);
    const pinch = this.pinchTracker.update(gesture, score, now);

    const holdingGesture =
      pinch.holdProgress > 0
        ? "Pinch"
        : palm.holdProgress > 0
          ? "Open_Palm"
          : fist.holdProgress > 0
            ? "Closed_Fist"
            : null;
    const holdProgress = Math.max(
      palm.holdProgress,
      fist.holdProgress,
      pinch.holdProgress,
    );

    let message =
      "手势已开启：食指左右滑转树 · 张手许愿 · 握拳万千心愿 · 捏合放大查看";
    if (gesture === "Index_Point") {
      message = "食指左右滑动 · 旋转圣诞树";
    } else if (pinch.triggered) {
      message = "识别到食指拇指相捏 · 放大心愿";
    } else if (palm.triggered) {
      message = "识别到张开手掌 · 唤醒许愿界面";
    } else if (fist.triggered) {
      message = "识别到握拳 · 万千心愿纷飞";
    } else if (holdingGesture === "Pinch" && pinch.holdProgress < 1) {
      message = `食指拇指相捏 (${Math.round(pinch.holdProgress * 100)}%)…`;
    } else if (holdingGesture === "Open_Palm" && palm.holdProgress < 1) {
      message = `张开手掌 (${Math.round(palm.holdProgress * 100)}%)…`;
    } else if (holdingGesture === "Closed_Fist" && fist.holdProgress < 1) {
      message = `握拳 (${Math.round(fist.holdProgress * 100)}%)…`;
    }

    const pointerTip =
      gesture === "Index_Point"
        ? { x: mirroredIndexX, y: mirroredIndexY }
        : gesture === "Pinch"
          ? pinchPos
          : null;

    this.emit({
      status: "active",
      gesture,
      extendedFingers,
      holdProgress,
      holdingGesture,
      handX,
      indexTip: pointerTip,
      latencyMs,
      message,
    });

    if (pinch.triggered) this.callbacks.onPinchConfirmed?.(pinchPos);
    else if (palm.triggered) this.callbacks.onOpenPalmConfirmed();
    else if (fist.triggered) this.callbacks.onClosedFistConfirmed();
  }

  private releaseStream() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
    }
  }

  stop() {
    this.running = false;
    this.sending = false;
    if (this.vfcId !== null && this.video?.cancelVideoFrameCallback) {
      this.video.cancelVideoFrameCallback(this.vfcId);
      this.vfcId = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.palmTracker.reset();
    this.fistTracker.reset();
    this.pinchTracker.reset();
    this.prevIndexX = null;
    this.callbacks.onIndexMove?.(null);
    this.releaseStream();
    this.emit({
      status: "idle",
      gesture: "None",
      extendedFingers: 0,
      holdProgress: 0,
      holdingGesture: null,
      handX: null,
      indexTip: null,
      latencyMs: null,
      message: "按 C 键开启手势，或直接点击树顶星星。",
    });
  }

  destroy() {
    this.stop();
    try {
      void this.hands?.close?.();
    } catch {
      // ignore
    }
    this.hands = null;
  }

  private emit(t: HandsTelemetry) {
    this.callbacks.onTelemetry(t);
  }
}
