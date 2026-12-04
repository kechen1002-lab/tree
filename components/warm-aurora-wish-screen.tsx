"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Check, Loader2, Mail, Plus, RotateCcw, X } from "lucide-react";
import { WISH_MAX_LENGTH, countWishChars, normalizeWish } from "../lib/wish-rules";

const TYPEWRITER_PROMPTS = [
  "愿新年平安喜乐，万事顺遂…",
  "Make a Wish, may warmth find you",
  "愿所念皆如愿，冬日温暖常伴…",
  "Merry Christmas & Happy New Year",
];

const QUICK_WISH_SAMPLES = [
  "愿新年平安喜乐，万事顺遂",
  "Make a Wish",
  "愿所念皆如愿 Merry Christmas",
  "愿每一天都被温柔以待",
  "岁岁常欢愉，年年皆胜意",
];

export interface WarmAuroraWishScreenProps {
  visible: boolean;
  value: string;
  recipientEmail: string;
  submitting: boolean;
  errorText: string | null;
  onChange: (next: string) => void;
  onEmailChange: (next: string) => void;
  onSubmit: (overrideText?: string) => void;
  onBackToTree: () => void;
}

export function WarmAuroraWishScreen({
  visible,
  value,
  recipientEmail,
  submitting,
  errorText,
  onChange,
  onEmailChange,
  onSubmit,
  onBackToTree,
}: WarmAuroraWishScreenProps) {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
  const [typewriterStopped, setTypewriterStopped] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const [typedPlaceholder, setTypedPlaceholder] = useState("");
  const [entered, setEntered] = useState(false);
  const [settled, setSettled] = useState(false);
  const [nudgeKey, setNudgeKey] = useState(0);

  const charCount = useMemo(() => countWishChars(normalizeWish(value)), [value]);
  const isOverLimit = charCount > WISH_MAX_LENGTH;
  const isNearLimit = charCount >= Math.floor(WISH_MAX_LENGTH * 0.8) && !isOverLimit;
  const charProgress = Math.min(100, Math.round((charCount / WISH_MAX_LENGTH) * 100));
  const canSubmit = charCount > 0 && !isOverLimit && !submitting;
  const trimmedEmail = recipientEmail.trim();
  const hasValidEmailShape =
    trimmedEmail.length > 0 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
  const showTypewriter = visible && !typewriterStopped && value.length === 0;

  // 3-beat choreographed entrance over the retreating 3D Christmas tree:
  // Beat 1: star exhale & tree retreat -> Beat 2: aurora rises -> Beat 3: heading & glass card float in -> settled hover
  useEffect(() => {
    if (!visible) {
      setEntered(false);
      setSettled(false);
      setMailOpen(false);
      setTypewriterStopped(false);
      setHovered(false);
      return;
    }
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setEntered(true);
      });
    });
    const settleTimer = setTimeout(() => {
      setSettled(true);
    }, 1350);
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      clearTimeout(settleTimer);
    };
  }, [visible]);

  // Focus email input smoothly when opening the mail drawer
  useEffect(() => {
    if (!mailOpen) return;
    const t = setTimeout(() => {
      emailInputRef.current?.focus();
    }, 180);
    return () => clearTimeout(t);
  }, [mailOpen]);

  // Character-by-character typewriter prompt cycling until the user clicks the dialog or starts typing
  useEffect(() => {
    if (!showTypewriter) {
      setTypedPlaceholder("");
      return;
    }

    let promptIdx = 0;
    let charIdx = 0;
    let deleting = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const target = TYPEWRITER_PROMPTS[promptIdx];
      const chars = Array.from(target);

      if (!deleting) {
        charIdx += 1;
        setTypedPlaceholder(chars.slice(0, charIdx).join(""));
        if (charIdx >= chars.length) {
          deleting = true;
          timer = setTimeout(tick, 2000);
        } else {
          timer = setTimeout(tick, 82);
        }
      } else {
        charIdx -= 1;
        setTypedPlaceholder(chars.slice(0, charIdx).join(""));
        if (charIdx <= 0) {
          deleting = false;
          promptIdx = (promptIdx + 1) % TYPEWRITER_PROMPTS.length;
          timer = setTimeout(tick, 380);
        } else {
          timer = setTimeout(tick, 36);
        }
      }
    };

    // Wait until the frosted glass card has smoothly landed before starting the calm typewriter
    timer = setTimeout(tick, 1220);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [showTypewriter]);

  const handleActivateInput = () => {
    setTypewriterStopped(true);
    inputRef.current?.focus();
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLFormElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setHoverPos({ x, y });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmitAttempt();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onBackToTree();
    }
  };

  const handleQuickFillNext = () => {
    setTypewriterStopped(true);
    const curIdx = QUICK_WISH_SAMPLES.findIndex((item) => item === value.trim());
    const next = QUICK_WISH_SAMPLES[(curIdx + 1) % QUICK_WISH_SAMPLES.length];
    onChange(next);
    inputRef.current?.focus();
  };

  const handleCounterClick = () => {
    setTypewriterStopped(true);
    if (value.length > 0) {
      onChange("");
    }
    inputRef.current?.focus();
  };

  const handleSubmitAttempt = () => {
    if (submitting) return;
    setTypewriterStopped(true);
    if (!canSubmit) {
      setNudgeKey((k) => k + 1);
      inputRef.current?.focus();
      onSubmit();
      return;
    }
    onSubmit();
  };

  const counterTooltip = isOverLimit
    ? `超出 ${charCount - WISH_MAX_LENGTH} 字 · 点击清空`
    : charCount === 0
      ? `最多 ${WISH_MAX_LENGTH} 字 · 支持中英文`
      : charCount === WISH_MAX_LENGTH
        ? "已达 40 字上限 · 点击清空"
        : `还可写 ${WISH_MAX_LENGTH - charCount} 字 · 点击清空`;

  const submitTooltip = submitting
    ? "正在点亮…"
    : isOverLimit
      ? "超出字数限制"
      : charCount === 0
        ? "先写一句心愿"
        : hasValidEmailShape
          ? "点亮并准备寄出 ↵"
          : "点亮心愿 ↵";

  return (
    <div
      aria-hidden={!visible}
      className={`fixed inset-0 z-30 ${
        visible ? "pointer-events-auto" : "pointer-events-none"
      }`}
      style={{ fontFamily: "var(--font-wish)" }}
    >
      {/* Beat 2: Deep Sapphire Upper Veil + Bottom-Up Warm-Gold Aurora billowing smoothly over the live 3D tree */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {/* Upper 65%: deeper, richer midnight sapphire-blue veil settling smoothly */}
        <div
          className={`absolute inset-0 transition-opacity ${
            entered
              ? "opacity-100 duration-[900ms] delay-[80ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
              : "opacity-0 duration-[520ms] delay-[160ms] ease-out"
          }`}
          style={{
            background:
              "linear-gradient(180deg, rgba(2, 7, 26, 0.72) 0%, rgba(4, 14, 46, 0.58) 32%, rgba(7, 22, 64, 0.36) 56%, rgba(10, 26, 70, 0.08) 74%, rgba(10, 26, 70, 0) 88%)",
          }}
        />

        {/* Lower luminous warm-gold aurora physically rising from bottom upward via screen blending */}
        <div
          className={`absolute inset-0 mix-blend-screen transition-all ${
            entered
              ? "translate-y-0 opacity-100 duration-[1000ms] delay-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
              : "translate-y-8 opacity-0 duration-[520ms] delay-[130ms] ease-out"
          }`}
        >
          {/* Crisp bright sunlit champagne-gold radiance rising from the very bottom */}
          <div
            className="absolute inset-x-0 bottom-0 h-[46vh]"
            style={{
              background:
                "linear-gradient(0deg, rgba(255, 232, 162, 0.72) 0%, rgba(252, 200, 104, 0.42) 18%, rgba(235, 168, 72, 0.16) 44%, rgba(235, 168, 72, 0) 100%)",
            }}
          />
          {/* Undulating bright champagne-gold aurora veil (lower-left) */}
          <div
            className="warm-aurora-blob-a absolute -bottom-[22%] -left-[8%] h-[44vh] w-[70vw] rounded-full blur-[80px]"
            style={{
              background:
                "radial-gradient(ellipse at 50% 72%, rgba(255, 238, 178, 0.68) 0%, rgba(250, 198, 98, 0.36) 42%, rgba(240, 170, 68, 0) 74%)",
            }}
          />
          {/* Undulating bright warm-gold aurora veil (lower-right) */}
          <div
            className="warm-aurora-blob-b absolute -right-[8%] -bottom-[20%] h-[42vh] w-[68vw] rounded-full blur-[86px]"
            style={{
              background:
                "radial-gradient(ellipse at 50% 70%, rgba(255, 240, 186, 0.62) 0%, rgba(248, 192, 92, 0.32) 44%, rgba(235, 164, 66, 0) 76%)",
            }}
          />
          {/* Extra-bright luminous ivory-gold horizon glow right at the bottom rim */}
          <div
            className="absolute inset-x-0 bottom-0 h-[16vh]"
            style={{
              background:
                "linear-gradient(0deg, rgba(255, 244, 204, 0.58) 0%, rgba(255, 218, 134, 0.24) 55%, rgba(255, 218, 134, 0) 100%)",
            }}
          />
        </div>
      </div>

      {/* Beat 3: Heading & Snow-Mist Glass Card emerge smoothly after the aurora sets the stage */}
      <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-4 sm:px-8">
        <h1
          className={`mb-7 text-center text-[clamp(1.75rem,3.3vw,2.45rem)] font-medium tracking-[0.04em] text-[#FCF9F2] drop-shadow-[0_4px_26px_rgba(255,224,156,0.28)] transition-all ${
            entered
              ? "translate-y-0 opacity-100 blur-0 duration-[740ms] delay-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
              : "-translate-y-1.5 opacity-0 blur-[4px] duration-[280ms] delay-0 ease-in"
          }`}
        >
          写下你的圣诞心愿
        </h1>

        {/* Ultra-Sheer Crystalline Snow-Night Mist Frosted Glass Prompt Card */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmitAttempt();
          }}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onPointerMove={handleCardPointerMove}
          onMouseDown={() => setTypewriterStopped(true)}
          className={`relative w-[min(92vw,640px)] rounded-[24px] border p-4 backdrop-blur-[16px] backdrop-saturate-[135%] transition-all sm:p-5 ${
            settled
              ? "duration-250 delay-0 ease-[cubic-bezier(0.16,1,0.3,1)]"
              : entered
                ? "duration-[780ms] delay-[540ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                : "duration-[300ms] delay-0 ease-in"
          } ${
            focused
              ? "-translate-y-[2px] border-amber-100/32 bg-[#0c1a3c]/[0.24] shadow-[inset_0_1px_0_rgba(255,250,238,0.24),0_26px_74px_rgba(2,8,28,0.48),0_0_44px_rgba(252,208,118,0.14)]"
              : hovered
                ? "-translate-y-[2px] border-amber-100/24 bg-[#0c1a3c]/[0.20] shadow-[inset_0_1px_0_rgba(255,250,238,0.20),0_24px_68px_rgba(2,8,28,0.44),0_0_36px_rgba(248,200,108,0.11)]"
                : "border-white/[0.15] bg-[#0a1636]/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_20px_60px_rgba(2,8,28,0.38)]"
          } ${entered ? "scale-100 opacity-100" : "translate-y-3 scale-[0.985] opacity-0"}`}
        >
          {/* Subtle cursor-following warm snow-mist shimmer on hover (clipped cleanly inside rounded card) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-[24px] transition-opacity duration-300"
            style={{
              opacity: hovered || focused ? 1 : 0,
              background: `radial-gradient(360px circle at ${hoverPos.x}% ${hoverPos.y}%, rgba(255, 224, 158, 0.11), rgba(255, 255, 255, 0.03) 42%, transparent 72%)`,
            }}
          />

          {/* Input Area + Typewriter Placeholder Overlay (stops immediately once clicked) */}
          <div
            onClick={handleActivateInput}
            className="relative z-10 min-h-[68px] w-full cursor-text px-1 pt-0.5 pb-3"
          >
            {showTypewriter && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1 top-0.5 flex items-center text-[15.5px] leading-relaxed text-[#EFE7D8]/58"
              >
                <span>{typedPlaceholder}</span>
                <span className="lovable-caret ml-[1px] inline-block h-[18px] w-[1.5px] rounded-full bg-[#FFF2D6]/90 shadow-[0_0_8px_rgba(255,226,158,0.6)]" />
              </div>
            )}

            <textarea
              ref={inputRef}
              rows={2}
              value={value}
              onFocus={() => {
                setFocused(true);
                setTypewriterStopped(true);
              }}
              onBlur={() => setFocused(false)}
              onChange={(e) => {
                setTypewriterStopped(true);
                onChange(e.target.value);
              }}
              onKeyDown={handleKeyDown}
              maxLength={60}
              placeholder={typewriterStopped ? "写下你的圣诞心愿…" : ""}
              aria-label="圣诞心愿输入框"
              className={`relative z-10 w-full resize-none bg-transparent text-[15.5px] leading-relaxed text-[#FAF6EE] placeholder:text-[#EFE7D8]/38 focus:outline-none ${
                showTypewriter ? "caret-transparent" : "caret-[#FFF4DC]"
              }`}
            />
          </div>

          {errorText && (
            <p className="relative z-10 mb-2.5 px-1 text-xs font-medium text-rose-300">
              {errorText}
            </p>
          )}

          {/* Action Toolbar */}
          <div className="relative z-10 flex items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={handleQuickFillNext}
                title="填入一句推荐心愿"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.11] bg-white/[0.06] text-[#F5EFE4]/85 transition duration-150 hover:border-white/[0.20] hover:bg-white/[0.12] active:scale-95"
              >
                <Plus className="h-4 w-4" />
              </button>

              {/* Mail Button (UI for sending the wish tree link by email) */}
              <button
                type="button"
                onClick={() => setMailOpen((open) => !open)}
                aria-expanded={mailOpen}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition duration-150 active:scale-95 ${
                  mailOpen || hasValidEmailShape
                    ? "border-amber-200/35 bg-amber-200/[0.14] text-amber-100 shadow-[0_0_16px_rgba(248,200,108,0.12)]"
                    : "border-white/[0.11] bg-white/[0.06] text-[#F5EFE4]/85 hover:border-white/[0.20] hover:bg-white/[0.12]"
                }`}
              >
                {hasValidEmailShape ? (
                  <Check className="h-3.5 w-3.5 text-amber-200" />
                ) : (
                  <Mail className="h-3.5 w-3.5 text-amber-200/80" />
                )}
                <span>{hasValidEmailShape ? "已填邮寄" : "邮寄"}</span>
              </button>

              <button
                type="button"
                onClick={onBackToTree}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/[0.11] bg-white/[0.06] px-3 text-xs font-medium text-[#F5EFE4]/82 transition duration-150 hover:border-white/[0.20] hover:bg-white/[0.12] active:scale-95"
              >
                <RotateCcw className="h-3.5 w-3.5 text-amber-200/75" />
                <span>返回星树</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {/* Interactive Character Counter Pill (progress fill + hover tooltip + click to clear/focus) */}
              <div className="group/counter relative">
                <button
                  key={`counter-${isOverLimit ? nudgeKey : 0}`}
                  type="button"
                  onClick={handleCounterClick}
                  aria-label={counterTooltip}
                  className={`relative inline-flex h-8 items-center overflow-hidden rounded-full border px-2.5 font-mono text-[11px] font-medium transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-[1px] active:scale-95 ${
                    isOverLimit
                      ? "animate-subtle-shake border-rose-300/40 bg-rose-400/15 text-rose-200 hover:border-rose-300/60 hover:bg-rose-400/22"
                      : isNearLimit
                        ? "border-amber-200/30 bg-amber-200/[0.10] text-amber-100 hover:border-amber-200/45 hover:bg-amber-200/[0.16]"
                        : "border-white/[0.10] bg-white/[0.05] text-[#E6DDD0]/75 hover:border-amber-200/28 hover:bg-white/[0.11] hover:text-[#FAF4E8]"
                  }`}
                >
                  {/* Subtle bottom warm progress ribbon filling proportionally with char count */}
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute bottom-0 left-0 h-[2px] transition-all duration-200 ease-out ${
                      isOverLimit ? "bg-rose-300/80" : "bg-amber-200/70"
                    }`}
                    style={{ width: `${charProgress}%` }}
                  />
                  <span className="relative z-10 tabular-nums">
                    {charCount}/{WISH_MAX_LENGTH}
                  </span>
                </button>

                <span
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 translate-y-1 whitespace-nowrap rounded-full border border-white/[0.14] bg-[#141827]/85 px-2.5 py-1 text-[11px] text-[#F5EFE4]/90 opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-md transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/counter:translate-y-0 group-hover/counter:opacity-100"
                >
                  {counterTooltip}
                </span>
              </div>

              {/* Interactive Circular Submit Button (hover lift + arrow glide + tooltip + empty click nudge) */}
              <div className="group/submit relative">
                <button
                  key={`submit-${!canSubmit ? nudgeKey : 0}`}
                  type="submit"
                  disabled={submitting}
                  aria-label="发送心愿并点亮文字"
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition-all duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-92 ${
                    canSubmit
                      ? "border-amber-100/50 bg-[#F5D38E]/92 text-[#1A1308] shadow-[0_0_24px_rgba(248,204,114,0.38)] hover:-translate-y-[1px] hover:scale-105 hover:bg-[#FDE2A6] hover:shadow-[0_0_30px_rgba(252,212,126,0.55)]"
                      : isOverLimit
                        ? `${nudgeKey > 0 ? "animate-subtle-shake" : ""} border-rose-300/35 bg-rose-400/18 text-rose-200 hover:-translate-y-[1px] hover:border-rose-300/55 hover:bg-rose-400/25`
                        : `${nudgeKey > 0 ? "animate-subtle-shake" : ""} border-white/[0.12] bg-white/[0.09] text-[#EFE7D8]/60 hover:-translate-y-[1px] hover:border-amber-200/28 hover:bg-white/[0.16] hover:text-[#FAF5EC] hover:shadow-[0_0_20px_rgba(248,204,114,0.16)]`
                  }`}
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-4 w-4 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/submit:-translate-y-[1.5px]" />
                  )}
                </button>

                <span
                  role="tooltip"
                  className="pointer-events-none absolute right-0 bottom-full z-30 mb-2 translate-y-1 whitespace-nowrap rounded-full border border-white/[0.14] bg-[#141827]/85 px-2.5 py-1 text-[11px] text-[#F5EFE4]/90 opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.35)] backdrop-blur-md transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/submit:translate-y-0 group-hover/submit:opacity-100"
                >
                  {submitTooltip}
                </span>
              </div>
            </div>
          </div>

          {/* Expandable Snow-Mist Frosted Email Drawer (UI only for sending the tree link via email) */}
          <div
            className={`relative z-10 grid transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              mailOpen
                ? "mt-3.5 grid-rows-[1fr] opacity-100"
                : "mt-0 grid-rows-[0fr] opacity-0"
            }`}
          >
            <div className="overflow-hidden">
              <div className="flex flex-col gap-2 rounded-2xl border border-white/[0.11] bg-white/[0.04] px-3.5 py-2.5 backdrop-blur-md sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <Mail className="h-4 w-4 shrink-0 text-amber-200/75" />
                  <input
                    ref={emailInputRef}
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => onEmailChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setMailOpen(false);
                        inputRef.current?.focus();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        setMailOpen(false);
                      }
                    }}
                    placeholder="填写邮箱，将圣诞树与心愿链接寄给 TA…"
                    aria-label="收件人邮箱输入框"
                    className="min-w-0 flex-1 bg-transparent text-xs text-[#FAF6EE] placeholder:text-[#EAE1D2]/48 focus:outline-none sm:text-[13px]"
                  />
                  {recipientEmail.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onEmailChange("")}
                      aria-label="清空邮箱"
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[#EAE1D2]/55 transition hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                  <span className="text-[11px] text-[#E6DDD0]/55">
                    {trimmedEmail.length === 0
                      ? "选填 · 邮件发送专属链接"
                      : hasValidEmailShape
                        ? "格式正确 · 提交时寄出"
                        : "请输入有效邮箱地址"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMailOpen(false);
                      inputRef.current?.focus();
                    }}
                    className="rounded-full border border-amber-200/25 bg-amber-200/[0.12] px-2.5 py-1 text-[11px] font-medium text-amber-100 transition hover:bg-amber-200/[0.22]"
                  >
                    完成
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
