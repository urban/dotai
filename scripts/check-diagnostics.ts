/** Check source, lint and test settings on disposable examples without applying fixes. */
import assert from "node:assert/strict";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Path, Schema } from "effect";
import { capture } from "./check-process.ts";
import { findSourceViolations } from "./static-analysis-source-core.ts";

const decode = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      diagnostics: Schema.Array(
        Schema.Struct({
          filename: Schema.String,
          code: Schema.String,
          severity: Schema.String,
        }),
      ),
    }),
  ),
);

const service = (file: string) => `
import { Context, Effect } from "effect";
class Dependency extends Context.Service<Dependency, { readonly name: string }>()("@urban/dotai-mono/${file.slice(0, -3)}/Dependency") {}
const read = Effect.map(Dependency, (service) => service.name);
`;
const broken = `
export const missing: Effect.Effect<string> = read;
export function unsafe(value: unknown) {
  Effect.succeed("dropped");
  Promise.resolve("lost");
  const result = JSON.parse("{}");
  return value == result;
}
`;
const corrected = `
export const supplied: Effect.Effect<string> = read.pipe(
  Effect.provideService(Dependency, { name: "fixture" }),
);
export function checked(value: unknown) {
  const result: unknown = JSON.parse("{}");
  return Effect.promise(() => Promise.resolve(value === result));
}
`;

const safetyProbes = ["probe.ts", "probe.test.ts"].map((file) => ({
  file,
  broken: service(file) + broken,
  corrected: service(file) + corrected,
}));

const checksValue = `() => Effect.gen(function* () {
  expect(yield* Effect.succeed(42)).toBe(42);
})`;
const assertionProbes = [
  {
    file: "it.test.ts",
    broken: `import { it } from "@effect/vitest";
import { Effect } from "effect";
it.effect("reads a value", () => Effect.void);`,
    corrected: `import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
it.effect("reads a value", ${checksValue});`,
  },
  {
    file: "platformIt.test.ts",
    broken: `import { it as platformIt } from "@effect/vitest";
import { Effect } from "effect";
platformIt.effect("reads a value", () => Effect.void);`,
    corrected: `import { expect, it as platformIt } from "@effect/vitest";
import { Effect } from "effect";
platformIt.effect("reads a value", ${checksValue});`,
  },
];

const checkImports = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const manifests = yield* Effect.forEach(
    ["package.json", "packages/core/package.json", "packages/cli/package.json"],
    (path) => fs.readFileString(path).pipe(Effect.map((content) => ({ path, content }))),
  );
  const probe = (path: string, invalid: string, reason: RegExp, valid: string) => {
    const check = (content: string) => findSourceViolations([...manifests, { path, content }]);
    const failures = check(invalid);
    assert.deepEqual(
      failures.map(({ location }) => location),
      [`${path}:1`],
      invalid,
    );
    assert.match(failures[0]?.message ?? "", reason, invalid);
    assert.deepEqual(check(valid), [], valid);
  };

  probe(
    "packages/cli/src/probe.ts",
    'type T = import("@urban/dotai-core/src/Registry").Registry;',
    /public export/u,
    'type T = import("@urban/dotai-core/Registry").Registry;',
  );
  probe(
    "packages/cli/src/probe.ts",
    'import manifest = require("@urban/dotai/dist/cli");',
    /public export/u,
    'import manifest from "@urban/dotai/package.json" with { type: "json" };',
  );
  probe(
    "packages/cli/test/probe.ts",
    'type T = import("./#foo/../../../core/dist/Registry.js").Registry;',
    /owning package/u,
    'type T = typeof import("./#foo/../../dist/index.js").cliVersion;',
  );
  probe(
    "packages/cli/test/probe.ts",
    'export const load = () => import("..//..//core/dist/index.js");',
    /owning package/u,
    'export const load = () => import("../dist/index.js");',
  );
  probe(
    "packages/cli/test/probe.ts",
    'export * from "../%2e%2e/core/src/index.js?worker";',
    /owning package/u,
    'export * from "../src/index.js";',
  );
  probe(
    "packages/cli/src/probe.ts",
    'import "@effect/vitest";',
    /under dependencies/u,
    'import "@effect/platform-node";',
  );
  probe(
    "packages/core/src/barrel.ts",
    'export * from "../test/probe.js";',
    /within src/u,
    'export * from "./Registry.js";',
  );
  probe(
    "packages/core/src/probe.ts",
    'export { NodeServices } from "@effect/platform-node";',
    /host-independent/u,
    'export { FileSystem } from "effect";',
  );
  probe(
    "packages/core/src/probe.ts",
    'import "fs/promises";',
    /host-independent/u,
    'import "effect/FileSystem";',
  );
  probe(
    "packages/core/src/probe.ts",
    'const load = () => import("@effect/platform-node" satisfies string);',
    /host-independent/u,
    'const load = () => import("effect" satisfies string);',
  );
  probe(
    "packages/core/src/probe.ts",
    "const load = () => import(`node:fs`);",
    /host-independent/u,
    "const load = () => import(`effect/FileSystem`);",
  );
  probe(
    "packages/core/test/probe.ts",
    'import "@urban/dotai";',
    /cannot depend on the CLI/u,
    'import "@effect/platform-node"; import "node:fs";',
  );
  probe(
    "packages/core/test/probe.ts",
    'import "oxc-parser";',
    /dependencies or devDependencies/u,
    'import "@effect/vitest";',
  );
  probe(
    "vitest.config.ts",
    'import "wrap-ansi";',
    /dependencies or devDependencies/u,
    'import "vitest/config";',
  );
  probe(
    "scripts/fixtures/probe.js",
    'export * from "../..//packages/core/src/index.js";',
    /owning package/u,
    'export * from "@urban/dotai-core";',
  );
});

const probes = [...safetyProbes, ...assertionProbes];
const main = Effect.gen(function* () {
  yield* checkImports;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "dotai-diagnostics-" });
  yield* fs.symlink(path.resolve("node_modules"), path.join(directory, "node_modules"));
  for (const file of ["package.json", "oxlint.config.ts", "vitest.config.ts", "vitest.setup.ts"]) {
    yield* fs.copyFile(file, path.join(directory, file));
  }
  yield* fs.copyFile("tsconfig.base.json", path.join(directory, "tsconfig.json"));
  const lint = Effect.fnUntraced(function* (variant: "broken" | "corrected") {
    for (const probe of probes) {
      yield* fs.writeFileString(path.join(directory, probe.file), probe[variant]);
    }
    return yield* capture(
      "effect-tsgo",
      [
        "--tsrs-lint",
        "oxlint",
        "--type-aware",
        "--tsconfig",
        "tsconfig.json",
        "-c",
        "./oxlint.config.ts",
        "--format",
        "json",
        ...probes.map(({ file }) => file),
      ],
      { cwd: directory },
    );
  });
  const invalid = yield* lint("broken");
  assert.equal(invalid.code, 1, invalid.stderr);
  const { diagnostics } = yield* decode(invalid.stdout);
  for (const { file } of safetyProbes) {
    for (const rule of [
      "effecttsgo(floating-effect)",
      "effecttsgo(missing-effect-context)",
      "typescript(no-floating-promises)",
      "typescript(no-unsafe-assignment)",
      "eslint(eqeqeq)",
    ]) {
      assert.ok(
        diagnostics.some((d) => d.filename === file && d.code === rule && d.severity === "error"),
        `Expected ${rule} to reject ${file}`,
      );
    }
  }
  for (const { file } of assertionProbes) {
    assert.deepEqual(
      diagnostics.filter((d) => d.filename === file),
      [{ filename: file, code: "vitest(expect-expect)", severity: "error" }],
    );
  }
  const valid = yield* lint("corrected");
  assert.equal(valid.code, 0, valid.stderr + valid.stdout);
  assert.deepEqual((yield* decode(valid.stdout)).diagnostics, []);

  // Oxlint recognizes the imported alias but misses the callback provided by layer.
  yield* fs.makeDirectory(path.join(directory, "packages"));
  yield* fs.writeFileString(
    path.join(directory, "packages/layer.test.ts"),
    `
import { expect, layer } from "@effect/vitest";
import { Effect, Layer } from "effect";
layer(Layer.empty)("platform", (platformIt) => {
  platformIt.effect("missing assertion", () => Effect.void);
  platformIt.effect("present assertion", ${checksValue});
});
`,
  );
  const result = yield* capture("vitest", ["run", "--reporter=tap-flat", "--no-color"], {
    cwd: directory,
  });
  assert.equal(result.code, 1, result.stderr + result.stdout);
  // TAP also reports skipped and pending tests as "ok". Only allow a timing suffix.
  assert.match(result.stdout, /^not ok \d+ - .*missing assertion(?: # time=\d+\.\d+ms)?$/mu);
  assert.match(result.stdout, /expected any number of assertion, but got none/u);
  assert.match(result.stdout, /^ok \d+ - .*present assertion(?: # time=\d+\.\d+ms)?$/mu);
});

NodeRuntime.runMain(main.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));
