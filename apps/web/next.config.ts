import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";

// Secrets live in the monorepo-root .env (one file for web + worker). Variables already set by the
// host (Vercel) take precedence because loadEnvFile never overrides existing values.
const rootEnv = resolve(process.cwd(), "../../.env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: { staleTimes: { dynamic: 0, static: 30 } },
  transpilePackages: ["@signal/shared"],
  devIndicators: { position: "bottom-right" },
  serverExternalPackages: ["postgres", "sharp"],
  outputFileTracingRoot: resolve(process.cwd(), "../.."),
  turbopack: {
    root: resolve(process.cwd(), "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
