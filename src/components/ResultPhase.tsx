"use client";

import { useRef, useEffect, useState, useCallback } from "react";
import { sendGAEvent } from "@next/third-parties/google";
import { useTranslation } from 'react-i18next';
import { Card, CARDS } from "../data/cards";
import { Spread, SPREAD_LAYOUTS } from "../data/spreads";
import FlipCard from "./FlipCard";
import CardSpreadLayout from "./CardSpreadLayout";
import StructuredReading from "./StructuredReading";
import DonationPrompt from "./DonationPrompt";
import DonationToast from "./DonationToast";
import FollowUpSection from "./FollowUpSection";
import CardFace from "./CardFace";
import {
  saveRecord,
  updateRecord,
  generateId,
  toRecordFollowUps,
  type DivinationCard,
} from "../utils/divinationRecords";
import type { FollowUpContext, FollowUpDrawnCard, FollowUpTurn } from "../utils/followUp";
import { getUserProfile } from "../utils/userProfile";
import {
  parseReadingError,
  readingErrorMessageKey,
  trackReadingError,
  NETWORK_READING_ERROR,
  EMPTY_READING_ERROR,
  type ReadingErrorInfo,
} from "../utils/readingError";

type AiState = "idle" | "loading" | "done" | "error";

interface ResultPhaseProps {
  spread: Spread | { id: string; count: number; name?: string; nameEn?: string };
  drawn: Card[];
  flippedCount: number;
  copied: boolean;
  topic?: string;
  description?: string;
  onFlipped: () => void;
  onCopyPrompt: () => void;
  onReset: () => void;
  /** Override position label lookup */
  positionLabels?: string[];
  /** Override default card rendering (for tarot reversed cards etc.) */
  customRenderCard?: (cardIdx: number, opts: { revealed: boolean; onFlipped: () => void; onRequestReveal: () => void }) => React.ReactNode;
  /** Override API request body builder (for tarot deck_type etc.) */
  buildApiBody?: () => Record<string, unknown>;
  /** Custom card names (overrides i18n lookup) */
  customCardNames?: string[];
  /** Custom spread layout (overrides SPREAD_LAYOUTS lookup) */
  customLayout?: import("../data/spreads").SpreadLayout;
  /** Deck type for saving records */
  deckType?: "osho" | "tarot";
  /** Which card indices are reversed (tarot only) */
  reversedIndices?: boolean[];
  /** Draw a card for a follow-up question; defaults to the Osho deck */
  drawFollowUpCard?: (excludeIds: number[]) => FollowUpDrawnCard;
}

export default function ResultPhase({
  spread,
  drawn,
  flippedCount,
  copied,
  topic,
  description,
  onFlipped,
  onCopyPrompt,
  onReset,
  positionLabels: positionLabelsProp,
  customRenderCard,
  buildApiBody,
  customCardNames,
  customLayout,
  deckType,
  reversedIndices,
  drawFollowUpCard,
}: ResultPhaseProps) {
  const { t, i18n } = useTranslation();
  const resultRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const layout = customLayout ?? SPREAD_LAYOUTS[spread.id];
  const [revealed, setRevealed] = useState(false);
  const [question, setQuestion] = useState("");
  const [saved, setSaved] = useState(false);
  // A ref, not state: a follow-up can finish streaming after the user saves
  const savedIdRef = useRef<string | null>(null);
  const [followUps, setFollowUps] = useState<FollowUpTurn[]>([]);

  // AI reading state
  const [aiState, setAiState] = useState<AiState>("idle");
  const [aiText, setAiText] = useState("");
  const [errorInfo, setErrorInfo] = useState<ReadingErrorInfo | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showPromptLink, setShowPromptLink] = useState(false);
  const [readingCopied, setReadingCopied] = useState(false);
  const aiTriggered = useRef(false);

  const allFlipped = flippedCount >= spread.count;

  const handleRequestReveal = () => {
    if (!revealed) setRevealed(true);
  };

  // 3-second timer: if still loading, show the copy prompt link
  useEffect(() => {
    if (aiState !== "loading") return;
    const timer = setTimeout(() => {
      setShowPromptLink(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, [aiState]);

  const getSpreadLabels = (spreadId: string): string[] => {
    if (positionLabelsProp) return positionLabelsProp;
    return Array.from({ length: spread.count }, (_, i) =>
      t(`spread.${spreadId}Labels.${i}`)
    );
  };

  const genPrompt = () => {
    const labels = getSpreadLabels(spread.id);
    const lines = drawn.map((c, i) => {
      const cardName = t(`cards.${c.id}`);
      return `${labels[i]}：${cardName} - ${c.keywords.join(", ")}`;
    });
    const spreadName = t(`spread.${spread.id}`);
    const cardsText = lines.join("\n");
    return t('result.promptTemplate', { spreadName, cards: cardsText });
  };

  // Request body for /api/reading; tarot supplies its own builder
  const getApiBody = (): Record<string, unknown> => {
    if (buildApiBody) return buildApiBody();
    const labels = getSpreadLabels(spread.id);
    const spreadName = t(`spread.${spread.id}`);
    const cards = drawn.map((c, i) => ({
      position: labels[i],
      nameZh: c.nameZh,
      nameEn: c.name,
      meaningZh: c.keywordsZh.join("、"),
      meaningEn: c.keywords.join(", "),
    }));
    const userProfile = getUserProfile();
    return {
      spread: spreadName,
      spreadId: spread.id,
      cards,
      locale: i18n.language,
      ...(userProfile && { userProfile }),
      ...(topic && { topic }),
      ...(description && { description }),
    };
  };

  const getFollowUpContext = (): FollowUpContext => {
    const body = getApiBody();
    return {
      deckType: deckType ?? "osho",
      spread: String(body.spread ?? ""),
      spreadId: spread.id,
      cards: (body.cards as FollowUpContext["cards"]) ?? [],
      topic: typeof body.topic === "string" ? body.topic : undefined,
      description: typeof body.description === "string" ? body.description : undefined,
      userProfile: body.userProfile,
    };
  };

  // Osho default: any card not on the table and not drawn by an earlier follow-up
  const drawOshoFollowUpCard = (excludeIds: number[]): FollowUpDrawnCard => {
    const used = new Set([...drawn.map((c) => c.id), ...excludeIds]);
    const pool = CARDS.filter((c) => !used.has(c.id));
    const card = pool[Math.floor(Math.random() * pool.length)];
    return {
      id: card.id,
      name: t(`cards.${card.id}`),
      info: {
        position: t("followUp.cardPosition"),
        nameZh: card.nameZh,
        nameEn: card.name,
        meaningZh: card.keywordsZh.join("、"),
        meaningEn: card.keywords.join(", "),
      },
      record: { id: card.id, name: card.name, nameZh: card.nameZh, meaning: card.keywords.join(", ") },
      renderFace: () => <CardFace card={card} small />,
    };
  };

  const handleFollowUpsChange = (turns: FollowUpTurn[]) => {
    setFollowUps(turns);
    // Already saved: keep the record in step with the conversation
    if (savedIdRef.current) updateRecord(savedIdRef.current, { followUps: toRecordFollowUps(turns) });
  };

  const handleAiReading = useCallback(async () => {
    setAiState("loading");
    setAiText("");
    setErrorInfo(null);
    setShowPrompt(false);
    setShowPromptLink(false);

    const apiBody = getApiBody();

    try {
      const response = await fetch("/api/reading", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(apiBody),
      });

      if (!response.ok) {
        const info = await parseReadingError(response);
        console.log("AI reading error:", response.status, info.code);
        setErrorInfo(info);
        setAiState("error");
        setShowPrompt(true);
        setShowPromptLink(true);
        trackReadingError(info.code, deckType ?? "osho", spread.id);
        return;
      }

      // Read the full response as text (no streaming display)
      const reader = response.body?.getReader();
      if (!reader) {
        setErrorInfo(NETWORK_READING_ERROR);
        setAiState("error");
        setShowPrompt(true);
        setShowPromptLink(true);
        trackReadingError(NETWORK_READING_ERROR.code, deckType ?? "osho", spread.id);
        return;
      }

      const decoder = new TextDecoder();
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulated += decoder.decode(value, { stream: true });
      }

      if (!accumulated.trim()) {
        console.log("AI reading error: empty response");
        setErrorInfo(EMPTY_READING_ERROR);
        setAiState("error");
        setShowPrompt(true);
        setShowPromptLink(true);
        trackReadingError(EMPTY_READING_ERROR.code, deckType ?? "osho", spread.id);
        return;
      }

      setAiText(accumulated);
      setAiState("done");
      setShowPromptLink(true);
      sendGAEvent("event", "reading_complete", { spread_type: spread.id });
    } catch (err) {
      console.log("AI reading fetch error:", err);
      setErrorInfo(NETWORK_READING_ERROR);
      setAiState("error");
      setShowPrompt(true);
      setShowPromptLink(true);
      trackReadingError(NETWORK_READING_ERROR.code, deckType ?? "osho", spread.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spread, drawn, i18n.language, deckType]);

  // Auto-trigger AI reading when all cards are flipped
  useEffect(() => {
    if (allFlipped && !aiTriggered.current) {
      aiTriggered.current = true;
      handleAiReading();
    }
  }, [allFlipped, handleAiReading]);

  const handleCopyReading = () => {
    navigator.clipboard.writeText(aiText).then(() => {
      setReadingCopied(true);
      setTimeout(() => setReadingCopied(false), 2000);
    });
  };

  const handleSave = () => {
    const recordCards: DivinationCard[] = drawn.map((c, i) => ({
      id: c.id,
      name: c.name,
      nameZh: c.nameZh,
      meaning: deckType === "tarot"
        ? (reversedIndices?.[i] ? "Reversed" : "Upright")
        : c.keywords.join(", "),
    }));
    const id = generateId();
    saveRecord({
      id,
      spreadId: spread.id,
      spreadName: (spread as { name?: string }).name ?? spread.id,
      spreadNameEn: (spread as { nameEn?: string }).nameEn ?? spread.id,
      cards: recordCards,
      question,
      aiReading: aiText,
      createdAt: new Date().toISOString(),
      review: "",
      reviewedAt: null,
      deckType,
      ...(followUps.length > 0 && { followUps: toRecordFollowUps(followUps) }),
    });
    setSaved(true);
    savedIdRef.current = id;
    sendGAEvent("event", "save_reading", { spread_type: spread.id });
  };

  const labels = getSpreadLabels(spread.id);

  const renderCard = (cardIdx: number) => {
    // Use custom renderer if provided (for tarot cards with reversed etc.)
    if (customRenderCard) {
      return customRenderCard(cardIdx, { revealed, onFlipped, onRequestReveal: handleRequestReveal });
    }
    const cardName = customCardNames ? customCardNames[cardIdx] : t(`cards.${drawn[cardIdx].id}`);
    return (
      <div className="flex flex-col items-center gap-2">
        <div className="text-[11px] text-zen-gold-dim tracking-widest">
          {labels[cardIdx]}
        </div>
        <FlipCard
          card={drawn[cardIdx]}
          label={labels[cardIdx]}
          delay={cardIdx * 150}
          revealed={revealed}
          onFlipped={onFlipped}
          onRequestReveal={handleRequestReveal}
        />
        <div
          className="text-xs text-white/70 mt-1 transition-opacity duration-300"
          style={{ opacity: revealed ? 1 : 0, minHeight: '1.25rem' }}
        >
          {cardName}
        </div>
      </div>
    );
  };

  // Pulse skeleton loading component
  const PulseSkeleton = () => (
    <div className="bg-white/[0.03] rounded-xl border border-zen-gold/20 p-5 max-w-[500px] w-full text-left mb-2">
      <div className="space-y-4">
        {/* Title line */}
        <div className="h-5 w-2/5 bg-white/[0.08] rounded animate-pulse" />
        {/* Paragraph lines */}
        <div className="space-y-2.5">
          <div className="h-3.5 w-full bg-white/[0.06] rounded animate-pulse" />
          <div className="h-3.5 w-[92%] bg-white/[0.06] rounded animate-pulse" style={{ animationDelay: "150ms" }} />
          <div className="h-3.5 w-[85%] bg-white/[0.06] rounded animate-pulse" style={{ animationDelay: "300ms" }} />
          <div className="h-3.5 w-[78%] bg-white/[0.06] rounded animate-pulse" style={{ animationDelay: "450ms" }} />
        </div>
        {/* Section break */}
        <div className="h-5 w-1/3 bg-white/[0.08] rounded animate-pulse" style={{ animationDelay: "200ms" }} />
        {/* More lines */}
        <div className="space-y-2.5">
          <div className="h-3.5 w-full bg-white/[0.06] rounded animate-pulse" style={{ animationDelay: "350ms" }} />
          <div className="h-3.5 w-[88%] bg-white/[0.06] rounded animate-pulse" style={{ animationDelay: "500ms" }} />
          <div className="h-3.5 w-[95%] bg-white/[0.06] rounded animate-pulse" style={{ animationDelay: "650ms" }} />
        </div>
        {/* Another section */}
        <div className="h-5 w-2/5 bg-white/[0.08] rounded animate-pulse" style={{ animationDelay: "400ms" }} />
        <div className="space-y-2.5">
          <div className="h-3.5 w-[90%] bg-white/[0.06] rounded animate-pulse" style={{ animationDelay: "550ms" }} />
          <div className="h-3.5 w-[82%] bg-white/[0.06] rounded animate-pulse" style={{ animationDelay: "700ms" }} />
        </div>
      </div>
      {/* Loading hint */}
      <div className="mt-4 pt-3 border-t border-zen-gold/10 flex items-center justify-center gap-2">
        <div className="flex gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-zen-gold/60 animate-pulse" style={{ animationDelay: "0ms" }} />
          <span className="w-1.5 h-1.5 rounded-full bg-zen-gold/60 animate-pulse" style={{ animationDelay: "300ms" }} />
          <span className="w-1.5 h-1.5 rounded-full bg-zen-gold/60 animate-pulse" style={{ animationDelay: "600ms" }} />
        </div>
        <span className="text-zen-gold/50 text-xs tracking-wider">
          {t('result.aiReadingLoading')}
        </span>
      </div>
    </div>
  );

  return (
    <div className={`animate-fadeUp text-center w-full ${layout ? 'max-w-[1100px]' : 'max-w-[800px]'}`}>
      {/* Title — collapses once cards start flipping */}
      <div
        className="transition-all duration-500 ease-out overflow-hidden"
        style={{
          height: flippedCount > 0 ? 0 : 40,
          marginBottom: flippedCount > 0 ? 0 : 16,
          opacity: flippedCount > 0 ? 0 : 1,
        }}
      >
        <p className="text-white/60 text-sm">
          {t('result.title')}
        </p>
      </div>

      {/* Zoom hint — compact spacing */}
      <div
        className="transition-opacity duration-700 ease-out"
        style={{
          opacity: revealed && !allFlipped ? 0 : revealed ? 1 : 0,
          marginBottom: 8,
        }}
      >
        <p className="text-white/50 text-xs">
          {t('result.zoomHint')}
        </p>
      </div>

      {/* Cards */}
      <CardSpreadLayout
        ref={resultRef}
        spreadId={spread.id}
        cardCount={spread.count}
        renderCard={renderCard}
      />

      {/* Actions - always rendered to prevent CLS; hidden via opacity until allFlipped */}
      <div
        ref={actionsRef}
        className={`flex flex-col items-center gap-3 transition-opacity duration-500 ${
          allFlipped ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        style={{ minHeight: allFlipped ? undefined : 0, overflow: allFlipped ? undefined : 'hidden' }}
        aria-hidden={!allFlipped}
      >
        <div className="w-10 h-px bg-gradient-to-r from-transparent via-zen-gold/30 to-transparent mb-2" />

        {/* Loading State - Pulse Skeleton */}
        {aiState === "loading" && <PulseSkeleton />}

        {/* Error Message — drawn cards stay on screen, retry reuses them */}
        {aiState === "error" && errorInfo && (
          <div className="bg-white/[0.03] rounded-xl border border-zen-gold/20 p-4 max-w-[500px] w-full text-left mb-2">
            <div className="text-xs text-white/60 leading-relaxed">
              {errorInfo.dailyLimit
                ? t('result.dailyLimitError')
                : errorInfo.code === 'RATE_LIMITED'
                  ? t('result.rateLimitError')
                  : t(readingErrorMessageKey(errorInfo.code))}
            </div>
            {!errorInfo.dailyLimit && (
              <button
                onClick={handleAiReading}
                className="mt-3 w-full px-5 py-2.5 rounded-lg border border-zen-gold/30
                         bg-zen-gold/[0.08] text-zen-gold text-xs tracking-wider
                         hover:bg-zen-gold/[0.15] transition-all duration-300"
              >
                {t('result.retryReading')}
              </button>
            )}
          </div>
        )}

        {/* AI Reading Result - shown at once when done */}
        {aiState === "done" && aiText && (
          <div className="max-w-[540px] w-full text-left mb-2">
            <StructuredReading content={aiText} />

            {/* Copy Reading button */}
            <div className="mt-5 flex justify-center">
              <button
                onClick={handleCopyReading}
                className={`px-5 py-2 rounded-lg border text-xs tracking-wider transition-all duration-300
                  ${readingCopied
                    ? 'bg-zen-gold/20 border-zen-gold/40 text-zen-gold'
                    : 'bg-zen-gold/[0.06] border-zen-gold/20 text-zen-gold/70 hover:bg-zen-gold/[0.12]'
                  }`}
              >
                {readingCopied ? `✓ ${t('result.copyReadingDone')}` : t('result.copyReading')}
              </button>
            </div>
          </div>
        )}

        {/* Follow-up questions about this reading */}
        {aiState === "done" && aiText && (
          <FollowUpSection
            context={getFollowUpContext()}
            reading={aiText}
            drawCard={drawFollowUpCard ?? drawOshoFollowUpCard}
            onTurnsChange={handleFollowUpsChange}
          />
        )}

        {/* "Or copy prompt" link - fades in after 3s or on error/done */}
        <button
          onClick={() => setShowPrompt((p) => !p)}
          className={`text-white/40 text-xs tracking-wider hover:text-white/60
                     transition-all duration-200 underline underline-offset-2
                     decoration-white/20 hover:decoration-white/40
                     ${showPromptLink ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        >
          {t('result.orCopyPrompt')}
        </button>

        {/* Prompt Preview (expandable) */}
        {showPrompt && (
          <div className="bg-white/[0.03] rounded-xl border border-zen-gold/10 p-4 max-w-[500px] w-full text-left mb-2 animate-fadeUp">
            <div className="text-[11px] text-zen-gold/50 mb-2 tracking-wider">
              {t('result.promptPreview')}
            </div>
            <div className="text-[10px] text-white/40 mb-3 leading-relaxed">
              {t('result.promptHelper')}
            </div>
            <div className="text-xs text-white/60 leading-relaxed whitespace-pre-line">
              {genPrompt()}
            </div>
            <div className="mt-3 flex justify-center">
              <button
                onClick={onCopyPrompt}
                className={`px-5 py-2 rounded-lg border text-xs tracking-wider transition-all duration-300
                  ${copied
                    ? 'bg-zen-gold/20 border-zen-gold/40 text-zen-gold'
                    : 'bg-zen-gold/[0.06] border-zen-gold/20 text-zen-gold/70 hover:bg-zen-gold/[0.12]'
                  }`}
              >
                {copied ? `✓ ${t('result.copied')}` : t('result.copyPrompt')}
              </button>
            </div>
          </div>
        )}

        {/* Save Record */}
        {!saved ? (
          <div className="bg-white/[0.03] rounded-xl border border-zen-gold/10 p-4 max-w-[500px] w-full mb-2">
            <div className="text-[11px] text-zen-gold/50 mb-2 tracking-wider">
              {t('record.saveTitle')}
            </div>
            <div className="text-[10px] text-white/30 mb-2 leading-relaxed">
              {t('record.autoDeleteHint')}
            </div>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t('record.questionPlaceholder')}
              className="w-full bg-white/[0.04] border border-white/10 rounded-lg px-3 py-2
                       text-xs text-white/70 placeholder-white/30 resize-none
                       focus:outline-none focus:border-zen-gold/30 transition-colors"
              rows={2}
            />
            <button
              onClick={handleSave}
              className="mt-3 w-full px-5 py-2.5 rounded-lg border border-zen-gold/30
                       bg-zen-gold/[0.08] text-zen-gold text-sm tracking-wider
                       hover:bg-zen-gold/[0.15] transition-all duration-300"
            >
              {t('record.save')}
            </button>
          </div>
        ) : (
          <div className="text-zen-gold/70 text-sm tracking-wider mb-2">
            ✓ {t('record.saved')}
          </div>
        )}

        {/* Donation Toast — floats in from left */}
        <DonationToast />

        {/* Donation Prompt — bottom card */}
        <DonationPrompt />

        <div className="flex gap-3 flex-wrap justify-center">
          <button
            onClick={onReset}
            className="px-7 py-3 rounded-lg border border-white/15 bg-white/[0.03] text-white/60
                     hover:bg-white/[0.08] transition-all duration-300 text-sm tracking-wider"
          >
            {t('result.reset')}
          </button>
        </div>
      </div>
    </div>
  );
}
