import type { Metadata } from "next";
import { pageMetadata } from "../../../lib/site";

export const metadata: Metadata = pageMetadata(
  "凱爾特十字塔羅占卜・十張牌深度解析 | 洞見",
  "最經典的十牌陣，深入洞察你的處境、挑戰與結果。免費線上塔羅抽牌，AI 即時解讀。"
);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
