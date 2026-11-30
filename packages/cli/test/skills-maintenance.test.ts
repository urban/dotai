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
    it.effect("explains a replaced link without exposing storage or platform errors", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-remove-conflict-cli-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* Effect.addFinalizer(() =>
            fs
              .remove(paths.fixtureRoot, { recursive: true })
              .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
          );
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "alpha",
          });
          yield* runWithServices(
            makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(bunCommandLayer)),
            Effect.gen(function* () {
              yield* (yield* Registry).register({ source: paths.sourceRoot, names: ["alpha"] });
              yield* (yield* SkillActivations).add({ names: ["alpha"], mode: "link" });
              const destination = path.join(paths.localSkillsRoot, "alpha");
              yield* fs.remove(destination);
              yield* fs.makeDirectory(destination);
              yield* fs.writeFileString(path.join(destination, "personal.txt"), "keep this");
              const output: Array<string> = [];
              const previous = console.error;
              console.error = (...values: ReadonlyArray<unknown>) => {
                output.push(values.map(String).join(" "));
              };
              try {
                expect(
                  (yield* Effect.flip(
                    runDotaiCli([
                      "skills",
                      "remove",
                      "alpha",
                      "--all-targets",
                      "--non-interactive",
                    ]),
                  )).exitCode,
                ).toBe(1);
              } finally {
                console.error = previous;
              }
              expect(output.join("\n")).toContain("replaced");
              expect(output.join("\n")).toContain("No skills were removed");
              expect(output.join("\n")).not.toMatch(
                /TargetOwnershipError|PlatformError|FileSystem\.|dotai-lock\.json|skills-state\.json/,
              );
              expect(yield* fs.readFileString(path.join(destination, "personal.txt"))).toBe(
                "keep this",
              );
            }),
          );
        }),
      ),
    );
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
    it.effect(
      "removes selected skills across project and global targets while preserving unregister safeguards",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-remove-all-targets-cli-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const other = path.join(paths.fixtureRoot, "other-project");
          yield* fs.makeDirectory(other);
          for (const name of ["alpha", "beta", "hidden"])
            yield* writeSkillFixture(paths.sourceRoot, name, {
              name,
              description: name,
              internal: name === "hidden",
            });
          yield* runWithServices(
            makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(bunCommandLayer)),
            Effect.gen(function* () {
              const registry = yield* Registry;
              const skills = yield* SkillActivations;
              yield* registry.register({
                source: paths.sourceRoot,
                names: ["alpha", "beta", "hidden"],
              });
              yield* skills.add({ names: ["alpha", "beta", "hidden"], mode: "link" });
              yield* skills.add({ names: ["alpha", "hidden"], mode: "copy", target: other });
              yield* skills.add({ names: ["alpha"], mode: "link", global: true });
              expect(
                (yield* Effect.flip(runDotaiCli(["registry", "unregister", "alpha"]))).exitCode,
              ).toBe(1);
              for (const args of [
                ["skills", "remove", "alpha", "--all-targets", "--target", other],
                ["skills", "remove", "alpha", "--all-targets", "--global"],
                ["skills", "remove", "alpha", "--all-targets", "--all"],
                ["skills", "remove", "--all-targets", "--non-interactive"],
                ["skills", "refresh", "alpha", "--all-targets"],
              ])
                expect((yield* Effect.flip(runDotaiCli(args))).exitCode).toBe(2);
              yield* runDotaiCli([
                "skills",
                "remove",
                "alpha",
                "hidden",
                "--all-targets",
                "--non-interactive",
              ]);
              expect((yield* skills.list({})).entries.map((entry) => entry.name)).toEqual(["beta"]);
              expect((yield* skills.list({ target: other })).entries).toEqual([]);
              expect((yield* skills.list({ global: true })).entries).toEqual([]);
              expect((yield* registry.catalog).map((entry) => entry.name)).toEqual([
                "alpha",
                "beta",
                "hidden",
              ]);
              yield* runDotaiCli(["registry", "unregister", "alpha"]);
              expect(
                (yield* Effect.flip(runDotaiCli(["registry", "unregister", "beta"]))).exitCode,
              ).toBe(1);
            }),
          );
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
    it.effect(
      "selects visible skills across all targets with --all and leaves internal skills until named",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-remove-all-visible-cli-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const other = path.join(paths.fixtureRoot, "other-project");
          yield* fs.makeDirectory(other);
          for (const name of ["alpha", "beta", "hidden"])
            yield* writeSkillFixture(paths.sourceRoot, name, {
              name,
              description: name,
              internal: name === "hidden",
            });
          yield* runWithServices(
            makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(bunCommandLayer)),
            Effect.gen(function* () {
              const skills = yield* SkillActivations;
              yield* (yield* Registry).register({
                source: paths.sourceRoot,
                names: ["alpha", "beta", "hidden"],
              });
              yield* skills.add({ names: ["alpha", "hidden"], mode: "link" });
              yield* skills.add({ names: ["beta", "hidden"], mode: "copy", target: other });
              yield* runDotaiCli([
                "skills",
                "remove",
                "--all-targets",
                "--all",
                "--non-interactive",
              ]);
              expect((yield* skills.list({})).entries.map((entry) => entry.name)).toEqual([
                "hidden",
              ]);
              expect(
                (yield* skills.list({ target: other })).entries.map((entry) => entry.name),
              ).toEqual(["hidden"]);
              yield* runDotaiCli(["skills", "remove", "hidden", "--all-targets"]);
              yield* runDotaiCli([
                "skills",
                "remove",
                "--all-targets",
                "--all",
                "--non-interactive",
              ]);
              expect((yield* skills.list({})).entries).toEqual([]);
              expect((yield* skills.list({ target: other })).entries).toEqual([]);
            }),
          );
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
  });
});
