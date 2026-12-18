import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen is per-user and protected by row level security, so nothing
  // is prerendered or shared between users.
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
