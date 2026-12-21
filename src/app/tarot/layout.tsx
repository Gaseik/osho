import type { Metadata } from "next";
import { pageMetadata } from "../../lib/site";

export const metadata: Metadata = pageMetadata(
  "線上塔羅牌占卜・AI 解讀 | 洞見",
  "免費線上塔羅牌占卜。說出你的問題，選擇牌陣抽牌，AI 即時解讀正逆位牌義，給你具體可行的建議。"
);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
