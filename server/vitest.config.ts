import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    testTimeout: 20_000,
    hookTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/index.ts", "src/cli/**"],
      reporter: ["text-summary", "text", "lcov", "json-summary"],
      thresholds: { lines: 70, statements: 70, functions: 70, branches: 60 },
    },
  },
});
