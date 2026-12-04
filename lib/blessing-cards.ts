export interface BlessingCardData {
  id: string;
  tag: string;
  text: string;
  subtext: string;
  isUserWish?: boolean;
}

export interface PublicWishItem {
  id: string;
  content: string;
  createdAt: string;
}

export const CURATED_BLESSING_CARDS: BlessingCardData[] = [
  {
    id: "blessing-01",
    tag: "12/04 · STARLIGHT",
    text: "Merry Christmas\n愿冬夜星光落在你肩头",
    subtext: "May winter starlight rest gently on your shoulders",
  },
  {
    id: "blessing-02",
    tag: "12/06 · WISH",
    text: "Make a Wish\n把今年最柔软的心愿交给星空",
    subtext: "Whisper your quietest wish into the night sky",
  },
  {
    id: "blessing-03",
    tag: "12/08 · PEACE",
    text: "愿新岁平安顺遂\n所念皆如愿，所行皆坦途",
    subtext: "Peace, warmth, and gentle roads ahead",
  },
  {
    id: "blessing-04",
    tag: "12/10 · SNOWFALL",
    text: "雪落无声时\n所有微小的光都在为你亮起",
    subtext: "Even in quiet snow, tiny lights shine for you",
  },
  {
    id: "blessing-05",
    tag: "12/12 · WARMTH",
    text: "愿你永远有热茶\n有晚风，也有不期而遇的惊喜",
    subtext: "Warm tea, calm evenings, and unexpected joy",
  },
  {
    id: "blessing-06",
    tag: "12/14 · 2026",
    text: "愿 2026 温柔以待\n眼里有星河，心里有繁花",
    subtext: "Galaxies in your eyes, spring inside your heart",
  },
  {
    id: "blessing-07",
    tag: "12/16 · GLOW",
    text: "每一颗散开的粒子\n都是写给冬天的浪漫回信",
    subtext: "Every drifting spark is a love letter to winter",
  },
  {
    id: "blessing-08",
    tag: "12/18 · JOY",
    text: "May your days be merry\nand bright with quiet wonder",
    subtext: "愿每个寻常日子都闪着温柔微光",
  },
  {
    id: "blessing-09",
    tag: "12/20 · COURAGE",
    text: "不必追赶时间\n属于你的花期正在路上",
    subtext: "No rush — your brightest season is on its way",
  },
  {
    id: "blessing-10",
    tag: "12/22 · MAGIC",
    text: "张开手掌的瞬间\n整棵圣诞树为你化作银河",
    subtext: "Open your palm and turn the tree into a galaxy",
  },
  {
    id: "blessing-11",
    tag: "12/24 · SERENITY",
    text: "愿所有奔赴\n最终都抵达温暖与自由",
    subtext: "May every journey arrive at warmth and freedom",
  },
  {
    id: "blessing-12",
    tag: "12/25 · HOPE",
    text: "圣诞快乐\n愿明年今日，心愿皆已成真",
    subtext: "Merry Christmas — may tonight's wish come true",
  },
];

export function formatMonthDay(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}/${day}`;
}

function parseWishDate(raw?: string): Date {
  if (!raw) return new Date();
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function buildUserWishCard(
  wishText: string,
  wishId?: string,
  date = new Date(),
): BlessingCardData {
  const md = formatMonthDay(date);
  return {
    id: wishId ?? "user-wish-hero",
    tag: `${md} · MY WISH`,
    text: wishText,
    subtext: "已汇入圣诞星河 · Floating in the Christmas galaxy",
    isUserWish: true,
  };
}

export function buildCommunityWishCard(item: PublicWishItem): BlessingCardData {
  const md = formatMonthDay(parseWishDate(item.createdAt));
  return {
    id: item.id,
    tag: `${md} · WISH`,
    text: item.content,
    subtext: "来自圣诞星河的心愿 · Shared under the Christmas tree",
  };
}

export interface BuildGalaxyWishCardsOptions {
  userWishText: string;
  userWishId?: string;
  communityWishes?: PublicWishItem[];
  fallbackCards: BlessingCardData[];
  minCards?: number;
  maxCards?: number;
}

export function buildGalaxyWishCards({
  userWishText,
  userWishId,
  communityWishes = [],
  fallbackCards,
  minCards = 25,
  maxCards = 40,
}: BuildGalaxyWishCardsOptions): BlessingCardData[] {
  const hero = buildUserWishCard(userWishText, userWishId);
  const seenIds = new Set<string>([hero.id]);
  if (userWishId) {
    seenIds.add(userWishId);
  }

  let skippedMatchingText = false;
  const communityCards: BlessingCardData[] = [];
  for (const item of communityWishes) {
    if (!item || typeof item.id !== "string" || typeof item.content !== "string") {
      continue;
    }
    const trimmed = item.content.trim();
    if (!trimmed || seenIds.has(item.id)) continue;
    if (!userWishId && !skippedMatchingText && trimmed === userWishText.trim()) {
      skippedMatchingText = true;
      continue;
    }
    seenIds.add(item.id);
    communityCards.push(buildCommunityWishCard({ ...item, content: trimmed }));
    if (1 + communityCards.length >= maxCards) break;
  }

  const combined: BlessingCardData[] = [hero, ...communityCards];
  if (combined.length < minCards) {
    for (const fallback of fallbackCards) {
      if (combined.length >= minCards) break;
      if (seenIds.has(fallback.id)) continue;
      seenIds.add(fallback.id);
      combined.push(fallback);
    }
  }

  return combined;
}
