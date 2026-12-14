# 追問功能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 解讀完成後可聊天式追問最多 3 次（打字問／抽一張牌再問），奧修與塔羅主流程都有。

**Architecture:** Groq 共用邏輯抽到 `src/lib/groq.ts`，主解讀 route 與新的 `/api/reading/follow-up` 共用（含同一個限流計數）。前端新增 `FollowUpSection`，掛在 `ResultPhase` 解讀完成後；抽牌由各牌組透過 prop 提供。

**Tech Stack:** Next.js 16 App Router、React 18、Tailwind 3、groq-sdk、react-i18next。

**Spec:** `docs/superpowers/specs/2026-12-14-follow-up-questions-design.md`

## Global Constraints

- `DAILY_LIMIT = 18`，主解讀與追問共用每 IP 計數。
- 每次占卜最多 3 次追問；伺服器以 `history.length >= 3` 拒絕（400 `FOLLOW_UP_LIMIT`），被拒不扣額度。
- `question` ≤ 200 字；`reading` 超過 8000 字截斷。
- 追問 `max_tokens: 1500`、`temperature: 0.8`。〔帳號主力模型是 `openai/gpt-oss-120b` 這類 reasoning 模型，reasoning tokens 也吃 max_tokens；600 會燒光變空回應。實際用量由「3–5 句」的指示控制，max_tokens 只是上限。〕
- 主解讀行為除上限外不變。
- 不新增測試框架（專案沒有）；驗證用 `npx tsc --noEmit`、`yarn lint`、本機瀏覽器實測。〔我的判斷〕
- 不 commit / push，等使用者確認。

## Review Focus

1. 追問失敗（429 每日上限、503、網路斷）→ 問題與抽到的牌保留，可重試，不算次數。
2. 儲存紀錄後才追問 → 紀錄要自動補上追問。
3. 非中文語言（ja/ko/en）→ 回答語言正確、不出現中文標題。
4. 連點送出 → loading 時停用，不會送兩次。
5. 手機寬度（375px）→ 輸入區、兩個按鈕、小卡不擠壓變形。

---

### Task 1: 抽出 `src/lib/groq.ts`
- 從 `src/app/api/reading/route.ts` 搬出：`MODEL_CHAIN`、錯誤類別、`createCompletionWithFallback`（messages 型別放寬成 system/user/assistant）、`errorResponse`、`handleGroqError`、`DAILY_LIMIT`/`checkRateLimit`、`isAllowedOrigin`、`getClientIp(request)`、`streamCompletion(iterator, first, model, remaining): Response`、`requireGroqConfig(): Response | null`。
- `ReadingErrorCode` 加 `FOLLOW_UP_LIMIT`、`INVALID_REQUEST`。
- 主 route 改用 lib，跑 `npx tsc --noEmit` 通過。

### Task 2: `/api/reading/follow-up`
- `src/app/api/reading/follow-up/prompt.ts`：`buildFollowUpMessages(body): ChatMessage[]`（system＝追問指示＋風格＋語言；user＝牌、原問題、原解讀、歷史、這次問題、新牌）。
- `src/app/api/reading/follow-up/route.ts`：CORS → 驗證 → 限流 → Groq → 串流。
- 用 curl 打本機驗證 400 / 正常串流。

### Task 3: `FollowUpSection` + 抽牌
- `src/components/FollowUpSection.tsx`，props：
  ```ts
  { context: FollowUpContext; reading: string; drawCard: () => FollowUpDrawnCard;
    onTurnsChange: (turns: FollowUpTurn[]) => void }
  ```
- 型別放 `src/utils/followUp.ts`：`FollowUpContext`、`FollowUpDrawnCard { info: CardInfo; record: DivinationCard; name: string; reversed?: boolean; renderFace: () => ReactNode }`、`FollowUpTurn`。
- `ResultPhase` 新 prop `drawFollowUpCard?: (excludeIds: number[]) => FollowUpDrawnCard`；奧修預設從 `CARDS` 排除已抽。`TarotFlowPage` 傳入塔羅版本（隨機正逆位）。
- i18n 四語 `followUp.*`。

### Task 4: 紀錄
- `DivinationRecord.followUps?`；`updateRecord` 可更新 `followUps`；`ResultPhase` 記住 saved id，追問變動時補寫。
- `records/[id]` 顯示追問。

### Task 5: 瀏覽器實測與 UI 打磨（Review Focus 1–5 全跑一次）
