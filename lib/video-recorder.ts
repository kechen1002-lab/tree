export interface VideoFormatChoice {
  mimeType: string;
  extension: "mp4" | "webm";
  label: "MP4" | "WebM";
}

export interface CoverCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export type VideoAspectRatio = "16:9" | "9:16";

export interface RecordedVideoResult {
  blob: Blob;
  url: string;
  filename: string;
  mimeType: string;
  extension: "mp4" | "webm";
  label: "MP4" | "WebM";
  ratioLabel: VideoAspectRatio;
  width: number;
  height: number;
  durationSec: number;
}

export const RECORDING_MAX_SECONDS = 10;

const MIME_CANDIDATES: ReadonlyArray<VideoFormatChoice> = [
  { mimeType: "video/mp4;codecs=avc1.42E01E", extension: "mp4", label: "MP4" },
  { mimeType: "video/mp4;codecs=avc1.4D401E", extension: "mp4", label: "MP4" },
  { mimeType: "video/mp4;codecs=h264", extension: "mp4", label: "MP4" },
  { mimeType: "video/mp4", extension: "mp4", label: "MP4" },
  { mimeType: "video/webm;codecs=vp9", extension: "webm", label: "WebM" },
  { mimeType: "video/webm;codecs=vp8", extension: "webm", label: "WebM" },
  { mimeType: "video/webm", extension: "webm", label: "WebM" },
];

export function pickSupportedVideoMimeType(
  isTypeSupported?: (mime: string) => boolean,
): VideoFormatChoice | null {
  const checker =
    isTypeSupported ??
    (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
      ? (mime: string) => MediaRecorder.isTypeSupported(mime)
      : null);

  if (!checker) return null;

  for (const candidate of MIME_CANDIDATES) {
    try {
      if (checker(candidate.mimeType)) {
        return candidate;
      }
    } catch {
      // Ignore browser-specific MIME parsing exceptions
    }
  }

  return { mimeType: "", extension: "webm", label: "WebM" };
}

export function computeVideoOutputSize(
  viewportWidth: number,
  viewportHeight = 900,
): {
  width: number;
  height: number;
  ratioLabel: VideoAspectRatio;
  videoBitsPerSecond: number;
} {
  const isPortraitOrMobile = viewportWidth < 900 || viewportHeight > viewportWidth;
  if (isPortraitOrMobile) {
    return {
      width: 720,
      height: 1280,
      ratioLabel: "9:16",
      videoBitsPerSecond: 4_500_000,
    };
  }
  return {
    width: 1920,
    height: 1080,
    ratioLabel: "16:9",
    videoBitsPerSecond: 6_000_000,
  };
}

export function computeCoverCropRect(
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
): CoverCropRect {
  if (srcWidth <= 0 || srcHeight <= 0 || dstWidth <= 0 || dstHeight <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(1, srcWidth), sh: Math.max(1, srcHeight) };
  }

  const srcAspect = srcWidth / srcHeight;
  const dstAspect = dstWidth / dstHeight;

  if (Math.abs(srcAspect - dstAspect) < 0.002) {
    return { sx: 0, sy: 0, sw: srcWidth, sh: srcHeight };
  }

  if (srcAspect > dstAspect) {
    // Source is wider than 16:9 -> crop left & right symmetrically
    const sw = srcHeight * dstAspect;
    return {
      sx: (srcWidth - sw) / 2,
      sy: 0,
      sw,
      sh: srcHeight,
    };
  }

  // Source is taller than 16:9 -> crop top & bottom symmetrically
  const sh = srcWidth / dstAspect;
  return {
    sx: 0,
    sy: (srcHeight - sh) / 2,
    sw: srcWidth,
    sh,
  };
}

export interface CanvasRecorderSession {
  stop: () => void;
  cancel: () => void;
  done: Promise<RecordedVideoResult | null>;
}

export function startCanvasVideoRecording(options: {
  sourceCanvas: HTMLCanvasElement;
  ratio?: VideoAspectRatio;
  durationSec?: number;
  fps?: number;
  onTick?: (elapsedSec: number, remainingSec: number) => void;
}): CanvasRecorderSession {
  const {
    sourceCanvas,
    ratio,
    durationSec = RECORDING_MAX_SECONDS,
    fps = 30,
    onTick,
  } = options;

  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") {
    throw new Error("当前浏览器不支持网页录制视频，请改用 Safari 或 Chrome 打开。");
  }

  const format = pickSupportedVideoMimeType();
  if (!format) {
    throw new Error("当前浏览器不支持视频编码，请改用 Safari 或 Chrome 打开。");
  }

  const output =
    ratio === "9:16"
      ? { width: 720, height: 1280, ratioLabel: "9:16" as const, videoBitsPerSecond: 4_500_000 }
      : ratio === "16:9"
        ? { width: 1920, height: 1080, ratioLabel: "16:9" as const, videoBitsPerSecond: 6_000_000 }
        : computeVideoOutputSize(window.innerWidth, window.innerHeight);
  const { width, height, ratioLabel, videoBitsPerSecond } = output;
  const outCanvas = document.createElement("canvas");
  outCanvas.width = width;
  outCanvas.height = height;
  const ctx = outCanvas.getContext("2d", { alpha: false });
  if (!ctx) {
    throw new Error("无法创建视频画布，请刷新页面后重试。");
  }

  const drawFrame = () => {
    ctx.fillStyle = "#060b1d";
    ctx.fillRect(0, 0, width, height);
    if (sourceCanvas.width > 0 && sourceCanvas.height > 0) {
      const { sx, sy, sw, sh } = computeCoverCropRect(
        sourceCanvas.width,
        sourceCanvas.height,
        width,
        height,
      );
      ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, width, height);
    }
  };

  // Paint the first 16:9 frame synchronously before captureStream starts
  drawFrame();

  if (typeof outCanvas.captureStream !== "function") {
    throw new Error("当前浏览器不支持画布视频流，请改用 Safari 或 Chrome 打开。");
  }

  const stream = outCanvas.captureStream(fps);
  const recorderOptions: MediaRecorderOptions = { videoBitsPerSecond };
  if (format.mimeType) {
    recorderOptions.mimeType = format.mimeType;
  }

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, recorderOptions);
  } catch {
    recorder = new MediaRecorder(stream);
  }

  const chunks: BlobPart[] = [];
  let rafId = 0;
  let cancelled = false;
  let stopped = false;
  const startedAt = performance.now();

  const cleanup = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    for (const track of stream.getTracks()) {
      track.stop();
    }
  };

  const stopRecorder = () => {
    if (stopped) return;
    stopped = true;
    if (recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Ignore double-stop errors
      }
    }
  };

  const pump = () => {
    if (stopped || cancelled) return;
    drawFrame();
    const elapsedSec = (performance.now() - startedAt) / 1000;
    const remainingSec = Math.max(0, durationSec - elapsedSec);
    onTick?.(elapsedSec, remainingSec);
    if (elapsedSec >= durationSec) {
      stopRecorder();
      return;
    }
    rafId = requestAnimationFrame(pump);
  };

  const done = new Promise<RecordedVideoResult | null>((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onerror = () => {
      cleanup();
      reject(new Error("录制视频时遇到错误，请重试。"));
    };

    recorder.onstop = () => {
      cleanup();
      if (cancelled) {
        resolve(null);
        return;
      }
      const actualMime = recorder.mimeType || format.mimeType || "video/webm";
      const isMp4 = actualMime.toLowerCase().includes("mp4");
      const extension: "mp4" | "webm" = isMp4 ? "mp4" : "webm";
      const label: "MP4" | "WebM" = isMp4 ? "MP4" : "WebM";
      const blob = new Blob(chunks, { type: actualMime });
      if (blob.size === 0) {
        reject(new Error("录制的视频为空，请确保页面在前台后再试。"));
        return;
      }
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 10);
      const ratioSlug = ratioLabel === "9:16" ? "9x16" : "16x9";
      const actualDuration = Math.max(
        1,
        Math.min(durationSec, Math.round((performance.now() - startedAt) / 100) / 10),
      );
      resolve({
        blob,
        url,
        filename: `christmas-tree-${ratioSlug}-${stamp}.${extension}`,
        mimeType: actualMime,
        extension,
        label,
        ratioLabel,
        width,
        height,
        durationSec: actualDuration,
      });
    };
  });

  recorder.start(250);
  rafId = requestAnimationFrame(pump);

  return {
    stop: stopRecorder,
    cancel: () => {
      cancelled = true;
      stopRecorder();
    },
    done,
  };
}
