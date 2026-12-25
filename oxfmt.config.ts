import { defineConfig } from "oxfmt";

export default defineConfig({
  ignorePatterns: [
    ".agents/**",
    ".dotai/**",
    ".pi/**",
    ".repos/**",
    ".sandbox/**",
    ".tasks/**",
    "node_modules/**",
    "specs/**",
    "tmp/**",
  ],
});
