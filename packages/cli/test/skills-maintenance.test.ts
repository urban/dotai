import { describe, expect, layer } from "@effect/vitest";
import { Console, Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { runDotaiCli } from "../src/commands/root.js";
import { Registry } from "@urban/dotai-core/Registry";

import { Skills as SkillActivations } from "@urban/dotai-core/Skills";
import {
  nodeCommandLayer,
  nodeCoreLayer,
  nodeCliTestLayer,
  makeConsoleOutput,
  makePromptTerminalLayer,
  promptInput,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  writeSkillFixture,
} from "./dotai-test-kit.js";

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
  layer(nodeCoreLayer)("Node platform", (it) => {
    it.effect(
      "records a move on removal, after ineligible and unchecked selections leave it pending",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-moved-selections-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* Effect.addFinalizer(() =>
            fs.remove(paths.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
          );
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Alpha",
          });
          const moved = path.join(paths.fixtureRoot, "moved");
          const state = path.join(paths.homeRoot, ".dotai", "skills-state.json");
          const terminal = makePromptTerminalLayer([promptInput.enter()], []);
          yield* runWithServices(
            makeDotaiCommandTestLayer(paths).pipe(
              Layer.provideMerge(Layer.merge(nodeCliTestLayer, terminal)),
            ),
            Effect.gen(function* () {
              yield* (yield* Registry).register({ source: paths.sourceRoot, names: ["alpha"] });
              yield* (yield* SkillActivations).add({ names: ["alpha"], mode: "link" });
              yield* fs.rename(paths.projectRoot, moved);
              const before = yield* fs.readFileString(state);
              const run = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
                const captured = yield* makeConsoleOutput;
                yield* runDotaiCli(["skills", ...args, "--target", moved]).pipe(
                  Effect.provideService(Console.Console, captured.console),
                );
                expect(captured.stderr).toEqual([]);
                return captured.stdout.join("\n");
              });
              expect(yield* run(["refresh", "--all"])).toContain("No eligible copies to refresh.");
              expect(yield* fs.readFileString(state)).toBe(before);
              expect(yield* run(["remove"])).toContain("No skills selected.");
              expect(yield* fs.readFileString(state)).toBe(before);

              const removed = yield* run(["remove", "--all"]);
              expect(removed).toMatch(/alpha +Removed/);
              expect(removed).toContain("Updated the registered location of this project.");
              expect(yield* run(["list"])).not.toContain("Updated the registered location");
            }),
          );
        }),
    );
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
            makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(nodeCommandLayer)),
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
    it.effect(
      "refreshes and removes only visible copies with --all, while explicit names include internal skills",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-maintenance-cli-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          for (const name of ["alpha", "hidden"]) {
            yield* writeSkillFixture(paths.sourceRoot, name, {
              name,
              description: name,
              internal: name === "hidden",
              extraFiles: { "resource.txt": "one" },
            });
          }
          yield* runWithServices(
            makeDotaiCommandTestLayer(paths).pipe(
              Layer.provideMerge(nodeCommandLayer),
              Layer.provideMerge(nodeCoreLayer),
            ),
            Effect.gen(function* () {
              yield* (yield* Registry).register({
                source: paths.sourceRoot,
                names: ["alpha", "hidden"],
              });
              yield* (yield* SkillActivations).add({ names: ["alpha", "hidden"], mode: "copy" });
              for (const name of ["alpha", "hidden"]) {
                yield* fs.writeFileString(path.join(paths.sourceRoot, name, "resource.txt"), "two");
              }
              yield* runDotaiCli(["skills", "refresh", "--all", "--non-interactive"]);
              expect(
                yield* fs.readFileString(path.join(paths.localSkillsRoot, "alpha", "resource.txt")),
              ).toBe("two");
              expect(
                yield* fs.readFileString(
                  path.join(paths.localSkillsRoot, "hidden", "resource.txt"),
                ),
              ).toBe("one");
              yield* runDotaiCli(["skills", "remove", "--all", "--non-interactive"]);
              expect(
                (yield* (yield* SkillActivations).list({})).entries.map((entry) => entry.name),
              ).toEqual(["hidden"]);
              yield* runDotaiCli(["skills", "remove", "hidden", "--non-interactive"]);
              expect((yield* (yield* SkillActivations).list({})).entries).toEqual([]);
            }),
          );
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
    it.effect("routes explicit all-target removal to project and global targets", () =>
      Effect.gen(function* () {
        const paths = yield* makeDotaiFixturePaths("dotai-remove-all-targets-cli-");
        const fs = yield* FileSystem.FileSystem;
        for (const name of ["alpha", "beta"]) {
          yield* writeSkillFixture(paths.sourceRoot, name, {
            name,
            description: name,
          });
        }
        yield* runWithServices(
          makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(nodeCommandLayer)),
          Effect.gen(function* () {
            const registry = yield* Registry;
            const skills = yield* SkillActivations;
            yield* registry.register({
              source: paths.sourceRoot,
              names: ["alpha", "beta"],
            });
            yield* skills.add({ names: ["alpha", "beta"], mode: "link" });
            yield* skills.add({ names: ["alpha"], mode: "copy", global: true });
            yield* runDotaiCli(["skills", "remove", "alpha", "--all-targets", "--non-interactive"]);
            expect((yield* skills.list({})).entries.map((entry) => entry.name)).toEqual(["beta"]);
            expect((yield* skills.list({ global: true })).entries).toEqual([]);
            expect((yield* registry.catalog).map((entry) => entry.name)).toEqual(["alpha", "beta"]);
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
          for (const name of ["alpha", "beta", "hidden"]) {
            yield* writeSkillFixture(paths.sourceRoot, name, {
              name,
              description: name,
              internal: name === "hidden",
            });
          }
          yield* runWithServices(
            makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(nodeCommandLayer)),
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
