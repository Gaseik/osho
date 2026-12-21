import type { MetadataRoute } from "next";
import { CARD_DETAILS } from "../data/cardDetails";
import { SPREAD_DETAILS } from "../data/spreadDetails";
import { allTarotCards, getTarotCardSlug } from "../data/tarot-cards";
import { TAROT_SPREAD_DETAILS } from "../data/tarot-spread-details";
import { SITE_URL } from "../lib/site";

// No lastModified: stamping every URL with the build time tells search
// engines everything changed on each deploy, which they learn to ignore.
function entries(paths: string[], priority: number): MetadataRoute.Sitemap {
  return paths.map((path) => ({ url: `${SITE_URL}${path}`, priority }));
}

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...entries([""], 1.0),
    ...entries(["/reading", "/tarot"], 0.9),
    ...entries(["/reading/spreads"], 0.8),
    ...entries(["/cards", "/spreads", "/tarot/cards", "/tarot/spreads"], 0.8),
    ...entries(
      ["/tarot/single", "/tarot/three-card", "/tarot/celtic-cross", "/tarot/relationship"],
      0.8
    ),
    ...entries(CARD_DETAILS.map((card) => `/cards/${card.slug}`), 0.7),
    ...entries(SPREAD_DETAILS.map((spread) => `/spreads/${spread.slug}`), 0.7),
    ...entries(allTarotCards.map((card) => `/tarot/cards/${getTarotCardSlug(card)}`), 0.7),
    ...entries(TAROT_SPREAD_DETAILS.map((spread) => `/tarot/spreads/${spread.slug}`), 0.7),
    ...entries(["/about-osho", "/about", "/contact"], 0.5),
  ];
}
