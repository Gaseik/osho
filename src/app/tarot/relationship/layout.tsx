import type { Metadata } from "next";
import { pageMetadata } from "../../../lib/site";

export const metadata: Metadata = pageMetadata(
  "關係牌陣塔羅占卜・感情與人際 | 洞見",
  "探索兩人之間的動態：你的能量、對方的能量，以及你們之間的連結。免費線上塔羅抽牌，AI 即時解讀。"
);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
