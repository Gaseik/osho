"use client";

import { useEffect } from "react";
import { I18nextProvider } from "react-i18next";
import i18n, { applyVisitorLanguage } from "../i18n/config";
import DynamicMeta from "./DynamicMeta";

export default function I18nProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const handleLanguageChanged = (lng: string) => {
      document.documentElement.lang = lng;
    };
    i18n.on("languageChanged", handleLanguageChanged);
    applyVisitorLanguage();
    return () => {
      i18n.off("languageChanged", handleLanguageChanged);
    };
  }, []);

  return (
    <I18nextProvider i18n={i18n}>
      <DynamicMeta />
      {children}
    </I18nextProvider>
  );
}
