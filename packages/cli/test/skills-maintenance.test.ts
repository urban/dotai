import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { runDotaiCli } from "../src/commands/root";
import { Registry } from "@urban/dotai-core/Registry";

import { Skills as SkillActivations } from "@urban/dotai-core/Skills";
import {
  bunCommandLayer,
  bunCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  writeSkillFixture,
} from "./dotai-test-kit";

const runWithServices = <A, E, R>(
  services: Layer.Layer<R, never>,
  program: Effect.Effect<A, E, R>,
) => {
  const runtime = ManagedRuntime.make(services);
  return Effect.promise(() => runtime.runPromise(program)).pipe(
    Effect.ensuring(Effect.promise(() => runtime.dispose())),
  );
};

describe("registered activation maintenance", () => {
  layer(bunCoreLayer)("Bun platform", (it) => {
    it.effect("refreshes visible copies selected by --all", () =>
      Effect.gen(function* () {
        const paths = yield* makeDotaiFixturePaths("dotai-maintenance-cli-");
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        for (const name of ["alpha", "hidden"])
          yield* writeSkillFixture(paths.sourceRoot, name, {
            name,
            description: name,
            internal: name === "hidden",
            extraFiles: { "resource.txt": "one" },
          });
        yield* runWithServices(
          makeDotaiCommandTestLayer(paths).pipe(
            Layer.provideMerge(bunCommandLayer),
            Layer.provideMerge(bunCoreLayer),
          ),
          Effect.gen(function* () {
            yield* (yield* Registry).register({
              source: paths.sourceRoot,
              names: ["alpha", "hidden"],
            });
            yield* (yield* SkillActivations).add({ names: ["alpha", "hidden"], mode: "copy" });
            yield* fs.writeFileString(path.join(paths.sourceRoot, "alpha", "resource.txt"), "two");
            yield* runDotaiCli(["skills", "refresh", "--all", "--non-interactive"]);
            expect(
              yield* fs.readFileString(path.join(paths.localSkillsRoot, "alpha", "resource.txt")),
            ).toBe("two");
          }),
        );
        yield* fs.remove(paths.fixtureRoot, { recursive: true });
      }),
    );
    it.effect("removes visible copies selected by --all and preserves internal activations", () =>
      Effect.gen(function* () {
        const paths = yield* makeDotaiFixturePaths("dotai-maintenance-cli-");
        const fs = yield* FileSystem.FileSystem;
        for (const name of ["alpha", "hidden"])
          yield* writeSkillFixture(paths.sourceRoot, name, {
            name,
            description: name,
            internal: name === "hidden",
            extraFiles: { "resource.txt": "one" },
          });
        yield* runWithServices(
          makeDotaiCommandTestLayer(paths).pipe(
            Layer.provideMerge(bunCommandLayer),
            Layer.provideMerge(bunCoreLayer),
          ),
          Effect.gen(function* () {
            yield* (yield* Registry).register({
              source: paths.sourceRoot,
              names: ["alpha", "hidden"],
            });
            yield* (yield* SkillActivations).add({ names: ["alpha", "hidden"], mode: "copy" });
            yield* runDotaiCli(["skills", "remove", "--all", "--non-interactive"]);
            expect(
              (yield* (yield* SkillActivations).list({})).entries.map((entry) => entry.name),
            ).toEqual(["hidden"]);
            yield* runDotaiCli(["skills", "remove", "hidden", "--non-interactive"]);
            expect((yield* (yield* SkillActivations).list({})).entries).toEqual([]);
            expect(
              (yield* Effect.flip(runDotaiCli(["skills", "remove", "hidden", "--all"]))).exitCode,
            ).toBe(2);
          }),
        );
        yield* fs.remove(paths.fixtureRoot, { recursive: true });
      }),
    );
  });
});
