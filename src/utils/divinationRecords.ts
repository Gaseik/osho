export interface DivinationCard {
  id: number;
  name: string;
  nameZh: string;
  meaning: string;
}

export interface DivinationFollowUp {
  question: string;
  /** Card drawn for this question, if any */
  card?: DivinationCard;
  answer: string;
  createdAt: string;
}

export interface DivinationRecord {
  id: string;
  spreadId: string;
  spreadName: string;
  spreadNameEn: string;
  cards: DivinationCard[];
  question: string;
  aiReading: string;
  createdAt: string;
  review: string;
  reviewedAt: string | null;
  /** "osho" (default/undefined) or "tarot" for classic tarot readings */
  deckType?: "osho" | "tarot";
  /** Follow-up questions asked after the reading */
  followUps?: DivinationFollowUp[];
}

const STORAGE_KEY = "zen-divination-records";
const MAX_RECORDS = 100;

export function getRecords(): DivinationRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveRecord(record: DivinationRecord): void {
  const records = getRecords();
  records.unshift(record);
  // Auto-delete oldest records when exceeding limit
  while (records.length > MAX_RECORDS) {
    records.pop();
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

export function updateRecord(
  id: string,
  updates: Partial<Pick<DivinationRecord, "review" | "reviewedAt" | "followUps">>
): void {
  const records = getRecords();
  const idx = records.findIndex((r) => r.id === id);
  if (idx === -1) return;
  records[idx] = { ...records[idx], ...updates };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

export function deleteRecord(id: string): void {
  const records = getRecords().filter((r) => r.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Strip UI-only fields from follow-up turns before they go into storage. */
export function toRecordFollowUps(
  turns: { question: string; answer: string; createdAt: string; card?: { record: DivinationCard } }[]
): DivinationFollowUp[] {
  return turns.map((turn) => ({
    question: turn.question,
    answer: turn.answer,
    createdAt: turn.createdAt,
    ...(turn.card && { card: turn.card.record }),
  }));
}
