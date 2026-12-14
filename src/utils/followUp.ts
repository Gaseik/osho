import type { ReactNode } from "react";
import type { DivinationCard } from "./divinationRecords";

export const MAX_FOLLOW_UPS = 3;
export const MAX_FOLLOW_UP_QUESTION = 200;

/** Card as the reading API expects it (same shape as /api/reading). */
export interface ApiCardInfo {
  position: string;
  nameZh: string;
  nameEn: string;
  meaningZh: string;
  meaningEn: string;
}

/** Everything about the original reading a follow-up needs to send along. */
export interface FollowUpContext {
  deckType: "osho" | "tarot";
  spread: string;
  spreadId: string;
  cards: ApiCardInfo[];
  topic?: string;
  description?: string;
  userProfile?: unknown;
}

/** A card drawn for a follow-up question, in every shape the UI needs. */
export interface FollowUpDrawnCard {
  id: number;
  /** Localized display name */
  name: string;
  reversed?: boolean;
  /** Sent to the API */
  info: ApiCardInfo;
  /** Saved in the divination record */
  record: DivinationCard;
  /** Small card face */
  renderFace: () => ReactNode;
}

/** A completed follow-up exchange. */
export interface FollowUpTurn {
  question: string;
  card?: FollowUpDrawnCard;
  answer: string;
  createdAt: string;
}
