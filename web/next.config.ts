import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  serverExternalPackages: ["pdfjs-dist"],
  // The nightly demo refresh reads the seed file at run time.
  outputFileTracingIncludes: {
    "/api/cron/refresh-demo": ["./prisma/seed/demo-data.sql"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
