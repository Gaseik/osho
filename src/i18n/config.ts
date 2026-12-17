import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import enTranslation from '../locales/en.json';
import zhTWTranslation from '../locales/zh-TW.json';
import jaTranslation from '../locales/ja.json';
import koTranslation from '../locales/ko.json';

const resources = {
  en: {
    translation: enTranslation
  },
  'zh-TW': {
    translation: zhTWTranslation
  },
  ja: {
    translation: jaTranslation
  },
  ko: {
    translation: koTranslation
  }
};

export const LANGUAGE_OPTIONS = [
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
] as const;

/**
 * Map i18n language code to card data key.
 * Card data only has "en" and "zh" keys, so ja/ko fall back to "en".
 */
export function getCardDataLang(lang: string): 'en' | 'zh' {
  return lang === 'zh-TW' ? 'zh' : 'en';
}

/**
 * Map i18n language code to spread/position data key.
 * Spread data has "en", "zh", "ko", "ja" keys.
 */
export function getSpreadLang(lang: string): 'en' | 'zh' | 'ko' | 'ja' {
  if (lang === 'zh-TW') return 'zh';
  if (lang === 'ko') return 'ko';
  if (lang === 'ja') return 'ja';
  return 'en';
}

const SUPPORTED_LANGS = ['zh-TW', 'en', 'ja', 'ko'];
const DEFAULT_LANG = 'zh-TW';
const CRAWLER_UA = /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|google-inspectiontool/i;
// CUBOT is an Android phone brand, not a crawler.
const NOT_CRAWLER_UA = /cubot/i;

function isCrawler(userAgent: string) {
  return CRAWLER_UA.test(userAgent) && !NOT_CRAWLER_UA.test(userAgent);
}

// The detector is not registered as a plugin: Node 21+ also defines
// navigator.language ("en-US"), which made the server render English.
// Server and first client render both use DEFAULT_LANG so hydration matches.
i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: DEFAULT_LANG,
    fallbackLng: DEFAULT_LANG,
    supportedLngs: SUPPORTED_LANGS,
    interpolation: {
      escapeValue: false // react already safes from xss
    }
  });

/**
 * Switch to the visitor's saved or browser language. Call after hydration.
 * Crawlers ignore the browser language, so they keep the default one and
 * match the HTML and its metadata. A saved choice always wins.
 */
export function applyVisitorLanguage() {
  const detector = new LanguageDetector(i18n.services, {
    order: ['localStorage', 'navigator'],
    lookupLocalStorage: 'i18nextLng',
    caches: ['localStorage'],
  });
  i18n.on('languageChanged', (lng) => detector.cacheUserLanguage(lng));

  const detected = detector.detect(
    isCrawler(navigator.userAgent) ? ['localStorage'] : undefined
  );
  if (detected?.length) i18n.changeLanguage(detected as string);
}

export default i18n;
