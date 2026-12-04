export const WISH_MAX_LENGTH = 40;
export const DEFAULT_WISH_TEXT = "Make a Wish";

export type WishValidationResult =
  | {
      ok: true;
      content: string;
      charLength: number;
    }
  | {
      ok: false;
      error: string;
      code: "EMPTY" | "TOO_LONG" | "INVALID";
      charLength: number;
    };

/**
 * Normalize user wish into a clean single sentence:
 * - replaces newlines/tabs/control chars with single spaces
 * - collapses repeated whitespace
 * - trims leading/trailing whitespace
 */
export function normalizeWish(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\r\n\t\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Count visible characters safely for mixed Chinese/English text.
 */
export function countWishChars(text: string): number {
  if (!text) return 0;
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter("zh-CN", { granularity: "grapheme" });
    let count = 0;
    for (const _ of segmenter.segment(text)) count++;
    return count;
  }
  return Array.from(text).length;
}

export function validateWish(raw: unknown): WishValidationResult {
  if (typeof raw !== "string") {
    return {
      ok: false,
      code: "INVALID",
      error: "请输入有效的愿望内容。",
      charLength: 0,
    };
  }

  const content = normalizeWish(raw);
  const charLength = countWishChars(content);

  if (charLength === 0) {
    return {
      ok: false,
      code: "EMPTY",
      error: "请先写下一句圣诞愿望。",
      charLength: 0,
    };
  }

  if (charLength > WISH_MAX_LENGTH) {
    return {
      ok: false,
      code: "TOO_LONG",
      error: `愿望限一句话、不超过 ${WISH_MAX_LENGTH} 字（当前 ${charLength} 字）。`,
      charLength,
    };
  }

  return {
    ok: true,
    content,
    charLength,
  };
}

/**
 * Tokenize mixed CJK + English text into wrappable units:
 * - English/number words stay together so they don't break mid-word unless longer than maxWidth
 * - CJK characters & punctuation wrap freely
 */
export function tokenizeForWrap(text: string): string[] {
  const tokens: string[] = [];
  let buffer = "";

  for (const ch of Array.from(text)) {
    if (/[A-Za-z0-9'’-]/.test(ch)) {
      buffer += ch;
    } else {
      if (buffer) {
        tokens.push(buffer);
        buffer = "";
      }
      tokens.push(ch);
    }
  }
  if (buffer) tokens.push(buffer);
  return tokens;
}

/**
 * Wrap mixed Chinese/English text cleanly using a width measurement callback.
 */
export function wrapWishLines(
  text: string,
  maxWidth: number,
  measureWidth: (s: string) => number,
  maxLines = 5,
): string[] {
  const normalized = normalizeWish(text);
  if (!normalized) return [];

  const tokens = tokenizeForWrap(normalized);
  const lines: string[] = [];
  let current = "";

  const pushLine = (line: string) => {
    const trimmed = line.trim();
    if (trimmed) lines.push(trimmed);
  };

  for (const token of tokens) {
    if (token === " " && !current) continue;

    const candidate = current + token;
    if (measureWidth(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      pushLine(current);
      current = "";
    }

    if (token === " ") continue;

    if (measureWidth(token) <= maxWidth) {
      current = token;
    } else {
      // Break an extra-long ASCII word character by character
      for (const ch of Array.from(token)) {
        if (current && measureWidth(current + ch) > maxWidth) {
          pushLine(current);
          current = ch;
        } else {
          current += ch;
        }
      }
    }
  }

  if (current) pushLine(current);
  return lines.slice(0, maxLines);
}

/**
 * Escape a field safely for RFC 4180 CSV export (also mitigates formula injection in Excel).
 */
export function escapeCsvCell(value: string | number): string {
  let str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
