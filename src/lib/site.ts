/** Canonical production origin. Update this one place if the domain changes. */
export const SITE_URL = "https://osho-tarot.vercel.app";

/**
 * Title, description and complete sharing tags for one page.
 * Next.js replaces `openGraph` and `twitter` as a whole when a page sets
 * them, dropping the root layout's url and images, so set them all here.
 */
export function pageMetadata(title: string, description: string) {
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: "./",
      type: "website" as const,
      images: [{ url: "/opengraph-image", width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image" as const,
      title,
      description,
      images: ["/twitter-image"],
    },
  };
}
