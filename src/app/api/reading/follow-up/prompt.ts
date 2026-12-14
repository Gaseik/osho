import type { ChatMessage } from "@/lib/groq";
import {
  getPromptLang,
  STYLE_INSTRUCTIONS,
  type CardInfo,
  type UserProfileInfo,
  type PromptLang,
} from "@/lib/readingPrompt";

export const MAX_FOLLOW_UPS = 3;
export const MAX_QUESTION_LENGTH = 200;
const MAX_READING_LENGTH = 8000;
const MAX_ANSWER_LENGTH = 2000;

export interface FollowUpTurnInput {
  question: string;
  card?: CardInfo;
  answer: string;
}

export interface FollowUpRequest {
  deckType: "osho" | "tarot";
  locale: string;
  spread: string;
  cards: CardInfo[];
  topic?: string;
  description?: string;
  reading: string;
  history: FollowUpTurnInput[];
  question: string;
  card?: CardInfo;
  userProfile?: UserProfileInfo;
}

const LANGUAGE_RULE: Record<PromptLang, string> = {
  zh: "Respond entirely in Traditional Chinese (繁體中文).",
  en: "Respond entirely in English.",
  ko: "You MUST respond entirely in Korean (한국어). Do NOT respond in Chinese or English.",
  ja: "You MUST respond entirely in Japanese (日本語). Do NOT respond in Chinese or English.",
};

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function cardLine(c: CardInfo, lang: PromptLang): string {
  return lang === "zh"
    ? `${c.position}：${c.nameZh}（${c.nameEn}）- ${c.meaningZh}`
    : `${c.position}: ${c.nameEn} - ${c.meaningEn}`;
}

function buildSystemPrompt(lang: PromptLang, deckType: FollowUpRequest["deckType"], readingStyle?: string): string {
  const deckName = deckType === "tarot" ? "tarot" : "Osho Zen Tarot";
  const style = STYLE_INSTRUCTIONS[lang]?.[readingStyle || "natural"] || "";

  return `You are the ${deckName} reader who just gave this person a full reading. Now they are asking a follow-up question about the same reading. Answer it like a wise, honest friend continuing the conversation.

Rules:
- Answer ONLY from the cards listed below. NEVER mention, name or invent any card that is not listed, and never say a card "appeared" or "came up" unless it is listed as newly drawn. Tie the answer back to their original question.
- Do NOT repeat or summarize the full reading. Go straight to what this follow-up needs.
- If a new card was drawn for this question: say what that card means for this specific question, and how it relates to the original cards.
- Be direct and honest. If the cards point to something they may not want to hear, say it gently but clearly. If the cards don't really speak to the question, say so instead of making things up.
- 3 to 5 sentences. Conversational tone. No headings, no bullet points, no lists, no greetings. You may use **bold** once for the single most important point.${style}

${LANGUAGE_RULE[lang]}`;
}

export function buildFollowUpMessages(req: FollowUpRequest): ChatMessage[] {
  const lang = getPromptLang(req.locale);
  const parts: string[] = [];

  parts.push(`Spread: ${req.spread}`);
  parts.push(`Cards:\n${req.cards.map((c) => cardLine(c, lang)).join("\n")}`);
  if (req.topic) parts.push(`Original question: ${req.topic}`);
  if (req.description) parts.push(`Their situation: ${req.description}`);

  const profile = req.userProfile;
  if (profile?.name) parts.push(`Their name: ${profile.name}`);

  parts.push(`The reading you gave:\n"""\n${clip(req.reading, MAX_READING_LENGTH)}\n"""`);

  req.history.forEach((turn, i) => {
    const drawn = turn.card ? `\n(Card drawn for this question: ${cardLine(turn.card, lang)})` : "";
    parts.push(`Follow-up ${i + 1}: ${turn.question}${drawn}\nYour answer: ${clip(turn.answer, MAX_ANSWER_LENGTH)}`);
  });

  const newCard = req.card
    ? `\nNew card drawn for this question: ${cardLine(req.card, lang)}`
    : "\n(No new card was drawn for this question. Answer from the original cards only.)";
  parts.push(`Now they ask: ${req.question}${newCard}`);

  return [
    { role: "system", content: buildSystemPrompt(lang, req.deckType, profile?.readingStyle) },
    { role: "user", content: parts.join("\n\n") },
  ];
}

function isCardInfo(v: unknown): v is CardInfo {
  if (!v || typeof v !== "object") return false;
  const c = v as Record<string, unknown>;
  return ["position", "nameZh", "nameEn", "meaningZh", "meaningEn"].every((k) => typeof c[k] === "string");
}

/** Validate an untrusted request body. Returns the typed body or null. */
export function parseFollowUpRequest(raw: unknown): FollowUpRequest | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;

  const question = typeof b.question === "string" ? b.question.trim() : "";
  if (!question || question.length > MAX_QUESTION_LENGTH) return null;
  if (typeof b.locale !== "string" || typeof b.spread !== "string") return null;
  if (typeof b.reading !== "string" || !b.reading.trim()) return null;
  if (!Array.isArray(b.cards) || b.cards.length === 0 || !b.cards.every(isCardInfo)) return null;
  if (!Array.isArray(b.history)) return null;
  if (b.card !== undefined && !isCardInfo(b.card)) return null;

  const history: FollowUpTurnInput[] = [];
  for (const t of b.history) {
    if (!t || typeof t !== "object") return null;
    const turn = t as Record<string, unknown>;
    if (typeof turn.question !== "string" || typeof turn.answer !== "string") return null;
    if (turn.card !== undefined && !isCardInfo(turn.card)) return null;
    history.push({
      question: clip(turn.question, MAX_QUESTION_LENGTH),
      answer: turn.answer,
      ...(turn.card ? { card: turn.card as CardInfo } : {}),
    });
  }

  return {
    deckType: b.deckType === "tarot" ? "tarot" : "osho",
    locale: b.locale,
    spread: b.spread,
    cards: b.cards as CardInfo[],
    topic: typeof b.topic === "string" ? b.topic : undefined,
    description: typeof b.description === "string" ? b.description : undefined,
    reading: b.reading,
    history,
    question,
    card: b.card as CardInfo | undefined,
    userProfile: b.userProfile && typeof b.userProfile === "object" ? (b.userProfile as UserProfileInfo) : undefined,
  };
}
