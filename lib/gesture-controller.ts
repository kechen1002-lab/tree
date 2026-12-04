export type CameraGestureStatus =
  | "idle"
  | "loading"
  | "active"
  | "denied"
  | "unavailable"
  | "error";

export interface GestureTelemetry {
  status: CameraGestureStatus;
  gestureName: string | null;
  score: number;
  /** 0..1 progress towards the 300ms continuous Open_Palm or Closed_Fist threshold */
  holdProgress: number;
  /** Which gesture is currently being held */
  holdingGesture: "Open_Palm" | "Closed_Fist" | null;
  /** Latest MediaPipe inference latency in ms */
  latencyMs: number | null;
  message: string;
}

export interface PalmHoldTrackerOptions {
  targetGesture?: string;
  minScore?: number;
  stabilityMs?: number;
  cooldownMs?: number;
}

/**
 * Pure state machine for testing and running the 300ms gesture stability filter.
 */
export class PalmHoldTracker {
  private readonly targetGesture: string;
  private readonly minScore: number;
  private readonly stabilityMs: number;
  private readonly cooldownMs: number;
  private stableSince: number | null = null;
  private lastTriggeredAt = -Infinity;
  private latched = false;

  constructor(options: PalmHoldTrackerOptions = {}) {
    this.targetGesture = options.targetGesture ?? "Open_Palm";
    this.minScore = options.minScore ?? 0.6;
    this.stabilityMs = options.stabilityMs ?? 300;
    this.cooldownMs = options.cooldownMs ?? 1800;
  }

  reset() {
    this.stableSince = null;
    this.latched = false;
  }

  update(
    gestureName: string | null,
    score: number,
    nowMs: number,
  ): { triggered: boolean; holdProgress: number } {
    const matched =
      gestureName === this.targetGesture && score >= this.minScore;

    if (!matched) {
      this.stableSince = null;
      this.latched = false;
      return { triggered: false, holdProgress: 0 };
    }

    if (this.latched) {
      return { triggered: false, holdProgress: 1 };
    }

    if (nowMs - this.lastTriggeredAt < this.cooldownMs) {
      return { triggered: false, holdProgress: 0 };
    }

    if (this.stableSince === null) {
      this.stableSince = nowMs;
      return { triggered: false, holdProgress: 0 };
    }

    const elapsed = nowMs - this.stableSince;
    const holdProgress = Math.max(0, Math.min(1, elapsed / this.stabilityMs));
    if (elapsed >= this.stabilityMs) {
      this.latched = true;
      this.lastTriggeredAt = nowMs;
      return { triggered: true, holdProgress: 1 };
    }

    return { triggered: false, holdProgress };
  }
}

const MEDIAPIPE_BUNDLE_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs";
const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm";
const GESTURE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";

type MediaPipeGestureResult = {
  gestures?: Array<Array<{ categoryName: string; score: number }>>;
};

type MediaPipeRecognizer = {
  recognizeForVideo: (
    video: HTMLVideoElement,
    timestampMs: number,
  ) => MediaPipeGestureResult;
  close?: () => void;
};

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    callback: (now: number, metadata: { mediaTime: number }) => void,
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export interface GestureControllerCallbacks {
  onTelemetry: (telemetry: GestureTelemetry) => void;
  onOpenPalmTriggered: () => void;
  onClosedFistTriggered?: () => void;
}

/**
 * On-device MediaPipe gesture recognizer (Open_Palm -> bloom nebula/wish, Closed_Fist -> reform tree).
 * - Requests camera permission ONLY when start() is called explicitly
 * - Requests video ONLY (audio: false)
 * - Runs inference only on new video frames via requestVideoFrameCallback (throttled ~16Hz)
 * - Never uploads video frames
 */
export class OpenPalmGestureController {
  private stream: MediaStream | null = null;
  private recognizer: MediaPipeRecognizer | null = null;
  private video: VideoWithFrameCallback | null = null;
  private palmTracker = new PalmHoldTracker({
    targetGesture: "Open_Palm",
    minScore: 0.6,
    stabilityMs: 300,
    cooldownMs: 1600,
  });
  private fistTracker = new PalmHoldTracker({
    targetGesture: "Closed_Fist",
    minScore: 0.62,
    stabilityMs: 300,
    cooldownMs: 1600,
  });
  private running = false;
  private vfcId: number | null = null;
  private rafId: number | null = null;
  private lastInferAt = 0;
  private lastVideoTime = -1;
  private callbacks: GestureControllerCallbacks;

  constructor(callbacks: GestureControllerCallbacks) {
    this.callbacks = callbacks;
  }

  async start(videoElement: HTMLVideoElement): Promise<boolean> {
    this.stop();
    this.video = videoElement as VideoWithFrameCallback;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      this.emit({
        status: "unavailable",
        gestureName: null,
        score: 0,
        holdProgress: 0,
        holdingGesture: null,
        latencyMs: null,
        message: "当前浏览器不支持摄像头访问，可直接点击按钮展开星云与心愿。",
      });
      return false;
    }

    this.emit({
      status: "loading",
      gestureName: null,
      score: 0,
      holdProgress: 0,
      holdingGesture: null,
      latencyMs: null,
      message: "正在请求摄像头权限并加载本地手势模型…",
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
        gestureName: null,
        score: 0,
        holdProgress: 0,
        holdingGesture: null,
        latencyMs: null,
        message: denied
          ? "未获得摄像头权限；你仍可随时保存愿望并点击按钮触发星云与心愿。"
          : "未检测到可用摄像头；你仍可保存愿望并点击按钮互动。",
      });
      return false;
    }

    try {
      this.video.srcObject = this.stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();

      if (!this.recognizer) {
        const visionMod = (await import(
          /* @vite-ignore */ MEDIAPIPE_BUNDLE_URL
        )) as {
          FilesetResolver: {
            forVisionTasks: (wasmPath: string) => Promise<unknown>;
          };
          GestureRecognizer: {
            createFromOptions: (
              vision: unknown,
              options: Record<string, unknown>,
            ) => Promise<MediaPipeRecognizer>;
          };
        };

        const vision =
          await visionMod.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
        this.recognizer = await visionMod.GestureRecognizer.createFromOptions(
          vision,
          {
            baseOptions: {
              modelAssetPath: GESTURE_MODEL_URL,
              delegate: "GPU",
            },
            runningMode: "VIDEO",
            numHands: 1,
          },
        );
      }
    } catch {
      this.releaseStream();
      this.emit({
        status: "error",
        gestureName: null,
        score: 0,
        holdProgress: 0,
        holdingGesture: null,
        latencyMs: null,
        message:
          "本地手势模型加载受限（请检查网络或 WebGL 支持），可直接点按钮互动。",
      });
      return false;
    }

    this.running = true;
    this.palmTracker.reset();
    this.fistTracker.reset();
    this.lastInferAt = 0;
    this.lastVideoTime = -1;

    this.emit({
      status: "active",
      gestureName: null,
      score: 0,
      holdProgress: 0,
      holdingGesture: null,
      latencyMs: null,
      message: "本地识别已就绪（画面不上传）：张开手掌绽放星云心愿 · 握拳汇聚回圣诞树",
    });

    this.scheduleNextFrame();
    return true;
  }

  private scheduleNextFrame() {
    if (!this.running || !this.video) return;

    if (typeof this.video.requestVideoFrameCallback === "function") {
      this.vfcId = this.video.requestVideoFrameCallback((now) => {
        this.vfcId = null;
        this.processVideoFrame(now);
        this.scheduleNextFrame();
      });
    } else {
      this.rafId = requestAnimationFrame((now) => {
        this.rafId = null;
        if (this.video && this.video.currentTime !== this.lastVideoTime) {
          this.lastVideoTime = this.video.currentTime;
          this.processVideoFrame(now);
        }
        this.scheduleNextFrame();
      });
    }
  }

  private processVideoFrame(now: number) {
    if (!this.running || !this.video || !this.recognizer) return;
    if (document.hidden || this.video.readyState < 2) return;

    if (now - this.lastInferAt < 60) return;
    this.lastInferAt = now;

    const t0 = performance.now();
    let topGesture: { categoryName: string; score: number } | null = null;
    try {
      const result = this.recognizer.recognizeForVideo(this.video, now);
      topGesture = result.gestures?.[0]?.[0] ?? null;
    } catch {
      return;
    }
    const latencyMs = Math.round(performance.now() - t0);

    const gestureName = topGesture?.categoryName ?? null;
    const score = topGesture?.score ?? 0;

    const palm = this.palmTracker.update(gestureName, score, now);
    const fist = this.fistTracker.update(gestureName, score, now);

    const holdingGesture =
      palm.holdProgress > 0
        ? "Open_Palm"
        : fist.holdProgress > 0
          ? "Closed_Fist"
          : null;
    const holdProgress = Math.max(palm.holdProgress, fist.holdProgress);

    let message =
      "本地识别已就绪（画面不上传）：张开手掌绽放星云心愿 · 握拳汇聚回圣诞树";
    if (palm.triggered) {
      message = "已识别张开手掌！圣诞树正在化作漫天星云…";
    } else if (fist.triggered) {
      message = "已识别握拳！星光正在重新汇聚成圣诞树…";
    } else if (holdingGesture === "Open_Palm" && palm.holdProgress < 1) {
      message = `检测到张开手掌，保持稳定 (${Math.round(palm.holdProgress * 100)}%)…`;
    } else if (holdingGesture === "Closed_Fist" && fist.holdProgress < 1) {
      message = `检测到握拳，保持稳定汇聚成树 (${Math.round(fist.holdProgress * 100)}%)…`;
    }

    this.emit({
      status: "active",
      gestureName,
      score,
      holdProgress,
      holdingGesture,
      latencyMs,
      message,
    });

    if (palm.triggered) {
      this.callbacks.onOpenPalmTriggered();
    } else if (fist.triggered) {
      this.callbacks.onClosedFistTriggered?.();
    }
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
    this.releaseStream();
    this.emit({
      status: "idle",
      gestureName: null,
      score: 0,
      holdProgress: 0,
      holdingGesture: null,
      latencyMs: null,
      message: "点击“开启摄像头”用张开手掌触发星云心愿，画面仅本地识别绝不上传。",
    });
  }

  destroy() {
    this.stop();
    this.recognizer?.close?.();
    this.recognizer = null;
  }

  private emit(telemetry: GestureTelemetry) {
    this.callbacks.onTelemetry(telemetry);
  }
}
