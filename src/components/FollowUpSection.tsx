"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { sendGAEvent } from "@next/third-parties/google";
import { Layers, SendHorizontal } from "lucide-react";
import MarkdownReading from "./MarkdownReading";
import {
  parseReadingError,
  readingErrorMessageKey,
  trackReadingError,
  NETWORK_READING_ERROR,
  EMPTY_READING_ERROR,
  type ReadingErrorInfo,
} from "../utils/readingError";
import {
  MAX_FOLLOW_UPS,
  MAX_FOLLOW_UP_QUESTION,
  type FollowUpContext,
  type FollowUpDrawnCard,
  type FollowUpTurn,
} from "../utils/followUp";

interface FollowUpSectionProps {
  context: FollowUpContext;
  /** The full AI reading this conversation follows on from */
  reading: string;
  /** Draw one card the user has not seen yet; receives ids already used by follow-ups */
  drawCard: (excludeIds: number[]) => FollowUpDrawnCard;
  /** Called with every completed exchange whenever the list changes */
  onTurnsChange?: (turns: FollowUpTurn[]) => void;
}

/** The exchange currently waiting on (or failed at) the API. */
interface PendingTurn {
  question: string;
  card?: FollowUpDrawnCard;
  answer: string;
  status: "loading" | "streaming" | "error";
  error?: ReadingErrorInfo;
}

const SUGGESTION_KEYS = ["followUp.suggestion1", "followUp.suggestion2", "followUp.suggestion3"];

export default function FollowUpSection({ context, reading, drawCard, onTurnsChange }: FollowUpSectionProps) {
  const { t, i18n } = useTranslation();
  const [turns, setTurns] = useState<FollowUpTurn[]>([]);
  const [pending, setPending] = useState<PendingTurn | null>(null);
  const [input, setInput] = useState("");
  const composing = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingRef = useRef<HTMLDivElement>(null);

  const remaining = MAX_FOLLOW_UPS - turns.length;
  const busy = pending !== null && pending.status !== "error";
  const canSend = input.trim().length > 0 && !busy && pending === null && remaining > 0;

  // Grow the textarea with its content (up to ~5 lines)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [input]);

  // Bring a new question into view as soon as it is sent
  const pendingQuestion = pending?.question;
  useEffect(() => {
    if (pendingQuestion) {
      pendingRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [pendingQuestion]);

  const request = async (question: string, card?: FollowUpDrawnCard) => {
    setPending({ question, card, answer: "", status: "loading" });

    const fail = (error: ReadingErrorInfo) => {
      setPending({ question, card, answer: "", status: "error", error });
      trackReadingError(error.code, context.deckType, context.spreadId);
    };

    try {
      const response = await fetch("/api/reading/follow-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deckType: context.deckType,
          locale: i18n.language,
          spread: context.spread,
          cards: context.cards,
          topic: context.topic,
          description: context.description,
          userProfile: context.userProfile,
          reading,
          history: turns.map((turn) => ({
            question: turn.question,
            answer: turn.answer,
            ...(turn.card && { card: turn.card.info }),
          })),
          question,
          ...(card && { card: card.info }),
        }),
      });

      if (!response.ok) {
        fail(await parseReadingError(response));
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        fail(NETWORK_READING_ERROR);
        return;
      }

      const decoder = new TextDecoder();
      let answer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += decoder.decode(value, { stream: true });
        setPending({ question, card, answer, status: "streaming" });
      }

      if (!answer.trim()) {
        fail(EMPTY_READING_ERROR);
        return;
      }

      const next = [...turns, { question, card, answer: answer.trim(), createdAt: new Date().toISOString() }];
      setTurns(next);
      setPending(null);
      onTurnsChange?.(next);
      sendGAEvent("event", "follow_up_sent", {
        deck_type: context.deckType,
        spread_type: context.spreadId,
        with_card: Boolean(card),
        turn: next.length,
      });
    } catch {
      fail(NETWORK_READING_ERROR);
    }
  };

  const send = (withCard: boolean) => {
    const question = input.trim().slice(0, MAX_FOLLOW_UP_QUESTION);
    if (!question || !canSend) return;
    const usedIds = turns.flatMap((turn) => (turn.card ? [turn.card.id] : []));
    const card = withCard ? drawCard(usedIds) : undefined;
    setInput("");
    request(question, card);
  };

  const retry = () => {
    if (pending?.status === "error") request(pending.question, pending.card);
  };

  /** Give up on a failed question: it goes back to the input, its card back to the deck. */
  const discard = () => {
    if (pending?.status !== "error") return;
    setInput(pending.question);
    setPending(null);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends; Shift+Enter is a newline; never send mid IME composition
    if (e.key === "Enter" && !e.shiftKey && !composing.current && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(false);
    }
  };

  const errorMessage = (error: ReadingErrorInfo) =>
    error.dailyLimit
      ? t("result.dailyLimitError")
      : error.code === "RATE_LIMITED"
        ? t("result.rateLimitError")
        : t(readingErrorMessageKey(error.code));

  // Stays until the first question is sent, so picking one never shifts the layout
  const showSuggestions = turns.length === 0 && pending === null;

  return (
    <section className="max-w-[540px] w-full text-left mt-2 mb-4 animate-fadeUp" aria-label={t("followUp.title")}>
      {/* Header */}
      <div className="flex items-center gap-3 mb-4">
        <div className="h-px flex-1 bg-gradient-to-r from-transparent to-zen-gold/25" />
        <div className="text-center">
          <div className="text-zen-gold/85 text-[15px] tracking-wider">✦ {t("followUp.title")}</div>
          <div className="text-white/40 text-[11px] mt-1 tracking-wide">{t("followUp.subtitle")}</div>
        </div>
        <div className="h-px flex-1 bg-gradient-to-l from-transparent to-zen-gold/25" />
      </div>

      {/* Conversation */}
      <div className="flex flex-col gap-5">
        {turns.map((turn, i) => (
          <Exchange key={i} question={turn.question} card={turn.card}>
            <Answer text={turn.answer} />
          </Exchange>
        ))}

        {pending && (
          <div ref={pendingRef}>
            <Exchange question={pending.question} card={pending.card} animateCard>
              {pending.status === "error" && pending.error ? (
                <div className="rounded-xl border border-red-300/15 bg-red-300/[0.04] px-4 py-3">
                  <p className="text-xs text-white/65 leading-relaxed">{errorMessage(pending.error)}</p>
                  <div className="flex gap-2 mt-3">
                    {!pending.error.dailyLimit && (
                      <button
                        onClick={retry}
                        className="px-4 py-1.5 rounded-lg border border-zen-gold/30 bg-zen-gold/[0.08]
                                   text-zen-gold text-xs tracking-wider hover:bg-zen-gold/[0.15] transition-colors"
                      >
                        {t("followUp.retry")}
                      </button>
                    )}
                    <button
                      onClick={discard}
                      className="px-4 py-1.5 rounded-lg border border-white/10 text-white/50 text-xs
                                 tracking-wider hover:bg-white/[0.05] transition-colors"
                    >
                      {t("followUp.editQuestion")}
                    </button>
                  </div>
                </div>
              ) : pending.answer ? (
                <Answer text={pending.answer} streaming />
              ) : (
                <ThinkingDots label={pending.card ? t("followUp.readingCard") : t("followUp.thinking")} />
              )}
            </Exchange>
          </div>
        )}
      </div>

      {/* Composer, or the closing note once every follow-up is used */}
      {remaining > 0 ? (
        <div className={`${turns.length > 0 || pending ? "mt-6" : ""}`}>
          {showSuggestions && (
            <div className="flex flex-wrap gap-2 mb-3">
              {SUGGESTION_KEYS.map((key) => (
                <button
                  key={key}
                  onClick={() => {
                    setInput(t(key));
                    textareaRef.current?.focus();
                  }}
                  className="px-3 py-1.5 rounded-full border border-zen-gold/15 bg-white/[0.02]
                             text-white/55 text-xs hover:border-zen-gold/35 hover:text-white/80
                             transition-colors"
                >
                  {t(key)}
                </button>
              ))}
            </div>
          )}

          <div
            className={`rounded-xl border bg-white/[0.03] transition-colors
              ${busy ? "border-white/10 opacity-60" : "border-zen-gold/20 focus-within:border-zen-gold/45"}`}
          >
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value.slice(0, MAX_FOLLOW_UP_QUESTION))}
              onKeyDown={handleKeyDown}
              onCompositionStart={() => (composing.current = true)}
              onCompositionEnd={() => (composing.current = false)}
              disabled={busy || pending !== null}
              placeholder={t("followUp.placeholder")}
              rows={1}
              maxLength={MAX_FOLLOW_UP_QUESTION}
              className="block w-full bg-transparent px-4 pt-3 pb-1 text-sm text-white/85 leading-relaxed
                         placeholder-white/30 resize-none focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1">
              <span className="text-[11px] text-white/35 tracking-wide pl-1">
                {input.length > MAX_FOLLOW_UP_QUESTION - 40
                  ? `${input.length}/${MAX_FOLLOW_UP_QUESTION}`
                  : t("followUp.remaining", { count: remaining })}
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => send(true)}
                  disabled={!canSend}
                  className="px-3.5 py-2 rounded-lg border border-zen-gold/25 text-zen-gold/80 text-xs
                             tracking-wider transition-all enabled:hover:bg-zen-gold/[0.08]
                             disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Layers size={13} strokeWidth={1.75} aria-hidden />
                    {t("followUp.drawAndAsk")}
                  </span>
                </button>
                <button
                  onClick={() => send(false)}
                  disabled={!canSend}
                  className="px-4 py-2 rounded-lg bg-zen-gold/[0.85] text-zen-dark text-xs font-semibold
                             tracking-wider transition-all enabled:hover:bg-zen-gold
                             disabled:bg-white/10 disabled:text-white/30 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-1.5">
                    {t("followUp.send")}
                    <SendHorizontal size={13} strokeWidth={2} aria-hidden />
                  </span>
                </button>
              </div>
            </div>
          </div>
          {/* Explain the second button once; after the first exchange it speaks for itself */}
          {turns.length === 0 && (
            <p className="text-[11px] text-white/30 mt-2 text-center leading-relaxed">
              {t("followUp.drawAndAskHint")}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-6 text-center text-xs text-white/45 leading-relaxed">
          {t("followUp.used")}
        </p>
      )}
    </section>
  );
}

function Exchange({
  question,
  card,
  animateCard,
  children,
}: {
  question: string;
  card?: FollowUpDrawnCard;
  animateCard?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      {/* User question */}
      <div className="self-end max-w-[85%] rounded-2xl rounded-br-md bg-zen-gold/[0.1] border border-zen-gold/20
                      px-4 py-2.5 text-sm text-white/85 leading-relaxed whitespace-pre-wrap break-words">
        {question}
      </div>

      {/* Card drawn for this question */}
      {card && (
        <div className={`flex items-center gap-3 ${animateCard ? "animate-scaleIn" : ""}`}>
          <MiniCard card={card} />
          <div className="text-xs leading-relaxed">
            <div className="text-white/40 tracking-wider">{t("followUp.cardDrawn")}</div>
            <div className="text-zen-gold/85 mt-0.5">{card.name}</div>
            {card.reversed !== undefined && (
              <div className={`text-[10px] tracking-wider mt-0.5 ${card.reversed ? "text-purple-400/70" : "text-zen-gold/60"}`}>
                {card.reversed ? `${t("tarot.reversed")} ▼` : `${t("tarot.upright")} ▲`}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Answer */}
      <div className="flex gap-2.5 items-start">
        <div className="shrink-0 w-6 h-6 mt-0.5 rounded-full border border-zen-gold/30 bg-zen-gold/[0.06]
                        flex items-center justify-center text-[10px] text-zen-gold/80">
          ✦
        </div>
        <div className="flex-1 min-w-0">{children}</div>
      </div>
    </div>
  );
}

/** Card face scaled down to a thumbnail without touching the face components. */
function MiniCard({ card }: { card: FollowUpDrawnCard }) {
  return (
    <div className="shrink-0 w-[66px] h-[100px] overflow-hidden rounded-md">
      <div className="origin-top-left scale-[0.6]">
        <div className="w-[110px] h-[176px] flex items-start">{card.renderFace()}</div>
      </div>
    </div>
  );
}

function Answer({ text, streaming }: { text: string; streaming?: boolean }) {
  return (
    <div className="text-[14px] [&_p]:mb-2 [&_p:last-child]:mb-0">
      <MarkdownReading content={text} />
      {streaming && <span className="inline-block w-1.5 h-3.5 ml-0.5 bg-zen-gold/60 animate-pulse align-middle" />}
    </div>
  );
}

function ThinkingDots({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 py-1.5">
      <div className="flex gap-1">
        {[0, 300, 600].map((delay) => (
          <span
            key={delay}
            className="w-1.5 h-1.5 rounded-full bg-zen-gold/60 animate-pulse"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </div>
      <span className="text-zen-gold/50 text-xs tracking-wider">{label}</span>
    </div>
  );
}
