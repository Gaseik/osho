import type { Metadata } from "next";

// Intermediate steps of the guided flow; /reading is the entry point.
export const metadata: Metadata = {
  robots: { index: false, follow: true },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
