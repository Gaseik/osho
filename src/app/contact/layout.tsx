import type { Metadata } from "next";
import { pageMetadata } from "../../lib/site";

export const metadata: Metadata = pageMetadata(
  "聯絡我們 | 洞見",
  "對洞見有任何問題或建議，歡迎留言給我們。"
);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
