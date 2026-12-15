import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      // Card 23 used the slug "fire-ace", which did not match its image file.
      // Keep the old URL working for existing links and search results.
      {
        source: "/cards/fire-ace",
        destination: "/cards/the-source",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
