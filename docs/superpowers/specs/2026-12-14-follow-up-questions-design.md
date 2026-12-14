# 追問功能設計（Follow-up Questions）

日期：2026-12-14

## 目的

AI 解讀完成後，使用者常常還想針對同一次抽牌多問一點（「那我該主動聯絡他嗎？」）。
目前只能重新占卜。這個功能讓使用者在同一次占卜裡追問最多 3 次，
每次可以只打字問，或抽一張牌再問；同時控制 Groq 的用量不要暴增
（目前每天約 30 人以下使用）。

## 目標

- 解讀完成後，結果下方出現像聊天一樣的追問區，每次占卜最多 3 次追問。
- 每次追問由使用者選：
  - **只打字問**：AI 依原本抽到的牌回答。
  - **抽一張牌再問**：從牌堆剩下的牌抽一張（塔羅含正逆位），AI 用新牌＋原本的牌回答。
- 回答短（3–5 句），對話語氣，不用主解讀的 `##` 大標題格式。
- 奧修牌與經典塔羅主流程都有：`/reading/[spreadId]` 和 `/tarot`（兩者都用 `ResultPhase`）。
- 追問的問答存進占卜紀錄，紀錄詳情頁可以看到。
- 四種語言（zh-TW / en / ko / ja）都支援，AI 用目前語言回答。

## 非目標

- 不做無限聊天；第 3 次追問後追問區關閉。
- 不改主解讀的 prompt、格式或流程。
- 不動塔羅既有的「確認牌」功能（`TarotReadingPage` 的 clarifier）。
- `TarotReadingPage`（`/tarot/single`、`/tarot/three-card` 等，只從牌陣百科連進去的次要頁面）這次不加追問。〔我的判斷：主流量走 `ResultPhase`，先做主流程，之後要加再接同一個元件。〕
- 不做持久化的伺服器端限流（資料庫 / KV）；沿用現有記憶體計數。

## 反目標（做了也算失敗的情況）

- 追問把用量推到主解讀的 2–3 倍（例如每次重送完整主 prompt）。
- 追問回答變成又一篇帶大標題的長報告。
- 追問相關的改動讓主解讀壞掉或行為改變。

## 限制

- **每日上限**：`DAILY_LIMIT` 從 10 改為 **18**，主解讀與追問**共用**同一個每 IP 計數
  （一次完整占卜＝1 解讀＋3 追問＝4 次）。計數仍是記憶體內、冷啟動歸零、各 instance 各自計，
  只擋一般使用者。
- **每次占卜最多 3 次追問**：伺服器無狀態檢查——請求帶的歷史追問已有 3 則就拒絕。
  （可被竄改歷史繞過，可接受。）
- Groq API 無狀態，每次追問要重送上下文，所以上下文必須精簡：
  牌＋原問題＋原解讀＋前面的追問問答＋短的追問指示。預估每次約 2–3k tokens，
  3 次追問合計約 7.5k（相對直接延續主 prompt 約 17k）。

## 做法比較

| 做法 | 內容 | 取捨 |
|---|---|---|
| **A. 新開 `/api/reading/follow-up`（採用）** | Groq 呼叫、模型 fallback、錯誤處理、限流抽到共用模組，兩支 route 共用；追問有自己的短 prompt | 主解讀完全隔離、追問好調整；要先搬一次程式碼 |
| B. 在 `/api/reading` 加 `followUp` 分支 | 像 `validation` 一樣多一個模式 | 改最少；但檔案已 764 行、4 種模式，容易誤傷主解讀 |
| 直接延續主對話（重送完整主 prompt） | 最像一般 AI chat 的實作 | 用量約 2 倍以上，回答容易又變長篇格式；否決 |

使用者選擇 A。

## 設計

### 後端

1. **抽共用模組** `src/lib/groq.ts`（名稱可調）：從 `src/app/api/reading/route.ts` 搬出
   `MODEL_CHAIN`、`createCompletionWithFallback`、`openContentStream`、錯誤類別、
   `errorResponse`、`handleGroqError`、限流（`checkRateLimit`、`DAILY_LIMIT`）、
   CORS（`isAllowedOrigin`），以及把 iterator 包成串流 `Response` 的部分。
   `rateLimitMap` 必須是同一個模組層級實例，兩支 route 才會共用計數。
   主解讀 route 改為 import，**行為不變**（除了上限 10→18）。
2. **新 route** `src/app/api/reading/follow-up/route.ts`，`POST`，回傳純文字串流（同主解讀）。
   請求內容：
   ```ts
   {
     deckType: "osho" | "tarot";
     locale: string;
     spread: string;                 // 牌陣顯示名稱
     cards: CardInfo[];              // 原本的牌（同主解讀格式）
     topic?: string;                 // 原問題
     description?: string;
     reading: string;                // 原 AI 解讀全文
     history: { question: string; card?: CardInfo; answer: string }[]; // 前面的追問，最多 2 則
     question: string;               // 這次的追問
     card?: CardInfo;                // 這次抽的新牌（若有）
     userProfile?: UserProfileInfo;  // 沿用稱呼 / 語氣
   }
   ```
   驗證：缺欄位 → 400；`history.length >= 3` → 400 `FOLLOW_UP_LIMIT`；
   `question` 上限 200 字、`reading` 上限約 8000 字（超過截斷），避免 token 失控。
   順序：CORS → 欄位驗證（含 3 次上限）→ 限流計數 → Groq。〔我的判斷：被拒的請求不扣額度。〕
3. **追問 prompt**：system 訊息放短指示，user 訊息放上下文＋問題。指示重點：
   - 你是剛剛做這次解讀的占卜師，接著回答使用者的追問。
   - 只根據這次的牌（含新抽的牌）回答，回扣使用者的原問題；不要重講整篇解讀。
   - 有新抽的牌：說明這張牌對這個追問的意思，以及它和原本牌面的關係。
   - 3–5 句、對話語氣、不用標題、不用條列；誠實直接（沿用主解讀的語氣原則）。
   - 語言指示沿用 `getLanguageInstruction` 的精神，但不要求保留中文標題。
   - 套用使用者的 readingStyle（沿用 `STYLE_INSTRUCTIONS`）。
   `max_tokens` 1500（帳號主力是 gpt-oss 這類 reasoning 模型，reasoning tokens 也算在內；實際長度由「3–5 句」控制）、`temperature` 0.8，走同一條模型 fallback。

### 前端

1. **`FollowUpSection` 元件**（新檔）：顯示在 `ResultPhase` 解讀完成（`aiState === "done"`）之後、
   儲存按鈕附近。內容：
   - 對話泡泡列表：使用者問題（有抽牌就附小卡圖＋牌名，塔羅標正逆位）、AI 回答（用 `MarkdownReading` 或純文字）。
   - 輸入框＋兩個按鈕：「送出」、「抽一張牌再問」。顯示「剩 N 次」。
   - 送出中顯示 loading、按鈕停用；第 3 次完成後隱藏輸入區，顯示已用完的提示。
   - 錯誤：沿用 `parseReadingError` / 既有錯誤文案；失敗那次不算次數，問題留在輸入框，抽到的牌也保留給重試。
   - 429（每日上限）顯示既有「今日次數已用完」訊息。
2. **抽牌**：`ResultPhase` 新增可選 prop `drawFollowUpCard?: (excludeIds) => FollowUpCard`。
   - 奧修（`/reading/[spreadId]`）：預設實作，從完整奧修牌堆中排除已抽過的（含前面追問抽的）隨機抽一張。
   - 塔羅（`TarotFlowPage`）：傳入塔羅版本，從塔羅牌堆排除已抽過的，隨機正逆位。
   - 抽牌是即時隨機，不需要再做扇形抽牌動畫；新牌可用簡單的翻牌/淡入呈現。〔我的判斷，視覺細節交給實作。〕
3. **API 請求組裝**：奧修沿用 `ResultPhase` 現有的 cards 組法；塔羅用 `TarotFlowPage` 的 `buildApiBody`
   取得 cards / spread / topic，再加上 reading、history、question、card。
4. **i18n**：新增追問相關文案到 `src/locales/{zh-TW,en,ko,ja}.json`。
5. **GA 事件**：`follow_up_sent`（帶 `with_card`、`deck_type`、`turn`），失敗沿用 `trackReadingError`。

### 占卜紀錄

- `DivinationRecord` 加可選欄位
  `followUps?: { question: string; card?: DivinationCard; answer: string; createdAt: string }[]`（舊紀錄不受影響）。
- 按「儲存」時連同目前的追問一起存；**儲存之後**才追問的，自動用 `updateRecord` 補進該筆紀錄
  （`updateRecord` 的可更新欄位要加上 `followUps`）。
- 紀錄詳情頁 `src/app/records/[id]/page.tsx` 在 AI 解讀下方顯示追問問答（唯讀）。

## 交給實作者決定

- 共用模組的檔名與切分方式。
- 追問區的視覺細節（泡泡樣式、小卡尺寸、動畫），須符合現有暗色金色風格。
- 追問 prompt 的確切措辭與四語版本。
- 驗證測試方式（專案目前沒有測試框架；至少在本機實測兩種牌組 × 兩種追問 × 一種非中文語言，並確認主解讀行為不變）。
