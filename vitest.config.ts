import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [],
  test: {
    globals: true,
    // Oxlint misses Effect tests registered through layer callbacks.
    expect: { requireAssertions: true },
    environment: "node",
    maxWorkers: 4,
    coverage: { provider: "v8", reporter: ["text", "json", "html"], reportsDirectory: "coverage" },
    include: ["packages/**/*.test.ts", "packages/**/*.test.tsx"],
    setupFiles: ["vitest.setup.ts"],
  },
});
