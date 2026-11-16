import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime } from "effect";
import { CoreConfig } from "@urban/dotai-core/CoreConfig";
import { CoreLayer } from "@urban/dotai-core/CoreLayer";
import { Registry } from "@urban/dotai-core/Registry";
import { Skills } from "@urban/dotai-core/Skills";
import { ProjectContext } from "@urban/dotai-core/ProjectContext";
import { Repos } from "@urban/dotai-core/Repos";
import { bunCoreLayer, makeDotaiFixturePaths, writeSkillFixture } from "./dotai-test-kit";

layer(bunCoreLayer)("public core services without CLI or terminal services", (it) => {
  it.effect(
    "composes public services and keeps activation, context and registration independent",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("public-core-");
          const fs = yield* FileSystem.FileSystem;
          yield* Effect.addFinalizer(() =>
            fs
              .remove(paths.fixtureRoot, { recursive: true })
              .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
          );
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Public alpha",
          });
          const services = CoreLayer.pipe(
            Layer.provide(
              CoreConfig.layerForPaths({
                currentWorkingDirectory: paths.projectRoot,
                homeDirectory: paths.homeRoot,
                platform: process.platform,
              }),
            ),
          );
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() => ManagedRuntime.make(services.pipe(Layer.provideMerge(bunCoreLayer)))),
            (runtime) => runtime.disposeEffect,
          );
          yield* Effect.promise((signal) =>
            runtime.runPromise(
              Effect.scoped(
                Effect.gen(function* () {
                  const registry = yield* Registry;
                  expect(
                    (yield* registry.discover(paths.sourceRoot)).map((skill) => ({
                      name: skill.name,
                      description: skill.description,
                    })),
                  ).toEqual([{ name: "alpha", description: "Public alpha" }]);
                  expect(
                    yield* registry.register({ source: paths.sourceRoot, names: ["alpha"] }),
                  ).toEqual([{ name: "alpha", status: "registered" }]);
                  expect((yield* registry.catalog).map((skill) => skill.name)).toEqual(["alpha"]);
                  const skills = yield* Skills;
                  expect((yield* skills.list({})).entries).toEqual([]);
                  expect((yield* skills.add({ names: ["alpha"], mode: "copy" })).outcomes).toEqual([
                    { name: "alpha", mode: "copy", status: "added" },
                  ]);
                  const context = yield* ProjectContext;
                  expect((yield* context.status({})).hasContext).toBe(false);
                  const prepared = yield* context.prepare({
                    mode: "add",
                    catalog: { kind: "registry" },
                  });
                  expect(prepared.currentSkills.map((skill) => skill.name)).toEqual(["alpha"]);
                  expect((yield* prepared.preview(["alpha"])).changes.added).toEqual(["alpha"]);
                  expect((yield* prepared.apply(["alpha"])).changes.added).toEqual(["alpha"]);
                  expect((yield* context.status({})).hasContext).toBe(true);
                  yield* skills.remove({ names: ["alpha"] });
                  yield* registry.unregister(["alpha"]);
                  expect(yield* registry.catalog).toEqual([]);
                  expect(
                    (yield* context.status({})).toolboxes.map((toolbox) => toolbox._tag),
                  ).toEqual(["Current"]);
                }),
              ),
              { signal },
            ),
          );
        }),
      ),
  );
  it.effect("provides the Repos service through CoreLayer without CLI bootstrapping", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const paths = yield* makeDotaiFixturePaths("public-core-repos-");
        const fs = yield* FileSystem.FileSystem;
        yield* Effect.addFinalizer(() =>
          fs
            .remove(paths.fixtureRoot, { recursive: true })
            .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
        );
        const services = CoreLayer.pipe(
          Layer.provide(
            CoreConfig.layerForPaths({
              currentWorkingDirectory: paths.projectRoot,
              homeDirectory: paths.homeRoot,
              platform: process.platform,
            }),
          ),
          Layer.provideMerge(bunCoreLayer),
        );
        const runtime = yield* Effect.acquireRelease(
          Effect.sync(() => ManagedRuntime.make(services)),
          (runtime) => runtime.disposeEffect,
        );
        yield* Effect.promise((signal) =>
          runtime.runPromise(
            Effect.gen(function* () {
              const repos = yield* Repos;
              expect(yield* repos.init).toEqual({ created: true });
              expect(yield* repos.init).toEqual({ created: false });
              expect(yield* repos.list).toEqual([]);
            }),
            { signal },
          ),
        );
      }),
    ),
  );
});
