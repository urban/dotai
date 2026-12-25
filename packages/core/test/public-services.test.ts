import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime, Ref } from "effect";
import { NodeChildProcessSpawner, NodeFileSystem, NodePath } from "@effect/platform-node";
import { CoreConfig, OperationProgress } from "@urban/dotai-core/CoreConfig";
import {
  CoreLayer,
  RegistryLayer,
  SkillsLayer,
  ProjectContextLayer,
  ReposLayer,
} from "@urban/dotai-core/CoreLayer";
import { Registry } from "@urban/dotai-core/Registry";
import { Skills } from "@urban/dotai-core/Skills";
import { ProjectContext } from "@urban/dotai-core/ProjectContext";
import { Repos } from "@urban/dotai-core/Repos";
import {
  nodeCoreLayer,
  makeDotaiFixturePaths,
  writeSkillFixture,
  runCommand,
} from "./dotai-test-kit.js";

layer(nodeCoreLayer)("public core services without CLI or terminal services", (it) => {
  it.effect(
    "recomposes feature layers for registration, activation and context without repositories",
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
          const services = Layer.mergeAll(RegistryLayer, SkillsLayer, ProjectContextLayer).pipe(
            Layer.provide(
              CoreConfig.layerForPaths({
                currentWorkingDirectory: paths.projectRoot,
                homeDirectory: paths.homeRoot,
                platform: process.platform,
              }),
            ),
          );
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() =>
              ManagedRuntime.make(services.pipe(Layer.provideMerge(nodeCoreLayer))),
            ),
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
                  for (const name of ["unknown", "../alpha"]) {
                    expect(
                      yield* registry.update({ names: [name] }).pipe(Effect.flip),
                    ).toMatchObject({
                      _tag: "RegistryInputError",
                      missingFrom: "registry",
                      reason: `Unknown registered skill ${name}.`,
                    });
                  }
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
                  expect(yield* prepared.preview(["../alpha"]).pipe(Effect.flip)).toMatchObject({
                    _tag: "ProjectContextDesiredSetInvalidError",
                    skillName: "../alpha",
                  });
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
          Layer.provideMerge(nodeCoreLayer),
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

const repositoryPlatform = NodeChildProcessSpawner.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
);

layer(repositoryPlatform)("independent repository layer", (it) => {
  it.effect("composes repository progress with host lifetime and no Crypto capability", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const paths = yield* makeDotaiFixturePaths("public-repos-composition-");
        yield* Effect.addFinalizer(() =>
          fs.remove(paths.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
        );
        const observed = yield* Ref.make<ReadonlyArray<string>>([]);
        const released = yield* Ref.make(false);
        const progress = Layer.effect(
          OperationProgress,
          Effect.acquireRelease(
            Effect.succeed(
              OperationProgress.of({
                aroundRepositoryUpdate: (effect, name) =>
                  Ref.update(observed, (names) => [...names, name]).pipe(Effect.andThen(effect)),
              }),
            ),
            () => Ref.set(released, true),
          ),
        );
        const repositories = ReposLayer.pipe(
          Layer.provide(progress),
          Layer.provide(
            CoreConfig.layerForPaths({
              currentWorkingDirectory: paths.projectRoot,
              homeDirectory: paths.homeRoot,
              platform: process.platform,
            }),
          ),
        );
        yield* Effect.scoped(
          Effect.gen(function* () {
            const runtime = yield* Effect.acquireRelease(
              Effect.sync(() =>
                ManagedRuntime.make(repositories.pipe(Layer.provideMerge(repositoryPlatform))),
              ),
              (runtime) => runtime.disposeEffect,
            );
            yield* Effect.promise((signal) =>
              runtime.runPromise(
                Effect.gen(function* () {
                  const repos = yield* Repos;
                  expect(yield* repos.init).toEqual({ created: true });
                  const checkout = `${paths.homeRoot}/.dotai/repos/example`;
                  yield* fs.makeDirectory(checkout);
                  yield* runCommand({ executable: "git", arguments: ["init", checkout] });
                  expect(yield* repos.list).toEqual(["example"]);
                  // A repository without a remote remains a skipped update through decoration.
                  expect(yield* repos.update).toEqual([
                    { name: "example", status: "Skip", reason: "NoRemote" },
                  ]);
                  expect(yield* Ref.get(observed)).toEqual(["example"]);
                  expect(yield* Ref.get(released)).toBe(false);
                }),
                { signal },
              ),
            );
          }),
        );
        expect(yield* Ref.get(released)).toBe(true);
      }),
    ),
  );
});
