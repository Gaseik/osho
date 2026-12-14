"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { sendGAEvent } from "@next/third-parties/google";
import { useTranslation } from "react-i18next";
import { getCardDataLang, getSpreadLang } from "../i18n/config";
import SideMenu from "./SideMenu";
import DrawPhase from "./DrawPhase";
import ResultPhase from "./ResultPhase";
import FlipCard from "./FlipCard";
import TarotCardFace from "./TarotCardFace";
import { allTarotCards, type TarotCard } from "../data/tarot-cards";
import { getTarotCardDisplayName } from "../data/tarot-i18n";
import { TAROT_SPREADS, type TarotSpread } from "../data/tarot-spreads";
import { TAROT_SPREAD_DETAILS } from "../data/tarot-spread-details";
import { shuffle, type Card } from "../data/cards";
import type { SpreadLayout } from "../data/spreads";
import { getUserProfile } from "../utils/userProfile";
import type { FollowUpDrawnCard } from "../utils/followUp";
import {
  parseReadingError,
  readingErrorMessageKey,
  trackReadingError,
  NETWORK_READING_ERROR,
  EMPTY_READING_ERROR,
  type ReadingErrorInfo,
} from "../utils/readingError";

type Step = "category" | "describe" | "validation" | "spreadSelect" | "draw" | "result";

type CategoryId = "daily" | "relationship" | "career" | "decision" | "self" | "spiritual" | "fortune" | "custom";

const CATEGORIES: { id: Exclude<CategoryId, "custom">; labelKey: string; descKey: string }[] = [
  { id: "fortune", labelKey: "guide.categoryFortune", descKey: "guide.categoryFortuneDesc" },
  { id: "daily", labelKey: "guide.categoryDaily", descKey: "guide.categoryDailyDesc" },
  { id: "relationship", labelKey: "guide.categoryRelationship", descKey: "guide.categoryRelationshipDesc" },
  { id: "career", labelKey: "guide.categoryCareer", descKey: "guide.categoryCareerDesc" },
  { id: "decision", labelKey: "guide.categoryDecision", descKey: "guide.categoryDecisionDesc" },
  { id: "self", labelKey: "guide.categorySelf", descKey: "guide.categorySelfDesc" },
  { id: "spiritual", labelKey: "guide.categorySpiritual", descKey: "guide.categorySpiritualDesc" },
];

const CATEGORY_ICONS: Record<CategoryId, string> = {
  daily: "☀",
  relationship: "♡",
  career: "✦",
  decision: "⚖",
  self: "◎",
  spiritual: "❋",
  fortune: "🔮",
  custom: "✎",
};

const DESCRIBE_PLACEHOLDER_KEYS: Record<Exclude<CategoryId, "custom">, string> = {
  daily: "guide.describePlaceholderDaily",
  relationship: "guide.describePlaceholderRelationship",
  career: "guide.describePlaceholderCareer",
  decision: "guide.describePlaceholderDecision",
  self: "guide.describePlaceholderSelf",
  spiritual: "guide.describePlaceholderSpiritual",
  fortune: "guide.describePlaceholderFortune",
};

const TAROT_CARD_BACK = "/assets/tarotCardBack.jpeg";

/** Dummy Card adapter — ResultPhase needs Card[] but we only use customRenderCard */
function toOshoCard(tc: TarotCard): Card {
  return {
    id: tc.id,
    slug: tc.name.en.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name: tc.name.en,
    nameZh: tc.name.zh,
    suit: "major",
    keywords: tc.keywords.en,
    keywordsZh: tc.keywords.zh,
    description: tc.upright.en,
    descriptionZh: tc.upright.zh,
  };
}

/** Tarot spread layouts for CardSpreadLayout */
const TAROT_LAYOUTS: Record<string, SpreadLayout> = {
  "celtic-cross": {
    cols: 6,
    rows: [
      { type: "cards", cells: [null, null, 4, null, null, null] },
      { type: "cards", cells: [null, 3, 0, 5, null, 9] },
      { type: "cards", cells: [null, null, 2, null, null, 8] },
      { type: "cards", cells: [null, null, null, null, null, 7] },
      { type: "cards", cells: [null, null, null, null, null, 6] },
    ],
  },
  relationship: {
    cols: 3,
    rows: [
      { type: "cards", cells: [0, 2, 1] },
      { type: "cards", cells: [null, null, null] },
      { type: "cards", cells: [3, null, 4] },
      { type: "cards", cells: [null, 5, null] },
      { type: "cards", cells: [null, 6, null] },
    ],
  },
};

/** Recommend spread based on question keywords */
function recommendSpread(question: string): string | null {
  const q = question.toLowerCase();
  const lovWords = ["他", "她", "感情", "love", "relationship", "復合", "曖昧", "心裡", "分手", "對象"];
  const deepWords = ["人生", "方向", "未來", "career", "life", "深度", "全面"];
  const fortuneWords = ["運勢", "fortune", "運氣", "luck", "前景", "outlook"];
  if (lovWords.some((w) => q.includes(w))) return "relationship";
  if (fortuneWords.some((w) => q.includes(w))) return "celtic-cross";
  if (deepWords.some((w) => q.includes(w))) return "celtic-cross";
  return null;
}

export default function TarotFlowPage() {
  const { t, i18n } = useTranslation();
  const lang = getCardDataLang(i18n.language);
  const sLang = getSpreadLang(i18n.language);

  // ─── Step state ───
  const [step, setStep] = useState<Step>("category");
  const [question, setQuestion] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | null>(null);
  const [showCustom, setShowCustom] = useState(false);
  const [customTopic, setCustomTopic] = useState("");
  const [situationDesc, setSituationDesc] = useState("");

  // ─── Validation ───
  const [validationCards, setValidationCards] = useState<
    { card: TarotCard; isReversed: boolean }[]
  >([]);
  const [validationText, setValidationText] = useState("");
  const [validationLoading, setValidationLoading] = useState(false);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [validationRevealed, setValidationRevealed] = useState(false);
  const [validationFlipped, setValidationFlipped] = useState(0);
  const [validationIntro, setValidationIntro] = useState<'done' | 'intro' | 'fadeOut'>('done');
  const [validationError, setValidationError] = useState<ReadingErrorInfo | null>(null);

  // ─── Spread selection ───
  const [selectedSpreadId, setSelectedSpreadId] = useState<string | null>(null);

  // ─── Draw phase ───
  const [deck, setDeck] = useState<TarotCard[]>([]);
  const [drawn, setDrawn] = useState<TarotCard[]>([]);
  const [reversedStates, setReversedStates] = useState<boolean[]>([]);

  // ─── Result phase ───
  const [phase, setPhase] = useState<"draw" | "result">("draw");
  const [flippedCount, setFlippedCount] = useState(0);
  const [copied, setCopied] = useState(false);

  const spread = selectedSpreadId ? TAROT_SPREADS[selectedSpreadId] : null;

  // ═══════════════════════════════════════════
  //  Step 1: Category → Describe → Validation
  // ═══════════════════════════════════════════
  const handleCategorySelect = useCallback((catId: Exclude<CategoryId, "custom">) => {
    setSelectedCategory(catId);
    setSituationDesc("");
    setStep("describe");
  }, []);

  const handleCustomTopicSubmit = useCallback(() => {
    if (!customTopic.trim()) return;
    const q = customTopic.trim();
    setSelectedCategory("custom");
    setQuestion(q);
    setStep("validation");
    drawValidationCards(q);
  }, [customTopic]);

  const handleDescribeNext = useCallback(() => {
    const cat = CATEGORIES.find((c) => c.id === selectedCategory);
    const label = cat ? t(cat.labelKey) : "";
    const q = situationDesc.trim() ? `${label} — ${situationDesc.trim()}` : label;
    setQuestion(q);
    setStep("validation");
    drawValidationCards(q);
  }, [selectedCategory, situationDesc, t]);

  const handleDescribeSkip = useCallback(() => {
    const cat = CATEGORIES.find((c) => c.id === selectedCategory);
    const label = cat ? t(cat.labelKey) : "";
    setQuestion(label);
    setStep("validation");
    drawValidationCards(label);
  }, [selectedCategory, t]);

  // ═══════════════════════════════════════════
  //  Step 2: Validation cards
  // ═══════════════════════════════════════════
  const drawValidationCards = useCallback((questionText: string, showIntro = true) => {
    const shuffled = shuffle(allTarotCards);
    const cards = shuffled.slice(0, 3).map((card) => ({
      card,
      isReversed: Math.random() < 0.5,
    }));
    setValidationCards(cards);
    setValidationText("");
    setValidationLoading(true);
    setValidationError(null);
    setValidationFlipped(0);
    setValidationAttempt((prev) => prev + 1);

    if (showIntro) {
      setValidationRevealed(false);
      setValidationIntro('intro');
    } else {
      setValidationRevealed(true);
      setValidationIntro('done');
    }

    // Call AI for validation reading
    fetchValidationReading(cards, questionText);
  }, []);

  // Intro → fadeOut → done timing
  useEffect(() => {
    if (validationIntro === 'intro') {
      const timer = setTimeout(() => setValidationIntro('fadeOut'), 2200);
      return () => clearTimeout(timer);
    }
    if (validationIntro === 'fadeOut') {
      const timer = setTimeout(() => {
        setValidationIntro('done');
        setValidationRevealed(true);
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [validationIntro]);

  const abortValidation = useRef<AbortController | null>(null);

  const fetchValidationReading = async (
    cards: { card: TarotCard; isReversed: boolean }[],
    questionText: string
  ) => {
    abortValidation.current?.abort();
    const controller = new AbortController();
    abortValidation.current = controller;

    // 30s timeout
    const timeout = setTimeout(() => controller.abort(), 30_000);

    const locale = i18n.language;
    const isZh = locale.startsWith("zh");
    const cardList = cards
      .map(
        (c, i) =>
          `${i + 1}. ${getTarotCardDisplayName(c.card, locale)}（${c.isReversed ? t("tarot.reversed") : t("tarot.upright")}）`
      )
      .join("\n");

    const langInstructions: Record<string, { q: string; noQ: string; instruction: string }> = {
      zh: { q: "使用者的問題", noQ: "無特定問題", instruction: "請只描述使用者目前的狀態，3-4 句話就好。不要給建議、不要給指引、不要用任何標題或格式。用繁體中文回答。" },
      ko: { q: "사용자의 질문", noQ: "특정 질문 없음", instruction: "사용자의 현재 상태만 3-4문장으로 설명해주세요. 조언, 안내, 제목이나 서식은 사용하지 마세요. 한국어로 답해주세요." },
      ja: { q: "ユーザーの質問", noQ: "特定の質問なし", instruction: "ユーザーの現在の状態を3〜4文で説明してください。アドバイス、ガイダンス、タイトルやフォーマットは不要です。日本語で回答してください。" },
      en: { q: "User's question", noQ: "No specific question", instruction: "Describe only the user's current state in 3-4 sentences. No advice, no guidance, no titles or formatting. Respond in English." },
    };
    const li = langInstructions[isZh ? 'zh' : locale === 'ko' ? 'ko' : locale === 'ja' ? 'ja' : 'en'];
    const userMessage = `${li.q}: ${questionText || li.noQ}\n\n${isZh ? '驗證牌' : 'Validation cards'}:\n${cardList}\n\n${li.instruction}`;

    try {
      const resp = await fetch("/api/reading", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deck_type: "tarot",
          validation: true,
          spread: isZh ? "驗證牌" : "Validation",
          cards: cards.map((c, i) => ({
            position: `${i + 1}`,
            nameZh: `${c.card.name.zh}（${c.isReversed ? "逆位" : "正位"}）`,
            nameEn: `${c.card.name.en} (${c.isReversed ? "Reversed" : "Upright"})`,
            meaningZh: c.isReversed ? c.card.reversed.zh : c.card.upright.zh,
            meaningEn: c.isReversed ? c.card.reversed.en : c.card.upright.en,
          })),
          locale: i18n.language,
          topic: userMessage,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!resp.ok) {
        const info = await parseReadingError(resp);
        setValidationLoading(false);
        setValidationError(info);
        trackReadingError(info.code, "tarot", "validation");
        return;
      }

      const reader = resp.body?.getReader();
      if (!reader) {
        setValidationLoading(false);
        setValidationError(NETWORK_READING_ERROR);
        trackReadingError(NETWORK_READING_ERROR.code, "tarot", "validation");
        return;
      }

      const decoder = new TextDecoder();
      let fullText = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        fullText += decoder.decode(value, { stream: true });
        setValidationText(fullText);
      }
      setValidationLoading(false);
      if (!fullText.trim()) {
        setValidationError(EMPTY_READING_ERROR);
        trackReadingError(EMPTY_READING_ERROR.code, "tarot", "validation");
      }
    } catch (err: unknown) {
      clearTimeout(timeout);
      if (err instanceof DOMException && err.name === "AbortError") {
        // If aborted by timeout (not by a new call replacing this one)
        if (abortValidation.current === controller) {
          setValidationLoading(false);
          setValidationError(NETWORK_READING_ERROR);
          trackReadingError(NETWORK_READING_ERROR.code, "tarot", "validation");
        }
        return;
      }
      setValidationLoading(false);
      setValidationError(NETWORK_READING_ERROR);
      trackReadingError(NETWORK_READING_ERROR.code, "tarot", "validation");
    }
  };

  const handleValidationMatch = useCallback(() => {
    sendGAEvent("event", "validation_complete", {
      deck_type: "tarot",
      attempt: String(validationAttempt),
    });
    setStep("spreadSelect");
  }, [validationAttempt]);

  const handleValidationRetry = useCallback(() => {
    drawValidationCards(question, false);
  }, [drawValidationCards, question]);

  // ═══════════════════════════════════════════
  //  Step 3: Spread selection
  // ═══════════════════════════════════════════
  const handleSpreadSelect = useCallback(
    (spreadId: string) => {
      setSelectedSpreadId(spreadId);
      setDeck(shuffle(allTarotCards));
      setDrawn([]);
      setReversedStates([]);
      setPhase("draw");
      setFlippedCount(0);
      setCopied(false);
      setStep("draw");
      sendGAEvent("event", "spread_selected", {
        deck_type: "tarot",
        spread_type: spreadId,
      });
    },
    []
  );

  const recommended = recommendSpread(question);
  const spreadOrder = ["single", "three-card", "celtic-cross", "relationship"];

  // ═══════════════════════════════════════════
  //  Step 4: Draw (fan selection)
  // ═══════════════════════════════════════════
  const handleDrawCard = useCallback(
    (idx: number) => {
      if (!spread || drawn.length >= spread.count) return;
      const card = deck[idx];
      const isReversed = Math.random() < 0.5;
      setDrawn((p) => [...p, card]);
      setReversedStates((p) => [...p, isReversed]);
      setDeck((p) => p.filter((_, i) => i !== idx));
      sendGAEvent("event", "draw_card", {
        deck_type: "tarot",
        spread_type: selectedSpreadId ?? "",
      });
    },
    [spread, drawn, deck, selectedSpreadId]
  );

  const handleDrawComplete = useCallback(() => {
    setPhase("result");
    sendGAEvent("event", "all_cards_drawn", {
      deck_type: "tarot",
      spread_type: selectedSpreadId ?? "",
    });
  }, [selectedSpreadId]);

  // Get position labels for current spread
  const getPositionLabels = useCallback((): string[] => {
    if (!spread) return [];
    return spread.positions.map((p) => p.name[sLang]);
  }, [spread, sLang]);

  // ═══════════════════════════════════════════
  //  Step 5: Result — custom render for tarot
  // ═══════════════════════════════════════════
  const customRenderCard = useCallback(
    (
      cardIdx: number,
      opts: { revealed: boolean; onFlipped: () => void; onRequestReveal: () => void }
    ) => {
      const card = drawn[cardIdx];
      const isReversed = reversedStates[cardIdx];
      const labels = getPositionLabels();
      const cardName = getTarotCardDisplayName(card, i18n.language);

      return (
        <div className="flex flex-col items-center gap-2">
          <div className="text-[11px] text-zen-gold-dim tracking-widest">
            {labels[cardIdx]}
          </div>
          <FlipCard
            card={toOshoCard(card)}
            label={labels[cardIdx]}
            delay={cardIdx * 150}
            revealed={opts.revealed}
            onFlipped={opts.onFlipped}
            onRequestReveal={opts.onRequestReveal}
            reversed={isReversed}
            customFace={<TarotCardFace card={card} reversed={isReversed} />}
            customName={`${cardName}${isReversed ? t("tarot.reversedParen") : ""}`}
            cardBackSrc={TAROT_CARD_BACK}
          />
          <div
            className="text-xs text-white/70 mt-1 transition-opacity duration-300"
            style={{ opacity: opts.revealed ? 1 : 0, minHeight: "1.25rem" }}
          >
            {cardName}
          </div>
          <div
            className="transition-opacity duration-300"
            style={{ opacity: opts.revealed ? 1 : 0 }}
          >
            <span
              className={`text-[10px] tracking-wider ${
                isReversed ? "text-purple-400/70" : "text-zen-gold/70"
              }`}
            >
              {isReversed
                ? `${t("tarot.reversed")} ▼`
                : `${t("tarot.upright")} ▲`}
            </span>
          </div>
        </div>
      );
    },
    [drawn, reversedStates, lang, t, getPositionLabels]
  );

  const buildApiBody = useCallback((): Record<string, unknown> => {
    if (!spread) return {};
    const labels = getPositionLabels();
    const profile = getUserProfile();
    const isZh = i18n.language.startsWith("zh");

    // Build validation context if available
    let valCtx: string | undefined;
    if (validationCards.length > 0 && validationText) {
      const valCardList = validationCards
        .map((vc) => {
          const name = getTarotCardDisplayName(vc.card, i18n.language);
          const dir = vc.isReversed ? t("tarot.reversed") : t("tarot.upright");
          return `${name}（${dir}）`;
        })
        .join("、");

      valCtx = isZh
        ? `【使用者當前狀態（由驗證牌確認）】\n驗證牌：${valCardList}\nAI 驗證描述：${validationText}\n使用者已確認此描述符合其當前狀態。\n\n請根據使用者已確認的當前狀態，結合正式牌陣的每張牌，給出完整的解讀。\n解讀要建立在驗證牌所揭示的狀態基礎上，讓正式解讀更加個人化和精準。\n請在解讀中包含時間預測的分析。`
        : `[User's Current State (confirmed by validation cards)]\nValidation cards: ${valCardList}\nAI validation description: ${validationText}\nThe user has confirmed this description matches their current state.\n\nPlease base the full reading on the user's confirmed current state, combining it with the formal spread cards for a more personalized and precise interpretation.\nInclude time prediction analysis in the reading.`;
    }

    return {
      deck_type: "tarot",
      spread: spread.name[sLang],
      spreadId: selectedSpreadId,
      cards: drawn.map((c, i) => ({
        position: `${i + 1} - ${labels[i]}`,
        nameZh: `${c.name.zh}${reversedStates[i] ? "（逆位）" : "（正位）"}`,
        nameEn: `${c.name.en} (${reversedStates[i] ? "Reversed" : "Upright"})`,
        meaningZh: reversedStates[i] ? c.reversed.zh : c.upright.zh,
        meaningEn: reversedStates[i] ? c.reversed.en : c.upright.en,
      })),
      locale: i18n.language,
      ...(profile && { userProfile: profile }),
      topic: question || t("tarot.noQuestion"),
      ...(valCtx && { validationContext: valCtx }),
      ...(selectedCategory === "fortune" && { fortuneMode: true }),
    };
  }, [spread, drawn, reversedStates, sLang, selectedSpreadId, i18n.language, question, t, getPositionLabels, validationCards, validationText]);

  // Follow-up card: any tarot card not on the table, random orientation
  const drawFollowUpCard = (excludeIds: number[]): FollowUpDrawnCard => {
    const used = new Set([...drawn.map((c) => c.id), ...excludeIds]);
    const pool = allTarotCards.filter((c) => !used.has(c.id));
    const card = pool[Math.floor(Math.random() * pool.length)];
    const isReversed = Math.random() < 0.5;
    return {
      id: card.id,
      name: getTarotCardDisplayName(card, i18n.language),
      reversed: isReversed,
      info: {
        position: t("followUp.cardPosition"),
        nameZh: `${card.name.zh}${isReversed ? "（逆位）" : "（正位）"}`,
        nameEn: `${card.name.en} (${isReversed ? "Reversed" : "Upright"})`,
        meaningZh: isReversed ? card.reversed.zh : card.upright.zh,
        meaningEn: isReversed ? card.reversed.en : card.upright.en,
      },
      record: {
        id: card.id,
        name: card.name.en,
        nameZh: card.name.zh,
        meaning: isReversed ? "Reversed" : "Upright",
      },
      renderFace: () => <TarotCardFace card={card} reversed={isReversed} small />,
    };
  };

  const handleCopyPrompt = useCallback(() => {
    if (!spread) return;
    const labels = getPositionLabels();
    const lines = drawn.map(
      (c, i) =>
        `${labels[i]}：${getTarotCardDisplayName(c, i18n.language)}（${reversedStates[i] ? t("tarot.reversed") : t("tarot.upright")}）`
    );
    const text = `${spread.name[sLang]}\n${lines.join("\n")}\n\n${t("tarot.questionLabel2")}: ${question}`;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [spread, drawn, reversedStates, sLang, i18n.language, question, t, getPositionLabels]);

  const handleReset = useCallback(() => {
    setStep("category");
    setQuestion("");
    setSelectedCategory(null);
    setShowCustom(false);
    setCustomTopic("");
    setSituationDesc("");
    setSelectedSpreadId(null);
    setDeck([]);
    setDrawn([]);
    setReversedStates([]);
    setPhase("draw");
    setFlippedCount(0);
    setCopied(false);
    setValidationCards([]);
    setValidationText("");
    setValidationAttempt(0);
    setValidationIntro('done');
    setValidationError(null);
  }, []);

  // ═══════════════════════════════════════════
  //  Render
  // ═══════════════════════════════════════════
  return (
    <div
      className="min-h-screen bg-gradient-to-b from-zen-dark via-zen-darker to-zen-dark
                    text-white font-serif flex flex-col items-center px-4 py-6 sm:py-10"
    >
      <SideMenu />

      {/* Header */}
      <div className="text-center animate-fadeUp mb-4 sm:mb-8">
        <div className="text-[10px] sm:text-sm tracking-[0.375rem] text-zen-gold-dim mb-1 sm:mb-2">
          🃏 CLASSIC TAROT 🃏
        </div>
        <h1 className="text-xl sm:text-[28px] font-light tracking-[0.1875rem] text-white/90 m-0">
          {step === "result"
            ? t("tarot.readingTitle")
            : t("tarot.tarotReadingTitle")}
        </h1>
        <div
          className="w-[60px] h-px bg-gradient-to-r from-transparent via-zen-gold/50 to-transparent
                      mx-auto mt-2 sm:mt-3"
        />
      </div>

      {/* ═══ Step 1a: Category ═══ */}
      {step === "category" && (
        <div className="animate-fadeUp max-w-[500px] w-full">
          <div className="flex flex-col gap-2 sm:gap-3">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => handleCategorySelect(cat.id)}
                className="p-2.5 px-4 sm:p-4 sm:px-5 rounded-lg sm:rounded-xl bg-white/[0.03] border border-zen-gold/15
                         transition-all duration-300 hover:bg-zen-gold/[0.08] hover:border-zen-gold/40
                         text-left flex items-center gap-3 sm:gap-4"
              >
                <span className="text-lg sm:text-2xl w-7 sm:w-8 text-center opacity-70">
                  {CATEGORY_ICONS[cat.id]}
                </span>
                <div>
                  <div className="text-sm sm:text-[15px] text-white/90">{t(cat.labelKey)}</div>
                  <div className="text-[11px] sm:text-xs text-white/45 mt-0.5">{t(cat.descKey)}</div>
                </div>
              </button>
            ))}

            {/* Custom Topic */}
            {!showCustom ? (
              <button
                onClick={() => setShowCustom(true)}
                className="p-2.5 px-4 sm:p-4 sm:px-5 rounded-lg sm:rounded-xl bg-white/[0.03] border border-dashed border-white/20
                         transition-all duration-300 hover:bg-zen-gold/[0.08] hover:border-zen-gold/30
                         text-left flex items-center gap-3 sm:gap-4"
              >
                <span className="text-lg sm:text-2xl w-7 sm:w-8 text-center opacity-70">
                  {CATEGORY_ICONS.custom}
                </span>
                <div>
                  <div className="text-sm sm:text-[15px] text-white/90">{t("guide.categoryCustom")}</div>
                  <div className="text-[11px] sm:text-xs text-white/45 mt-0.5">{t("guide.categoryCustomDesc")}</div>
                </div>
              </button>
            ) : (
              <div className="animate-fadeUp p-4 px-5 rounded-xl bg-white/[0.03] border border-zen-gold/30">
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-lg opacity-70">{CATEGORY_ICONS.custom}</span>
                  <span className="text-[15px] text-white/90">{t("guide.categoryCustom")}</span>
                </div>
                <textarea
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder={t("guide.customTopicPlaceholder")}
                  className="w-full bg-white/[0.04] border border-white/10 rounded-lg px-3 py-2.5
                           text-sm text-white/70 placeholder-white/30 resize-none
                           focus:outline-none focus:border-zen-gold/30 transition-colors"
                  rows={2}
                  autoFocus
                />
                <p className="text-[11px] text-white/30 italic mt-1.5">
                  {t("tarot.detailTip")}
                </p>
                <button
                  onClick={handleCustomTopicSubmit}
                  disabled={!customTopic.trim()}
                  className="mt-3 w-full px-5 py-2.5 rounded-lg border border-zen-gold/30
                           bg-zen-gold/[0.08] text-zen-gold text-sm tracking-wider
                           hover:bg-zen-gold/[0.15] transition-all duration-300
                           disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  {t("guide.customTopicSubmit")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══ Step 1b: Describe ═══ */}
      {step === "describe" && (
        <div className="animate-fadeUp max-w-[500px] w-full">
          <button
            onClick={() => { setStep("category"); setSelectedCategory(null); }}
            className="mb-5 text-white/40 text-xs tracking-wider hover:text-white/60
                       transition-colors duration-200"
          >
            ← {t("guide.backToLanding")}
          </button>

          <div className="bg-white/[0.03] rounded-xl border border-zen-gold/15 p-5">
            <div className="text-[15px] text-white/90 mb-1">
              {t("guide.describeTitle")}
            </div>
            <div className="text-xs text-white/40 mb-4">
              {t("guide.describeSubtitle")}
            </div>
            <textarea
              value={situationDesc}
              onChange={(e) => {
                if (e.target.value.length <= 100) setSituationDesc(e.target.value);
              }}
              placeholder={t(
                selectedCategory && selectedCategory !== "custom"
                  ? DESCRIBE_PLACEHOLDER_KEYS[selectedCategory]
                  : "guide.describePlaceholderDaily"
              )}
              className="w-full bg-white/[0.04] border border-white/10 rounded-lg px-3 py-2.5
                       text-sm text-white/70 placeholder-white/30 resize-none
                       focus:outline-none focus:border-zen-gold/30 transition-colors"
              rows={3}
              autoFocus
            />
            <div className="flex justify-between items-center mt-1">
              <p className="text-[11px] text-white/30 italic">
                {t("tarot.detailTip")}
              </p>
              <span className="text-[10px] text-white/25">
                {situationDesc.length}/100
              </span>
            </div>
            <button
              onClick={handleDescribeNext}
              className="mt-3 w-full px-5 py-2.5 rounded-lg border border-zen-gold/30
                       bg-zen-gold/[0.08] text-zen-gold text-sm tracking-wider
                       hover:bg-zen-gold/[0.15] transition-all duration-300"
            >
              {t("guide.describeNext")}
            </button>
            <button
              onClick={handleDescribeSkip}
              className="mt-2 w-full text-white/35 text-xs tracking-wider
                       hover:text-white/55 transition-colors duration-200"
            >
              {t("guide.describeSkip")}
            </button>
          </div>
        </div>
      )}

      {/* ═══ Step 2: Validation ═══ */}
      {step === "validation" && (
        <div className="animate-fadeUp w-full max-w-xl flex flex-col items-center">

          {/* ── Intro title (shown first, then fades out) ── */}
          {validationIntro !== 'done' && (
            <div
              className={`flex flex-col items-center mb-6 transition-all duration-700 ease-out ${
                validationIntro === 'fadeOut' ? 'opacity-0 -translate-y-4' : 'opacity-100 translate-y-0'
              }`}
            >
              <h2 className="text-2xl md:text-3xl font-light tracking-[0.35em] text-zen-gold/90 validation-title-in">
                {t("tarot.verification")}
              </h2>
              <div
                className="w-16 h-px bg-gradient-to-r from-transparent via-zen-gold/50 to-transparent
                            mt-4 mb-3"
              />
              <p className="text-white/40 text-xs tracking-[0.15em]">
                {t("tarot.confirmYourState")}
              </p>
            </div>
          )}

          {/* ── Main phase header (after intro) ── */}
          {validationIntro === 'done' && (
            <div className="animate-fadeUp text-center">
              {question && (
                <div className="mb-4">
                  <p className="text-white/35 text-xs tracking-wider mb-1">Q</p>
                  <p className="text-white/60 text-sm italic max-w-md">
                    &ldquo;{question}&rdquo;
                  </p>
                </div>
              )}
              <p className="text-white/50 text-xs tracking-wider mb-4">
                {t("tarot.confirmStateIntro")}
              </p>
            </div>
          )}

          {/* 3 validation cards (smaller size to fit on mobile) */}
          <div className="flex justify-center gap-3 sm:gap-5 mb-6">
            {validationCards.map((vc, idx) => (
              <div
                key={`${vc.card.id}-${validationAttempt}`}
                className="flex flex-col items-center"
                style={
                  validationIntro !== 'done'
                    ? { animation: `validationCardIn 0.6s ease-out ${idx * 150}ms both` }
                    : undefined
                }
              >
                <FlipCard
                  card={toOshoCard(vc.card)}
                  delay={idx * 300}
                  revealed={validationRevealed}
                  onFlipped={() => setValidationFlipped((p) => p + 1)}
                  reversed={vc.isReversed}
                  customFace={<TarotCardFace card={vc.card} reversed={vc.isReversed} small />}
                  customName={getTarotCardDisplayName(vc.card, i18n.language)}
                  cardBackSrc={TAROT_CARD_BACK}
                  small
                />
                <div
                  className="text-center mt-1.5 transition-opacity duration-300"
                  style={{ opacity: validationFlipped > idx ? 1 : 0 }}
                >
                  <div className="text-[11px] text-white/70">{getTarotCardDisplayName(vc.card, i18n.language)}</div>
                  <div
                    className={`text-[9px] tracking-wider mt-0.5 ${
                      vc.isReversed ? "text-purple-400/70" : "text-zen-gold/70"
                    }`}
                  >
                    {vc.isReversed
                      ? `${t("tarot.reversed")} ▼`
                      : `${t("tarot.upright")} ▲`}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Early loading hint (visible while cards are still flipping) */}
          {validationIntro !== 'done' && validationLoading && !validationError && (
            <div className="flex items-center gap-2 mt-2 animate-pulse">
              <div className="w-1.5 h-1.5 rounded-full bg-zen-gold/40" />
              <div className="w-1.5 h-1.5 rounded-full bg-zen-gold/30" style={{ animationDelay: "200ms" }} />
              <div className="w-1.5 h-1.5 rounded-full bg-zen-gold/20" style={{ animationDelay: "400ms" }} />
            </div>
          )}

          {/* AI + Buttons (only after intro) */}
          {validationIntro === 'done' && (
            <>
              {/* AI loading skeleton */}
              {validationLoading && !validationText && !validationError && (
                <div className="w-full max-w-md animate-fadeUp">
                  <div className="rounded-xl border border-zen-gold/15 bg-white/[0.02] p-5 md:p-6">
                    <div className="flex items-center gap-2.5 mb-4">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-zen-gold/70">
                        <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                      <span className="text-zen-gold/85 text-sm font-semibold tracking-wide animate-pulse">
                        {t("tarot.sensing")}
                      </span>
                    </div>
                    {/* Skeleton lines */}
                    <div className="space-y-3">
                      <div className="h-3 w-[85%] bg-white/[0.06] rounded animate-pulse" />
                      <div className="h-3 w-[92%] bg-white/[0.05] rounded animate-pulse"
                           style={{ animationDelay: "150ms" }} />
                      <div className="h-3 w-[78%] bg-white/[0.04] rounded animate-pulse"
                           style={{ animationDelay: "300ms" }} />
                      <div className="h-3 w-[65%] bg-white/[0.04] rounded animate-pulse"
                           style={{ animationDelay: "450ms" }} />
                    </div>
                    {/* Hint text */}
                    <p className="text-white/25 text-[11px] mt-4 tracking-wide text-center">
                      {t("tarot.readingVerificationCards")}
                    </p>
                  </div>
                </div>
              )}

              {/* Error state */}
              {validationError && !validationText && (
                <div className="w-full max-w-md mb-6 animate-fadeUp">
                  <div className="rounded-xl border border-zen-gold/20 bg-white/[0.03] p-5 md:p-6 text-center">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
                      className="text-zen-gold/50 mx-auto mb-3">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <p className="text-white/70 text-sm mb-2">
                      {t("tarot.connectionInterrupted")}
                    </p>
                    <p className="text-white/40 text-xs mb-5">
                      {validationError.code === "MODEL_UNAVAILABLE"
                        ? t(readingErrorMessageKey(validationError.code))
                        : t("tarot.connectionError")}
                    </p>
                    <button
                      onClick={handleValidationRetry}
                      className="px-6 py-2.5 rounded-full border border-zen-gold/30
                                 bg-zen-gold/[0.08] text-zen-gold/90 text-sm tracking-wider
                                 hover:bg-zen-gold/[0.15] hover:border-zen-gold/50
                                 transition-all duration-300"
                    >
                      {t("tarot.retrySensing")}
                    </button>
                  </div>
                </div>
              )}

              {/* AI validation text */}
              {validationText && (
                <div className="w-full max-w-md mb-6 animate-fadeUp">
                  <div className="rounded-xl border border-zen-gold/25 bg-gradient-to-b from-zen-gold/[0.04] to-transparent p-5 md:p-6">
                    <div className="flex items-center gap-2.5 mb-4">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-zen-gold/70">
                        <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                      <span className="text-zen-gold/85 text-sm font-semibold tracking-wide">
                        {t("tarot.yourCurrentState")}
                      </span>
                    </div>
                    <div className="text-white/80 text-sm leading-[1.9] whitespace-pre-line">
                      {validationText}
                    </div>
                  </div>
                </div>
              )}

              {/* Action buttons */}
              {validationText && !validationLoading && (
                <div className="flex flex-col sm:flex-row gap-3 items-center">
                  <button
                    onClick={handleValidationMatch}
                    className="px-7 py-3 rounded-full border border-zen-gold/35
                               bg-gradient-to-r from-zen-gold/[0.08] to-zen-gold/[0.02]
                               text-zen-gold/90 text-sm tracking-[1px]
                               hover:border-zen-gold/60 hover:scale-[1.02]
                               transition-all duration-300"
                  >
                    {t("tarot.matchesContinue")}
                  </button>
                  <button
                    onClick={handleValidationRetry}
                    className="px-7 py-3 rounded-full border border-white/15
                               bg-white/[0.03] text-white/60 text-sm tracking-[1px]
                               hover:bg-white/[0.08] hover:text-white/80
                               transition-all duration-300"
                  >
                    {t("tarot.doesntMatch")}
                  </button>
                </div>
              )}
            </>
          )}

          {/* Back to category button */}
          {validationIntro === 'done' && (
            <button
              onClick={() => {
                abortValidation.current?.abort();
                setValidationLoading(false);
                setValidationError(null);
                setValidationText("");
                setStep("category");
              }}
              className="mt-6 text-white/30 text-xs tracking-wider
                         hover:text-white/55 transition-colors duration-300"
            >
              {t("tarot.changeQuestion")}
            </button>
          )}
        </div>
      )}

      {/* ═══ Step 3: Spread Selection ═══ */}
      {step === "spreadSelect" && (
        <div className="animate-fadeUp w-full max-w-2xl">
          <p className="text-center text-white/50 text-sm tracking-wider mb-8">
            {t("tarot.chooseBestSpread")}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {spreadOrder.map((sid) => {
              const sp = TAROT_SPREADS[sid];
              const detail = TAROT_SPREAD_DETAILS.find((d) => d.slug === sid);
              const isRecommended = recommended === sid;
              return (
                <button
                  key={sid}
                  onClick={() => handleSpreadSelect(sid)}
                  className="group relative p-5 rounded-xl text-left
                             border border-white/5 hover:border-zen-gold/30
                             bg-white/[0.02] hover:bg-zen-gold/[0.05]
                             transition-all duration-300"
                >
                  {isRecommended && (
                    <span className="absolute -top-2 right-3 px-2 py-0.5 text-[10px] tracking-wider
                                     bg-zen-gold/20 border border-zen-gold/30 rounded-full text-zen-gold/90">
                      {t("tarot.recommendedTag")}
                    </span>
                  )}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-white/85 text-sm group-hover:text-zen-gold/90 transition-colors font-light tracking-wider">
                        {sp.name[sLang]}
                      </div>
                      <div className="text-white/35 text-xs mt-0.5">{sp.name[sLang === "zh" ? "en" : "zh"]}</div>
                      {detail && (
                        <div className="text-white/45 text-xs mt-2 leading-relaxed">
                          {detail.desc[lang]}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col items-center gap-0.5 shrink-0">
                      <span className="text-xl text-zen-gold/60 font-light">{sp.count}</span>
                      <span className="text-white/30 text-[10px]">{t("tarot.cardUnit")}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ═══ Step 4: Draw (fan) ═══ */}
      {step === "draw" && spread && phase === "draw" && (
        <DrawPhase
          spread={{ id: selectedSpreadId!, count: spread.count }}
          deck={deck}
          drawn={drawn}
          onDrawCard={handleDrawCard}
          onComplete={handleDrawComplete}
          positionLabels={getPositionLabels()}
          spreadDisplayName={spread.name[sLang]}
          cardBackSrc={TAROT_CARD_BACK}
        />
      )}

      {/* ═══ Step 5: Result ═══ */}
      {step === "draw" && spread && phase === "result" && (
        <ResultPhase
          spread={{ id: selectedSpreadId!, count: spread.count, name: spread.name[sLang], nameEn: spread.name.en }}
          drawn={drawn.map(toOshoCard)}
          flippedCount={flippedCount}
          copied={copied}
          topic={question}
          onFlipped={() => setFlippedCount((p) => p + 1)}
          onCopyPrompt={handleCopyPrompt}
          onReset={handleReset}
          positionLabels={getPositionLabels()}
          customRenderCard={customRenderCard}
          buildApiBody={buildApiBody}
          customCardNames={drawn.map((c) => getTarotCardDisplayName(c, i18n.language))}
          customLayout={TAROT_LAYOUTS[selectedSpreadId!]}
          deckType="tarot"
          reversedIndices={reversedStates}
          drawFollowUpCard={drawFollowUpCard}
        />
      )}
    </div>
  );
}
