import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("../../apps/web/src", import.meta.url)) } },
  test: {
    include: ["test/**/*.test.ts"],
    // Hosted regressions take schema locks even when their transactions roll back.
    // Routine verification stays offline; opt in only against an isolated database.
    exclude: process.env.RUN_DATABASE_TESTS === "1" ? configDefaults.exclude : [...configDefaults.exclude, "test/**/*.integration.test.ts"],
    testTimeout: 30_000,
  },
});
