import js from "@eslint/js";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  js.configs.recommended,
  ...nextVitals,
  ...nextTypescript,
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      ".firecrawl/**",
      "output/**",
      "test-results/**",
      ".worktrees/**",
      "tmp/**",
    ],
  },
];

export default config;
