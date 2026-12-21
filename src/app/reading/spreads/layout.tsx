import type { Metadata } from "next";
import { pageMetadata } from "../../../lib/site";

export const metadata: Metadata = pageMetadata(
  "選擇禪卡牌陣・線上抽牌 | 洞見",
  "從 9 種奧修禪卡牌陣中選擇最適合你問題的一種，開始線上抽牌，AI 即時解讀。"
);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
