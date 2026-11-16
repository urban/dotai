import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime, Terminal } from "effect";
import { TestConsole } from "effect/testing";
import { Registry } from "@urban/dotai-core/Registry";
import { runDotaiCli } from "../src/commands/root";
import {
  bunCoreLayer,
  bunCommandLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  writeSkillFixture,
} from "./dotai-test-kit";

describe("shared registry registration", () => {
  layer(bunCoreLayer)("Bun platform", (platformIt) => {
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
              Layer.provideMerge(Layer.mergeAll(bunCommandLayer, TestConsole.layer)),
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
                  "alpha\n  Alpha\n\nbeta\n  A full description that wraps\n  across multiple terminal\n  lines.",
                ]);
                yield* runDotaiCli(["registry", "discover", paths.sourceRoot, "--all"]).pipe(
                  Effect.provideService(Terminal.Terminal, {
                    ...terminal,
                    columns: Effect.succeed(100),
                  }),
                );
                expect(yield* TestConsole.logLines).toEqual([
                  "alpha\n  Alpha\n\nbeta\n  A full description that wraps\n  across multiple terminal\n  lines.",
                  "alpha\n  Alpha\n\nbeta\n  A full description that wraps across multiple terminal lines.\n\nhidden\n  Internal helper",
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
