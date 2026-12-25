import cloudflare from "@cloudflare/oxlint-config";
import { recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "oxlint";

// Retain the preset's additional checks without its TypeScript and test exemptions.
const overrides = (cloudflare.overrides ?? []).map((override) => ({
  ...override,
  rules: Object.fromEntries(
    Object.entries(override.rules ?? {}).filter(([, severity]) => severity !== "off"),
  ),
}));

const testBlocks = ["it.effect", "platformIt.effect"];

type OxlintConfig = import("oxlint").OxlintConfig;
const config: OxlintConfig = defineConfig({
  extends: [{ ...cloudflare, overrides }, recommended],
  env: { ...cloudflare.env, builtin: true },
  globals: {
    URL: "readonly",
    console: "readonly",
    process: "readonly",
  },
  ignorePatterns: [
    "**/dist/**",
    "**/build/**",
    "**/coverage/**",
    "**/.tsbuildinfo",
    "**/node_modules/**",
    ".agents/**",
    ".dotai/**",
    ".pi/**",
    ".repos/**",
    ".sandbox/**",
    ".specs/**",
    ".tasks/**",
    "specs/**",
    "tmp/**",
  ],
  options: {
    ...cloudflare.options,
    denyWarnings: true,
    reportUnusedDisableDirectives: "error",
    typeAware: true,
  },
  plugins: [...(cloudflare.plugins ?? []), ...(recommended.plugins ?? [])],
  categories: {
    correctness: "error",
  },
  rules: {
    "no-unused-vars": "error",
    "typescript/await-thenable": ["error", { allowMixedPromiseArrays: false }],
    // Use the repository's import() aliases for erased types, keeping value imports separate.
    "typescript/consistent-type-imports": [
      "error",
      { prefer: "type-imports", disallowTypeAnnotations: false },
    ],
    "vitest/expect-expect": ["error", { additionalTestBlockFunctions: testBlocks }],
    "vitest/no-standalone-expect": ["error", { additionalTestBlockFunctions: testBlocks }],
    "no-empty": "error",
    "no-empty-function": "error",
    "no-eq-null": "error",
    "no-new-func": "error",
    "no-proto": "error",
    "no-var": "error",
    "prefer-const": "error",
    "prefer-object-has-own": "error",
    "import/no-amd": "error",
    "import/no-commonjs": "error",
    "import/no-cycle": "error",
    "import/no-dynamic-require": "error",
    "import/no-mutable-exports": "error",
    "import/no-self-import": "error",
    "oxc/no-const-enum": "error",
    "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
    "typescript/no-empty-object-type": "error",
    "typescript/no-explicit-any": "error",
    "typescript/no-non-null-assertion": "error",
    "typescript/no-unsafe-assignment": "error",
    "typescript/no-require-imports": "error",
    "typescript/no-var-requires": "error",
    "typescript/use-unknown-in-catch-callback-variable": "error",
    "unicorn/no-abusive-eslint-disable": "error",
    "unicorn/no-null": "error",
  },
});

export default config;
