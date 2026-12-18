import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // A page visited in the last 30 seconds opens instantly from memory when you go back to it.
    // Any save (a server action) clears this, so nobody sees their own change missing.
    staleTimes: { dynamic: 30 },
  },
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
