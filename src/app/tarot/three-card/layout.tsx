import type { Metadata } from "next";
import { pageMetadata } from "../../../lib/site";

export const metadata: Metadata = pageMetadata(
  "三牌陣塔羅占卜・過去現在未來 | 洞見",
  "過去、現在、未來三張牌，看清你旅程的時間軸。免費線上塔羅抽牌，AI 即時解讀。"
);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
