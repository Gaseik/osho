import type { Metadata } from "next";
import { pageMetadata } from "../../../lib/site";

export const metadata: Metadata = pageMetadata(
  "單牌塔羅占卜・線上抽一張牌 | 洞見",
  "抽一張塔羅牌，為你目前的處境或問題獲得清晰、聚焦的訊息。免費線上抽牌，AI 即時解讀。"
);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
