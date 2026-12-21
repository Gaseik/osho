import type { Metadata } from "next";

// Personal settings stored in the visitor's browser: nothing to index.
export const metadata: Metadata = {
  robots: { index: false, follow: true },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
