import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime } from "effect";
import { runDotaiCli } from "../src/commands/root.js";
import { Registry } from "@urban/dotai-core/Registry";

import {
  nodeCommandLayer,
  nodeCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  writeSkillFixture,
} from "./dotai-test-kit.js";

describe("registered target activation", () => {
  layer(nodeCoreLayer)("Node platform", (it) => {
    it.effect(
      "routes registered names through add/list CLI and rejects source grammar and ambiguous flags",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-activation-cli-");
          const fs = yield* FileSystem.FileSystem;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Alpha full description",
          });
          yield* writeSkillFixture(paths.sourceRoot, "hidden", {
            name: "hidden",
            description: "Hidden full description",
            internal: true,
          });
          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(nodeCommandLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                yield* (yield* Registry).register({
                  source: paths.sourceRoot,
                  names: ["alpha", "hidden"],
                });
                const output: Array<string> = [];
                const original = console.log;
                console.log = (...values: ReadonlyArray<unknown>) => {
                  output.push(values.map(String).join(" "));
                };
                try {
                  yield* runDotaiCli(["skills", "add", "--all", "--non-interactive"]);
                  yield* runDotaiCli(["skills", "list"]);
                  expect(output.join("\n")).toMatch(/✓ alpha +Linked/);
                  expect(output.join("\n")).not.toContain("hidden");
                  yield* runDotaiCli(["skills", "add", "hidden", "--copy", "--non-interactive"]);
                  output.length = 0;
                  yield* runDotaiCli(["skills", "list"]);
                  expect(output.join("\n")).not.toContain("hidden");
                  yield* runDotaiCli(["skills", "list", "--all"]);
                  expect(output.join("\n")).toMatch(/hidden \[internal\] +Copied +Current/);
                  expect(
                    (yield* Effect.flip(
                      runDotaiCli(["skills", "add", paths.sourceRoot, "--non-interactive"]),
                    )).exitCode,
                  ).toBe(2);
                  expect(
                    (yield* Effect.flip(
                      runDotaiCli(["skills", "add", "alpha", "--copy", "--link"]),
                    )).exitCode,
                  ).toBe(2);
                  expect(
                    (yield* Effect.flip(runDotaiCli(["skills", "add", "alpha", "--all"]))).exitCode,
                  ).toBe(2);
                } finally {
                  console.log = original;
                }
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
  });
});
