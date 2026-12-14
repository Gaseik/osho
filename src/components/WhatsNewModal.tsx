"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { sendGAEvent } from "@next/third-parties/google";
import { X } from "lucide-react";

// Bump this id for the next announcement: everyone sees the new one once.
const ANNOUNCEMENT_ID = "follow-up-2026-12";
const STORAGE_KEY = "zen-whats-new-seen";
const KOFI_URL = "https://ko-fi.com/I2I51TYYE8";

function hasSeen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === ANNOUNCEMENT_ID;
  } catch {
    return true; // storage blocked: never nag
  }
}

function markSeen() {
  try {
    localStorage.setItem(STORAGE_KEY, ANNOUNCEMENT_ID);
  } catch {
    // ignore
  }
}

export default function WhatsNewModal() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);

  // Client only, after the page has settled, and only once per announcement
  useEffect(() => {
    if (hasSeen()) return;
    const timer = setTimeout(() => {
      setOpen(true);
      sendGAEvent("event", "whats_new_shown", { announcement: ANNOUNCEMENT_ID });
    }, 800);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => {
    markSeen();
    setOpen(false);
  };

  if (!open) return null;

  const screenshot = i18n.language.startsWith("zh")
    ? "/assets/whats-new/follow-up-zh.png"
    : "/assets/whats-new/follow-up-en.png";

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fadeIn"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="whats-new-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[420px] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl
                   border border-zen-gold/25 bg-gradient-to-b from-zen-darker to-zen-dark
                   shadow-[0_0_60px_rgba(255,215,0,0.08)] animate-scaleIn font-serif"
      >
        <button
          onClick={close}
          aria-label={t("whatsNew.close")}
          className="absolute top-3 right-3 w-8 h-8 rounded-full flex items-center justify-center
                     text-white/40 hover:text-white/80 hover:bg-white/[0.06] transition-colors"
        >
          <X size={16} />
        </button>

        <div className="px-6 pt-6 pb-5 text-center">
          <span className="inline-block px-2.5 py-0.5 rounded-full border border-zen-gold/30 bg-zen-gold/[0.08]
                           text-[10px] tracking-[0.2em] text-zen-gold/90">
            ✦ {t("whatsNew.badge")}
          </span>
          <h2 id="whats-new-title" className="mt-3 text-xl text-white/90 tracking-wider font-light">
            {t("whatsNew.title")}
          </h2>
          <p className="mt-2 text-[13px] text-white/55 leading-relaxed">
            {t("whatsNew.body")}
          </p>

          {/* Screenshot of the feature, in the reader's language */}
          <div className="mt-4 rounded-xl overflow-hidden border border-white/10 bg-zen-dark">
            <img
              src={screenshot}
              alt={t("whatsNew.screenshotAlt")}
              width={500}
              height={500}
              className="block w-full h-auto max-h-[38dvh] object-cover object-top"
            />
          </div>

          <button
            onClick={close}
            className="mt-5 w-full py-2.5 rounded-lg bg-zen-gold/[0.85] text-zen-dark text-sm font-semibold
                       tracking-wider hover:bg-zen-gold transition-colors"
          >
            {t("whatsNew.gotIt")}
          </button>
        </div>

        {/* Support */}
        <div className="px-6 py-4 border-t border-white/[0.06] bg-white/[0.02] text-center">
          <p className="text-[11px] text-white/45 leading-relaxed mb-2.5">{t("whatsNew.support")}</p>
          <a
            href={KOFI_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block"
            onClick={() => sendGAEvent("event", "kofi_click", { location: "whats_new" })}
          >
            <img
              width={143}
              height={36}
              style={{ border: 0, height: 36, width: 143 }}
              src="https://storage.ko-fi.com/cdn/kofi3.png?v=6"
              alt="Buy Me a Coffee at ko-fi.com"
            />
          </a>
        </div>
      </div>
    </div>,
    document.body
  );
}
