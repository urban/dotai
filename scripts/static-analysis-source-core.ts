/**
 * Checks authored imports, diagnostic directives and TypeScript project coverage.
 * This exists so the executable source guard has one deterministic owner for these rules.
 * Use through `static-analysis-source.ts`.
 */
import { parseSync, Visitor } from "oxc-parser";
import { workspaceImportCheck } from "./workspace-imports.ts";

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
  (path.startsWith("packages/cli/tools/") && path.endsWith(".ts")) ||
  (path.startsWith("packages/cli/test/") && path.endsWith(".ts")) ||
  (path.startsWith("packages/website/src/") && path.endsWith(".ts")) ||
  path === "packages/website/vite.config.ts" ||
  path === "packages/website/check.ts" ||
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

const syntaxViolations = (
  { content, path }: SourceFile,
  checkImport: ReturnType<typeof workspaceImportCheck>,
) => {
  if (!sourceFilePattern.test(path)) {
    return [];
  }
  const { comments, errors, program } = parseSync(path, content, { preserveParens: false });
  const location = (offset: number) => `${path}:${content.slice(0, offset).split("\n").length}`;
  const imports: Array<SourceViolation> = [];
  const check = (specifier: string, offset: number) => {
    const problem = checkImport(path, specifier);
    if (problem !== undefined) {
      imports.push({
        location: location(offset),
        message: `${JSON.stringify(specifier)} ${problem}`,
      });
    }
  };
  new Visitor({
    ImportDeclaration(node) {
      if (
        node.importKind === "type" ||
        node.specifiers.some(
          (specifier) => specifier.type === "ImportSpecifier" && specifier.importKind === "type",
        )
      ) {
        imports.push({
          location: location(node.start),
          message: "Use an import() type alias for type-only imports.",
        });
      }
      check(node.source.value, node.source.start);
    },
    ExportNamedDeclaration({ source }) {
      if (source?.value !== undefined) {
        check(source.value, source.start);
      }
    },
    ExportAllDeclaration({ source }) {
      check(source.value, source.start);
    },
    TSImportType({ source }) {
      check(source.value, source.start);
    },
    TSExternalModuleReference({ expression }) {
      check(expression.value, expression.start);
    },
    ImportExpression(node) {
      let source = node.source;
      while (
        source.type === "TSSatisfiesExpression" ||
        source.type === "TSAsExpression" ||
        source.type === "TSTypeAssertion" ||
        source.type === "TSNonNullExpression" ||
        source.type === "TSInstantiationExpression"
      ) {
        source = source.expression;
      }
      if (source.type === "Literal" && typeof source.value === "string") {
        check(source.value, source.start);
      }
      if (source.type === "TemplateLiteral" && source.expressions.length === 0) {
        const value = source.quasis[0]?.value.cooked;
        if (typeof value === "string") {
          check(value, source.start);
        }
      }
    },
  }).visit(program);
  const directives = comments.flatMap((comment) =>
    forbiddenDirectives.flatMap((directive) =>
      comment.value.toLowerCase().includes(directive)
        ? [
            {
              location: location(comment.start),
              message: `Static-analysis directive ${JSON.stringify(directive)} is forbidden.`,
            },
          ]
        : [],
    ),
  );
  return [
    ...errors.map((error) => ({
      location: location(error.labels[0]?.start ?? 0),
      message: error.message,
    })),
    ...imports,
    ...directives,
  ];
};

export const findSourceViolations = (
  authoredFiles: ReadonlyArray<SourceFile>,
): ReadonlyArray<SourceViolation> => {
  const checkImport = workspaceImportCheck(authoredFiles);
  return [
    ...authoredFiles.flatMap((file) => coverageViolations(file)),
    ...authoredFiles.flatMap((file) => syntaxViolations(file, checkImport)),
  ];
};
