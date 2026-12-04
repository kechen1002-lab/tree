import test from "node:test";
import assert from "node:assert/strict";
import {
  WISH_MAX_LENGTH,
  countWishChars,
  escapeCsvCell,
  normalizeWish,
  validateWish,
  wrapWishLines,
} from "../lib/wish-rules.ts";
import { PalmHoldTracker } from "../lib/gesture-controller.ts";
import { classifyHandLandmarks } from "../lib/mediapipe-hands.ts";
import { crownRadius, buildPineSprays } from "../lib/douyin-tree-geometry.ts";
import {
  CURATED_BLESSING_CARDS,
  buildCommunityWishCard,
  buildGalaxyWishCards,
} from "../lib/blessing-cards.ts";
import {
  computeCoverCropRect,
  computeVideoOutputSize,
  pickSupportedVideoMimeType,
} from "../lib/video-recorder.ts";

test("wish validation enforces single sentence, trims whitespace, and caps at 40 chars", () => {
  assert.equal(WISH_MAX_LENGTH, 40);
  assert.equal(validateWish("   \n\t  ").ok, false);

  const normalized = normalizeWish("  愿 2026\n平安喜乐\tMerry Christmas!  ");
  assert.equal(normalized, "愿 2026 平安喜乐 Merry Christmas!");

  const ok = validateWish("愿新年平安顺遂，Merry Christmas 2026!");
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.charLength, countWishChars(ok.content));
    assert.ok(ok.charLength <= 40);
  }

  const exact40 = "愿".repeat(40);
  assert.equal(validateWish(exact40).ok, true);

  const over40 = "愿".repeat(41);
  const fail = validateWish(over40);
  assert.equal(fail.ok, false);
  if (!fail.ok) {
    assert.equal(fail.code, "TOO_LONG");
  }
});

test("wrapWishLines wraps long mixed Chinese and English sentences cleanly", () => {
  const measure = (s) =>
    Array.from(s).reduce((acc, ch) => acc + (/[\u4e00-\u9fff]/.test(ch) ? 20 : 11), 0);
  const text = "愿 2026 年的每一天都温暖自由，Merry Christmas and Happy New Year!";
  const lines = wrapWishLines(text, 180, measure, 5);
  assert.ok(lines.length >= 2 && lines.length <= 5);
  for (const line of lines) {
    assert.ok(measure(line) <= 180, `line too wide: ${line}`);
  }
});

test("escapeCsvCell quotes commas/newlines and neutralizes formula injection", () => {
  assert.equal(escapeCsvCell("hello, world"), '"hello, world"');
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
});

test("PalmHoldTracker ignores brief Open_Palm flickers and triggers only after 300ms steady hold", () => {
  const tracker = new PalmHoldTracker({
    minScore: 0.6,
    stabilityMs: 300,
    cooldownMs: 1800,
  });

  assert.equal(tracker.update("Open_Palm", 0.85, 1000).triggered, false);
  assert.equal(tracker.update("Open_Palm", 0.88, 1180).triggered, false);
  const dropped = tracker.update("None", 0.1, 1220);
  assert.equal(dropped.triggered, false);
  assert.equal(dropped.holdProgress, 0);

  assert.equal(tracker.update("Open_Palm", 0.45, 1300).triggered, false);

  assert.equal(tracker.update("Open_Palm", 0.82, 2000).triggered, false);
  const mid = tracker.update("Open_Palm", 0.85, 2150);
  assert.equal(mid.triggered, false);
  assert.ok(mid.holdProgress >= 0.45 && mid.holdProgress <= 0.55);

  const fired = tracker.update("Open_Palm", 0.9, 2310);
  assert.equal(fired.triggered, true);
  assert.equal(fired.holdProgress, 1);

  assert.equal(tracker.update("Open_Palm", 0.92, 2450).triggered, false);

  tracker.update("Closed_Fist", 0.9, 2500);
  assert.equal(tracker.update("Open_Palm", 0.9, 2600).triggered, false);
  assert.equal(tracker.update("Open_Palm", 0.9, 3000).triggered, false);

  tracker.update("None", 0.1, 4200);
  assert.equal(tracker.update("Open_Palm", 0.9, 4300).triggered, false);
  assert.equal(tracker.update("Open_Palm", 0.9, 4620).triggered, true);
});

test("classifyHandLandmarks distinguishes Open_Palm and Closed_Fist from 21 MediaPipe landmarks", () => {
  const makeHand = (extended) => {
    const pts = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    pts[0] = { x: 0.5, y: 0.85, z: 0 }; // wrist
    pts[17] = { x: 0.62, y: 0.68, z: 0 }; // pinky MCP
    pts[3] = { x: 0.42, y: 0.66, z: 0 }; // thumb IP
    pts[4] = extended ? { x: 0.25, y: 0.52, z: 0 } : { x: 0.54, y: 0.67, z: 0 };
    for (const [tip, pip, x] of [
      [8, 6, 0.42],
      [12, 10, 0.49],
      [16, 14, 0.56],
      [20, 18, 0.63],
    ]) {
      pts[pip] = { x, y: 0.58, z: 0 };
      pts[tip] = extended ? { x, y: 0.28, z: 0 } : { x, y: 0.72, z: 0 };
    }
    return pts;
  };

  const open = classifyHandLandmarks(makeHand(true));
  assert.equal(open.gesture, "Open_Palm");
  assert.equal(open.extendedFingers, 5);

  const fist = classifyHandLandmarks(makeHand(false));
  assert.equal(fist.gesture, "Closed_Fist");
  assert.equal(fist.extendedFingers, 0);

  // Index finger extended while middle/ring/pinky are curled -> Index_Point
  const indexOnly = makeHand(false);
  indexOnly[8] = { x: 0.42, y: 0.24, z: 0 };
  const pointed = classifyHandLandmarks(indexOnly);
  assert.equal(pointed.gesture, "Index_Point");

  // Thumb tip (4) and index tip (8) pinched closely while middle/ring/pinky are relaxed/extended -> Pinch
  const pinchHand = makeHand(true);
  pinchHand[4] = { x: 0.43, y: 0.42, z: 0 };
  pinchHand[8] = { x: 0.44, y: 0.43, z: 0 };
  const pinched = classifyHandLandmarks(pinchHand);
  assert.equal(pinched.gesture, "Pinch");
});

test("Douyin reference crown profile widens to 0.85 skirt and tucks cleanly inward underneath", () => {
  assert.ok(crownRadius(0) < crownRadius(0.42));
  assert.ok(crownRadius(0.85) > crownRadius(0.58));
  assert.ok(crownRadius(1.0) < crownRadius(0.85));
  const sprays = buildPineSprays(180);
  assert.equal(sprays.length, 180);
});

test("buildGalaxyWishCards merges public stored wishes, deduplicates current user wish, and pads with fallback cards", () => {
  const community = [
    { id: "w-1", content: "愿今年冬天一切顺利", createdAt: "2026-12-04T02:00:00.000Z" },
    { id: "w-2", content: "Merry Christmas to everyone!", createdAt: "2026-12-04T01:00:00.000Z" },
    { id: "w-2", content: "duplicate id should be skipped", createdAt: "2026-12-04T01:00:00.000Z" },
  ];

  const card = buildCommunityWishCard(community[1]);
  assert.equal(card.id, "w-2");
  assert.equal(card.text, "Merry Christmas to everyone!");
  assert.match(card.tag, /^\d{2}\/\d{2} · WISH$/);

  const merged = buildGalaxyWishCards({
    userWishText: "愿今年冬天一切顺利",
    userWishId: "w-1",
    communityWishes: community,
    fallbackCards: CURATED_BLESSING_CARDS,
    minCards: 10,
    maxCards: 40,
  });

  assert.equal(merged.length, 10);
  assert.equal(merged[0].id, "w-1");
  assert.equal(merged[0].isUserWish, true);
  assert.equal(merged[1].id, "w-2");
  assert.equal(merged.filter((item) => item.id === "w-1").length, 1);

  const manyWishes = Array.from({ length: 50 }, (_, idx) => ({
    id: `bulk-${idx}`,
    content: `心愿 ${idx}`,
    createdAt: "2026-12-04T02:00:00.000Z",
  }));
  const capped = buildGalaxyWishCards({
    userWishText: "我的心愿",
    userWishId: "bulk-0",
    communityWishes: manyWishes,
    fallbackCards: CURATED_BLESSING_CARDS,
    minCards: 25,
    maxCards: 40,
  });
  assert.equal(capped.length, 40);
  assert.equal(capped.some((item) => item.id === "blessing-01"), false);
});

test("video recorder outputs 16:9 on desktop and 9:16 on mobile, prefers MP4, and crops cleanly", () => {
  const mp4 = pickSupportedVideoMimeType((mime) => mime === "video/mp4");
  assert.equal(mp4?.extension, "mp4");
  assert.equal(mp4?.label, "MP4");

  const webm = pickSupportedVideoMimeType((mime) => mime === "video/webm;codecs=vp9");
  assert.equal(webm?.extension, "webm");
  assert.equal(webm?.label, "WebM");

  const desktop = computeVideoOutputSize(1440, 900);
  assert.equal(desktop.ratioLabel, "16:9");
  assert.equal(desktop.width, 1920);
  assert.equal(desktop.height, 1080);
  assert.equal(desktop.width / desktop.height, 16 / 9);

  const mobile = computeVideoOutputSize(390, 844);
  assert.equal(mobile.ratioLabel, "9:16");
  assert.equal(mobile.width, 720);
  assert.equal(mobile.height, 1280);
  assert.equal(mobile.width / mobile.height, 9 / 16);

  // Portrait source cropped into 9:16 centers vertically without stretching
  const mobileCrop = computeCoverCropRect(720, 1560, 720, 1280);
  assert.equal(mobileCrop.sx, 0);
  assert.equal(mobileCrop.sw, 720);
  assert.equal(mobileCrop.sh, 1280);
  assert.equal(mobileCrop.sy, 140);

  // Already exact 16:9 source needs zero crop
  const exactCrop = computeCoverCropRect(1280, 720, 1280, 720);
  assert.deepEqual(exactCrop, { sx: 0, sy: 0, sw: 1280, sh: 720 });
});
