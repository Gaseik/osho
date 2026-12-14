// Prompt building blocks shared by /api/reading and /api/reading/follow-up.

export interface CardInfo {
  position: string;
  nameZh: string;
  nameEn: string;
  meaningZh: string;
  meaningEn: string;
}

export interface UserProfileInfo {
  name?: string;
  gender?: string;
  age?: string;
  readingStyle?: string;
}

export type PromptLang = 'zh' | 'en' | 'ko' | 'ja';

export function getPromptLang(locale: string): PromptLang {
  if (locale.startsWith('zh')) return 'zh';
  if (locale === 'ko') return 'ko';
  if (locale === 'ja') return 'ja';
  return 'en';
}

export function getLanguageInstruction(lang: PromptLang): string {
  switch (lang) {
    case 'zh':
      return `\n\n## Language\nRespond entirely in Traditional Chinese (繁體中文).`;
    case 'ko':
      return `\n\n## Language\nIMPORTANT: You MUST respond entirely in Korean (한국어). Keep the section headings in Chinese characters (## 牌意解讀, ## 牌面解析, ## 深層洞察, ## 具體指引, ## 靜心提醒, ## 解答), but write ALL content, analysis, and advice in Korean. Do NOT respond in English or Chinese.`;
    case 'ja':
      return `\n\n## Language\nIMPORTANT: You MUST respond entirely in Japanese (日本語). Keep the section headings in Chinese characters (## 牌意解讀, ## 牌面解析, ## 深層洞察, ## 具體指引, ## 靜心提醒, ## 解答), but write ALL content, analysis, and advice in Japanese. Do NOT respond in English or Chinese.`;
    default:
      return `\n\n## Language\nRespond entirely in English.`;
  }
}

export const STYLE_INSTRUCTIONS: Record<PromptLang, Record<string, string>> = {
  zh: {
    natural: "",
    warm: "\n\n解讀風格要求：用溫暖、鼓勵的語氣。多給予正向支持和肯定，即使是挑戰性的牌面也要找到光明面。語氣像一個溫柔的朋友在安慰和打氣。",
    intuitive: "\n\n解讀風格要求：用直覺性、靈性的語氣。強調能量流動、內在感受和深層連結。可以使用意象和隱喻，讓解讀帶有靈性的深度和詩意。",
    rational: "\n\n解讀風格要求：用理性、務實的語氣。著重邏輯分析和具體行動建議。少用抽象比喻，多用清晰的因果關係和可操作的步驟。像一個理性的顧問在給建議。",
  },
  en: {
    natural: "",
    warm: "\n\nReading style: Use a warm, encouraging tone. Offer positive support and affirmation. Even with challenging cards, find the silver lining. Sound like a caring friend offering comfort and motivation.",
    intuitive: "\n\nReading style: Use an intuitive, spiritual tone. Emphasize energy flow, inner feelings, and deep connections. Use imagery and metaphors to bring spiritual depth and poetic quality to the reading.",
    rational: "\n\nReading style: Use a rational, practical tone. Focus on logical analysis and concrete action steps. Minimize abstract metaphors, emphasize clear cause-and-effect and actionable advice. Sound like a pragmatic advisor.",
  },
  ko: {
    natural: "",
    warm: "\n\n리딩 스타일: 따뜻하고 격려하는 톤으로. 긍정적인 지지와 확인을 제공하세요. 도전적인 카드에서도 희망을 찾으세요. 따뜻한 친구처럼 위로하고 응원하는 느낌으로.",
    intuitive: "\n\n리딩 스타일: 직관적이고 영적인 톤으로. 에너지의 흐름, 내면의 감정, 깊은 연결을 강조하세요. 이미지와 은유를 사용하여 영적인 깊이와 시적인 아름다움을 더하세요.",
    rational: "\n\n리딩 스타일: 이성적이고 실용적인 톤으로. 논리적 분석과 구체적 행동 조언에 집중하세요. 추상적 비유를 줄이고, 명확한 인과관계와 실행 가능한 단계를 제시하세요.",
  },
  ja: {
    natural: "",
    warm: "\n\nリーディングスタイル：温かく励ましのあるトーンで。ポジティブなサポートと肯定を提供してください。チャレンジングなカードでも希望を見つけてください。思いやりのある友人のように。",
    intuitive: "\n\nリーディングスタイル：直感的でスピリチュアルなトーンで。エネルギーの流れ、内なる感情、深いつながりを強調してください。イメージとメタファーを使って深みを加えてください。",
    rational: "\n\nリーディングスタイル：理性的で実用的なトーンで。論理的分析と具体的なアクションステップに焦点を当ててください。明確な因果関係と実行可能なアドバイスを強調してください。",
  },
};

export function buildUserContext(profile: UserProfileInfo, lang: PromptLang): string {
  const labels: Record<PromptLang, { name: string; gender: string; age: string; ageUnit: string; intro: string; genders: Record<string, string> }> = {
    zh: { name: "稱呼", gender: "性別", age: "年齡", ageUnit: " 歲", intro: "請根據用戶的背景資訊，讓解讀更加個人化和貼近。", genders: { male: "男性", female: "女性", other: "其他" } },
    en: { name: "Name", gender: "Gender", age: "Age", ageUnit: "", intro: "Please personalize the reading based on the user's background.", genders: { male: "Male", female: "Female", other: "Other" } },
    ko: { name: "이름", gender: "성별", age: "나이", ageUnit: "세", intro: "사용자의 배경 정보를 바탕으로 더 개인화된 리딩을 해주세요.", genders: { male: "남성", female: "여성", other: "기타" } },
    ja: { name: "名前", gender: "性別", age: "年齢", ageUnit: "歳", intro: "ユーザーの背景情報に基づいて、よりパーソナライズされたリーディングを提供してください。", genders: { male: "男性", female: "女性", other: "その他" } },
  };
  const l = labels[lang];
  const parts: string[] = [];
  if (profile.name) parts.push(`${l.name}: ${profile.name}`);
  if (profile.gender) parts.push(`${l.gender}: ${l.genders[profile.gender] || profile.gender}`);
  if (profile.age) parts.push(`${l.age}: ${profile.age}${l.ageUnit}`);
  const styleInstruction = STYLE_INSTRUCTIONS[lang]?.[profile.readingStyle || "natural"] || "";
  if (parts.length === 0 && !styleInstruction) return "";
  const userInfo = parts.length > 0
    ? `\n\n${lang === 'zh' ? '用戶資訊' : lang === 'ko' ? '사용자 정보' : lang === 'ja' ? 'ユーザー情報' : 'User info'}:\n${parts.join("\n")}\n${l.intro}`
    : "";
  return `${userInfo}${styleInstruction}`;
}
