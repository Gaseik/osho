import type { Metadata } from "next";
import { pageMetadata } from "../../lib/site";

export const metadata: Metadata = pageMetadata(
  "什麼是奧修？奧修禪卡的由來與用法 | 洞見",
  "認識奧修與他的核心思想：靜心即生活、不帶評判的覺察、活在當下。了解奧修禪卡是什麼，以及如何使用。"
);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
