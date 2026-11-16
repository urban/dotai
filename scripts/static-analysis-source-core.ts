/**
 * Parses authored source content to detect forbidden diagnostic directives and coverage gaps.
 * This exists so the executable source guard has one deterministic owner for these rules.
 * Use through `static-analysis-source.ts`.
 */
import { parseSync } from "oxc-parser";

type ParsedComment = {
  readonly start: number;
  readonly value: string;
};

export type SourceFile = {
  readonly content: string;
  readonly path: string;
};

export type SourceViolation = {
  readonly location: string;
  readonly message: string;
};

const sourceFilePattern = /\.[cm]?[jt]sx?$/u;
const typedFilePattern = /\.[cm]?tsx?$/u;
const rootToolFiles = new Set([
  "oxfmt.config.ts",
  "oxlint.config.ts",
  "packages/website/vite.config.ts",
  "vitest.config.ts",
  "vitest.setup.ts",
]);

const forbiddenDirectives = [
  "@effect-diagnostics",
  "@ts-ignore",
  "@ts-expect-error",
  "@ts-nocheck",
  "oxlint-disable",
  "oxlint-enable",
  "eslint-disable",
  "eslint-enable",
];

const isCoveredByTypeScript = (path: string) =>
  (path.startsWith("packages/core/src/") && path.endsWith(".ts")) ||
  (path.startsWith("packages/core/test/") && path.endsWith(".ts")) ||
  (path.startsWith("packages/cli/src/") && path.endsWith(".ts")) ||
  (path.startsWith("packages/cli/test/") && path.endsWith(".ts")) ||
  (path.startsWith("packages/website/src/") && typedFilePattern.test(path)) ||
  (path.startsWith("scripts/") && path.endsWith(".ts")) ||
  rootToolFiles.has(path);

const coverageViolations = ({ path }: SourceFile) =>
  typedFilePattern.test(path) && !isCoveredByTypeScript(path)
    ? [
        {
          location: path,
          message: "Authored TypeScript is not covered by a configured TypeScript project.",
        },
      ]
    : [];

const directiveViolations = ({ content, path }: SourceFile) =>
  sourceFilePattern.test(path)
    ? parseSync(path, content).comments.flatMap((comment: ParsedComment) =>
        forbiddenDirectives
          .filter((forbiddenDirective) => comment.value.toLowerCase().includes(forbiddenDirective))
          .map((forbiddenDirective) => ({
            location: `${path}:${content.slice(0, comment.start).split("\n").length}`,
            message: `Static-analysis directive ${JSON.stringify(forbiddenDirective)} is forbidden.`,
          })),
      )
    : [];

export const findSourceViolations = (
  authoredFiles: ReadonlyArray<SourceFile>,
): ReadonlyArray<SourceViolation> => [
  ...authoredFiles.flatMap((file) => coverageViolations(file)),
  ...authoredFiles.flatMap((file) => directiveViolations(file)),
];
