import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime, Terminal } from "effect";
import { TestConsole } from "effect/testing";
import { Registry } from "@urban/dotai-core/Registry";
import { runDotaiCli } from "../src/commands/root.js";
import {
  nodeCoreLayer,
  nodeCommandLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  writeSkillFixture,
} from "./dotai-test-kit.js";

describe("shared registry registration", () => {
  layer(nodeCoreLayer)("Node platform", (platformIt) => {
    platformIt.effect(
      "exercises public registry discovery and exact-name registration commands",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-registry-cli-");
          const fs = yield* FileSystem.FileSystem;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Alpha",
          });
          yield* writeSkillFixture(paths.sourceRoot, "beta", {
            name: "beta",
            description: "A full description that wraps across multiple terminal lines.",
            dependencies: ["alpha"],
          });
          yield* writeSkillFixture(paths.sourceRoot, "hidden", {
            name: "hidden",
            description: "Internal helper",
            internal: true,
          });
          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(paths).pipe(
              Layer.provideMerge(Layer.mergeAll(nodeCommandLayer, TestConsole.layer)),
            ),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const terminal = yield* Terminal.Terminal;
                yield* runDotaiCli(["registry", "discover", paths.sourceRoot]).pipe(
                  Effect.provideService(Terminal.Terminal, {
                    ...terminal,
                    columns: Effect.succeed(32),
                  }),
                );
                expect(yield* TestConsole.logLines).toEqual([
                  "AVAILABLE SKILLS  2\n✓ alpha    Found\n    Alpha\n✓ beta     Found\n    A full description that\n    wraps across multiple\n    terminal lines.",
                ]);
                yield* runDotaiCli(["registry", "discover", paths.sourceRoot, "--all"]).pipe(
                  Effect.provideService(Terminal.Terminal, {
                    ...terminal,
                    columns: Effect.succeed(100),
                  }),
                );
                expect(yield* TestConsole.logLines).toEqual([
                  "AVAILABLE SKILLS  2\n✓ alpha    Found\n    Alpha\n✓ beta     Found\n    A full description that\n    wraps across multiple\n    terminal lines.",
                  "AVAILABLE SKILLS  2\n✓ alpha    Found\n    Alpha\n✓ beta     Found\n    A full description that wraps across multiple terminal lines.\n\nINTERNAL SKILLS  1\n✓ hidden    Found\n    Internal helper",
                ]);
                yield* runDotaiCli([
                  "registry",
                  "register",
                  paths.sourceRoot,
                  "alpha",
                  "--non-interactive",
                ]);
                expect(
                  (yield* (yield* Registry).catalog).find((skill) => skill.name === "alpha")?.name,
                ).toBe("alpha");
                expect(
                  (yield* Effect.flip(
                    runDotaiCli([
                      "registry",
                      "register",
                      paths.sourceRoot,
                      "missing",
                      "--non-interactive",
                    ]),
                  )).exitCode,
                ).toBe(2);
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
  });
});
