import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime, Option, Path, PlatformError } from "effect";
import { runDotaiCli } from "../src/cli/commands/root";
import { makeMainLayer } from "../src/MainLayer";
import { Registry } from "../src/registry/Registry";
import { RegistryMaintenance } from "../src/registry/RegistryMaintenance";
import { RegistryStore } from "../src/registry/RegistryStore";
import { RuntimeDirectories } from "../src/runtime/RuntimeDirectories";
import { SkillActivationMaintenance } from "../src/skills/SkillActivationMaintenance";
import { SkillActivations } from "../src/skills/SkillActivations";
import {
  bunCommandLayer,
  bunCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit";

type FixturePaths = import("./dotai-test-kit").DotaiFixturePaths;
type RefreshTestServices =
  | Layer.Success<ReturnType<typeof makeDotaiTestLayer>>
  | Layer.Success<typeof bunCoreLayer>;

const withRefreshFixture = <A, E>(
  names: ReadonlyArray<string>,
  mode: "copy" | "link",
  run: (paths: FixturePaths) => Effect.Effect<A, E, RefreshTestServices>,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const paths = yield* makeDotaiFixturePaths("dotai-refresh-");
      yield* Effect.addFinalizer(() =>
        fs
          .remove(paths.fixtureRoot, { recursive: true })
          .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
      );
      for (const name of names)
        yield* writeSkillFixture(paths.sourceRoot, name, {
          name,
          description: name,
          extraFiles: { "resource.txt": "one", ".hidden": "hidden" },
        });
      const runtime = yield* Effect.acquireRelease(
        Effect.sync(() =>
          ManagedRuntime.make(makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer))),
        ),
        (runtime) => runtime.disposeEffect,
      );
      return yield* Effect.promise((signal) =>
        runtime.runPromise(
          Effect.gen(function* () {
            yield* (yield* Registry).register({ source: paths.sourceRoot, names });
            yield* (yield* SkillActivations).add({ names, mode });
            return yield* run(paths);
          }),
          { signal },
        ),
      );
    }),
  );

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
    it.effect("refreshes only selected copies and preserves hidden resources", () =>
      withRefreshFixture(["alpha", "beta"], "copy", (paths) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const maintenance = yield* SkillActivationMaintenance;
          for (const name of ["alpha", "beta"])
            yield* fs.writeFileString(path.join(paths.sourceRoot, name, "resource.txt"), "two");
          expect((yield* maintenance.refresh({ names: ["alpha"] })).outcomes).toEqual([
            { name: "alpha", status: "refreshed" },
          ]);
          expect(
            yield* fs.readFileString(path.join(paths.localSkillsRoot, "alpha", "resource.txt")),
          ).toBe("two");
          expect(
            yield* fs.readFileString(path.join(paths.localSkillsRoot, "beta", "resource.txt")),
          ).toBe("one");
          expect(
            yield* fs.readFileString(path.join(paths.localSkillsRoot, "alpha", ".hidden")),
          ).toBe("hidden");
        }),
      ),
    );

    it.effect("leaves current copy metadata and central generation unchanged on refresh", () =>
      withRefreshFixture(["alpha"], "copy", (paths) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const maintenance = yield* SkillActivationMaintenance;
          const store = yield* RegistryStore;
          const state = yield* store.read;
          const manifest = yield* fs.readFileString(paths.lockfilePath);
          expect((yield* maintenance.refresh({ names: ["alpha"] })).outcomes[0]?.status).toBe(
            "unchanged",
          );
          expect(yield* store.read).toEqual(state);
          expect(yield* fs.readFileString(paths.lockfilePath)).toBe(manifest);
        }),
      ),
    );

    it.effect("rejects linked and unknown names when refreshing copies", () =>
      withRefreshFixture(["linked"], "link", () =>
        Effect.gen(function* () {
          const maintenance = yield* SkillActivationMaintenance;
          expect((yield* Effect.flip(maintenance.refresh({ names: ["linked"] })))._tag).toBe(
            "RegistryInputError",
          );
          expect((yield* Effect.flip(maintenance.refresh({ names: ["unknown"] })))._tag).toBe(
            "RegistryInputError",
          );
        }),
      ),
    );

    it.effect("recreates a missing owned copy from current registered content", () =>
      withRefreshFixture(["alpha"], "copy", (paths) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const maintenance = yield* SkillActivationMaintenance;
          yield* fs.writeFileString(path.join(paths.sourceRoot, "alpha", "resource.txt"), "two");
          yield* fs.remove(path.join(paths.localSkillsRoot, "alpha"), { recursive: true });
          expect((yield* maintenance.refresh({ names: ["alpha"] })).outcomes[0]?.status).toBe(
            "refreshed",
          );
          expect(
            yield* fs.readFileString(path.join(paths.localSkillsRoot, "alpha", "resource.txt")),
          ).toBe("two");
        }),
      ),
    );

    it.effect("preflights drift and unmanaged paths for the complete selected batch", () =>
      Effect.gen(function* () {
        const paths = yield* makeDotaiFixturePaths("dotai-maintenance-conflict-");
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        for (const name of ["alpha", "beta"])
          yield* writeSkillFixture(paths.sourceRoot, name, {
            name,
            description: name,
            extraFiles: { "resource.txt": "one" },
          });
        yield* runWithServices(
          makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
          Effect.gen(function* () {
            yield* (yield* Registry).register({
              source: paths.sourceRoot,
              names: ["alpha", "beta"],
            });
            yield* (yield* SkillActivations).add({ names: ["alpha", "beta"], mode: "copy" });
            const maintenance = yield* SkillActivationMaintenance;
            const store = yield* RegistryStore;
            const state = yield* store.read;
            yield* fs.writeFileString(path.join(paths.sourceRoot, "alpha", "resource.txt"), "two");
            yield* fs.writeFileString(
              path.join(paths.localSkillsRoot, "beta", "resource.txt"),
              "user edits",
            );
            yield* Effect.flip(maintenance.refresh({ names: ["alpha", "beta"] }));
            expect(
              yield* fs.readFileString(path.join(paths.localSkillsRoot, "alpha", "resource.txt")),
            ).toBe("one");
            yield* Effect.flip(maintenance.remove({ names: ["alpha", "beta"] }));
            expect(yield* fs.exists(path.join(paths.localSkillsRoot, "alpha"))).toBe(true);
            expect(
              yield* fs.readFileString(path.join(paths.localSkillsRoot, "beta", "resource.txt")),
            ).toBe("user edits");
            expect(yield* store.read).toEqual(state);
            yield* fs.makeDirectory(path.join(paths.localSkillsRoot, "unmanaged"));
            yield* fs.writeFileString(
              path.join(paths.localSkillsRoot, "unmanaged", "user.txt"),
              "preserve",
            );
            yield* Effect.flip(maintenance.remove({ names: ["unmanaged"] }));
            expect(
              yield* fs.readFileString(path.join(paths.localSkillsRoot, "unmanaged", "user.txt")),
            ).toBe("preserve");
            expect((yield* maintenance.remove({ names: ["absent"] })).outcomes).toEqual([
              { name: "absent", status: "absent" },
            ]);
            expect(yield* store.read).toEqual(state);
          }),
        );
        yield* fs.remove(paths.fixtureRoot, { recursive: true });
      }),
    );

    it.effect(
      "unlinks owned activations when their source is missing and preserves unrelated source bytes",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-remove-link-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          for (const name of ["alpha", "beta"])
            yield* writeSkillFixture(paths.sourceRoot, name, {
              name,
              description: name,
              extraFiles: { "resource.txt": "source" },
            });
          yield* runWithServices(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
            Effect.gen(function* () {
              yield* (yield* Registry).register({
                source: paths.sourceRoot,
                names: ["alpha", "beta"],
              });
              yield* (yield* SkillActivations).add({ names: ["alpha", "beta"], mode: "link" });
              yield* fs.remove(path.join(paths.sourceRoot, "alpha"), { recursive: true });
              expect(
                (yield* (yield* SkillActivationMaintenance).remove({ names: ["alpha"] })).outcomes,
              ).toEqual([{ name: "alpha", status: "removed" }]);
              expect(
                (yield* (yield* SkillActivations).list({})).entries.map((entry) => entry.name),
              ).toEqual(["beta"]);
              expect(
                yield* fs.readFileString(path.join(paths.sourceRoot, "beta", "resource.txt")),
              ).toBe("source");
              yield* (yield* RegistryMaintenance).unregister(["alpha"]);
            }),
          );
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "removes retired and missing copies, including portable snapshots with no local registry",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-remove-offline-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          for (const name of ["alpha", "beta", "gamma"])
            yield* writeSkillFixture(paths.sourceRoot, name, { name, description: name });
          yield* runWithServices(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
            Effect.gen(function* () {
              yield* (yield* Registry).register({
                source: paths.sourceRoot,
                names: ["alpha", "beta", "gamma"],
              });
              yield* (yield* SkillActivations).add({
                names: ["alpha", "beta", "gamma"],
                mode: "copy",
              });
              yield* (yield* RegistryMaintenance).unregister(["alpha", "beta", "gamma"]);
              yield* fs.remove(path.join(paths.localSkillsRoot, "alpha"), { recursive: true });
              expect(
                (yield* (yield* SkillActivationMaintenance).remove({ names: ["alpha"] }))
                  .outcomes[0]?.status,
              ).toBe("removed");
            }),
          );
          const home = path.join(paths.fixtureRoot, "other-home");
          yield* fs.makeDirectory(home);
          yield* runWithServices(
            makeDotaiTestLayer({ projectRoot: paths.projectRoot, homeRoot: home }).pipe(
              Layer.provideMerge(bunCoreLayer),
            ),
            Effect.gen(function* () {
              expect(
                (yield* (yield* SkillActivationMaintenance).remove({ names: ["beta"] })).outcomes[0]
                  ?.status,
              ).toBe("removed");
              expect(Option.isNone(yield* (yield* RegistryStore).read)).toBe(true);
              expect(
                (yield* (yield* SkillActivations).list({})).entries.map((entry) => entry.name),
              ).toEqual(["gamma"]);
            }),
          );
          expect(yield* fs.exists(path.join(paths.sourceRoot, "beta", "SKILL.md"))).toBe(true);
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "resumes refresh after re-registering the same origin but rejects a reused name from another origin",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-refresh-identity-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Alpha",
            extraFiles: { "resource.txt": "one" },
          });
          yield* runWithServices(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
            Effect.gen(function* () {
              const registry = yield* Registry;
              const registrations = yield* RegistryMaintenance;
              const maintenance = yield* SkillActivationMaintenance;
              yield* registry.register({ source: paths.sourceRoot, names: ["alpha"] });
              yield* (yield* SkillActivations).add({ names: ["alpha"], mode: "copy" });
              yield* registrations.unregister(["alpha"]);
              yield* fs.writeFileString(
                path.join(paths.sourceRoot, "alpha", "resource.txt"),
                "two",
              );
              yield* registry.register({ source: paths.sourceRoot, names: ["alpha"] });
              expect((yield* maintenance.refresh({ names: ["alpha"] })).outcomes[0]?.status).toBe(
                "refreshed",
              );
              yield* registrations.unregister(["alpha"]);
              const other = path.join(paths.fixtureRoot, "other-source");
              yield* fs.makeDirectory(other);
              yield* writeSkillFixture(other, "alpha", {
                name: "alpha",
                description: "Other alpha",
                extraFiles: { "resource.txt": "other" },
              });
              yield* registry.register({ source: other, names: ["alpha"] });
              yield* Effect.flip(maintenance.refresh({ names: ["alpha"] }));
              expect(
                yield* fs.readFileString(path.join(paths.localSkillsRoot, "alpha", "resource.txt")),
              ).toBe("two");
            }),
          );
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "stops a refresh batch after central save failure, retaining prior bytes and completed earlier work",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-refresh-partial-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          for (const name of ["alpha", "beta", "gamma"])
            yield* writeSkillFixture(paths.sourceRoot, name, {
              name,
              description: name,
              extraFiles: { "resource.txt": "one" },
            });
          let armed = false;
          let saves = 0;
          const failing = FileSystem.FileSystem.of({
            ...fs,
            rename: (oldPath, newPath) =>
              armed && newPath.endsWith("/skills-state.json") && ++saves === 2
                ? Effect.fail(
                    PlatformError.systemError({
                      _tag: "PermissionDenied",
                      module: "FileSystem",
                      method: "rename",
                      pathOrDescriptor: newPath,
                    }),
                  )
                : fs.rename(oldPath, newPath),
          });
          yield* runWithServices(
            makeMainLayer(
              RuntimeDirectories.layerForPaths({
                currentWorkingDirectory: paths.projectRoot,
                homeDirectory: paths.homeRoot,
              }),
            ).pipe(
              Layer.provide(Layer.succeed(FileSystem.FileSystem, failing)),
              Layer.provideMerge(bunCoreLayer),
            ),
            Effect.gen(function* () {
              yield* (yield* Registry).register({
                source: paths.sourceRoot,
                names: ["alpha", "beta", "gamma"],
              });
              yield* (yield* SkillActivations).add({
                names: ["alpha", "beta", "gamma"],
                mode: "copy",
              });
              for (const name of ["alpha", "beta", "gamma"])
                yield* fs.writeFileString(path.join(paths.sourceRoot, name, "resource.txt"), "two");
              armed = true;
              const failure = yield* Effect.flip(
                (yield* SkillActivationMaintenance).refresh({ names: ["alpha", "beta", "gamma"] }),
              );
              expect(failure._tag).toBe("RegistryError");
              if (failure._tag === "RegistryError") {
                expect(failure.reason).toContain("alpha (refreshed)");
                expect(failure.reason).toContain("Failed: beta");
                expect(failure.reason).toContain("Manual inspection");
                expect(failure.reason).toContain("skills-state.json");
              }
              expect(
                yield* fs.readFileString(path.join(paths.localSkillsRoot, "alpha", "resource.txt")),
              ).toBe("two");
              expect(
                yield* fs.readFileString(path.join(paths.localSkillsRoot, "beta", "resource.txt")),
              ).toBe("two");
              expect(
                yield* fs.readFileString(path.join(paths.localSkillsRoot, "gamma", "resource.txt")),
              ).toBe("one");
              const retained = (yield* fs.readDirectory(paths.localSkillsRoot)).filter((name) =>
                name.startsWith(".dotai-retained-"),
              );
              expect(retained).toHaveLength(1);
              const prior = retained[0];
              if (prior !== undefined)
                expect(
                  yield* fs.readFileString(path.join(paths.localSkillsRoot, prior, "resource.txt")),
                ).toBe("one");
              expect(yield* fs.exists((yield* (yield* RegistryStore).locations).lock)).toBe(false);
            }),
          );
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "rereads ownership after central save before accepting publication or deleting retained content",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-maintenance-verify-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Alpha",
            extraFiles: { "resource.txt": "one" },
          });
          let armed = false;
          const changing = FileSystem.FileSystem.of({
            ...fs,
            rename: (oldPath, newPath) =>
              fs
                .rename(oldPath, newPath)
                .pipe(
                  Effect.tap(() =>
                    armed && newPath.endsWith("/skills-state.json")
                      ? fs.writeFileString(
                          paths.lockfilePath,
                          '{"version":2,"unexpected":"external edit"}',
                        )
                      : Effect.void,
                  ),
                ),
          });
          yield* runWithServices(
            makeMainLayer(
              RuntimeDirectories.layerForPaths({
                currentWorkingDirectory: paths.projectRoot,
                homeDirectory: paths.homeRoot,
              }),
            ).pipe(
              Layer.provide(Layer.succeed(FileSystem.FileSystem, changing)),
              Layer.provideMerge(bunCoreLayer),
            ),
            Effect.gen(function* () {
              yield* (yield* Registry).register({ source: paths.sourceRoot, names: ["alpha"] });
              yield* (yield* SkillActivations).add({ names: ["alpha"], mode: "copy" });
              yield* fs.writeFileString(
                path.join(paths.sourceRoot, "alpha", "resource.txt"),
                "two",
              );
              armed = true;
              const failure = yield* Effect.flip(
                (yield* SkillActivationMaintenance).refresh({ names: ["alpha"] }),
              );
              expect(failure._tag).toBe("RegistryError");
              if (failure._tag === "RegistryError")
                expect(failure.reason).toContain("Completed: none");
              expect(yield* fs.readFileString(paths.lockfilePath)).toContain("external edit");
              const retained = (yield* fs.readDirectory(paths.localSkillsRoot)).filter((name) =>
                name.startsWith(".dotai-retained-"),
              );
              expect(retained).toHaveLength(1);
              const prior = retained[0];
              if (prior !== undefined)
                expect(
                  yield* fs.readFileString(path.join(paths.localSkillsRoot, prior, "resource.txt")),
                ).toBe("one");
            }),
          );
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "rejects altered saved ownership during add without reporting completion or deleting published bytes",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-add-final-verify-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Alpha",
          });
          let armed = false;
          const changing = FileSystem.FileSystem.of({
            ...fs,
            rename: (oldPath, newPath) =>
              fs
                .rename(oldPath, newPath)
                .pipe(
                  Effect.tap(() =>
                    armed && newPath.endsWith("/skills-state.json")
                      ? fs.writeFileString(
                          paths.lockfilePath,
                          '{"version":2,"unexpected":"preserve add ownership edit"}',
                        )
                      : Effect.void,
                  ),
                ),
          });
          yield* runWithServices(
            makeMainLayer(
              RuntimeDirectories.layerForPaths({
                currentWorkingDirectory: paths.projectRoot,
                homeDirectory: paths.homeRoot,
              }),
            ).pipe(
              Layer.provide(Layer.succeed(FileSystem.FileSystem, changing)),
              Layer.provideMerge(bunCoreLayer),
            ),
            Effect.gen(function* () {
              yield* (yield* Registry).register({ source: paths.sourceRoot, names: ["alpha"] });
              armed = true;
              const failure = yield* Effect.flip(
                (yield* SkillActivations).add({ names: ["alpha"], mode: "copy" }),
              );
              expect(failure._tag).toBe("RegistryError");
              if (failure._tag === "RegistryError")
                expect(failure.reason).toContain("Completed: none");
              expect(yield* fs.readFileString(paths.lockfilePath)).toContain(
                "preserve add ownership edit",
              );
              expect(yield* fs.exists(path.join(paths.localSkillsRoot, "alpha", "SKILL.md"))).toBe(
                true,
              );
            }),
          );
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "retains removed copies when a later target-manifest save fails and stops the removal batch",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-remove-partial-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          for (const name of ["alpha", "beta", "gamma"])
            yield* writeSkillFixture(paths.sourceRoot, name, {
              name,
              description: name,
              extraFiles: { "resource.txt": "prior" },
            });
          let armed = false;
          let saves = 0;
          const failing = FileSystem.FileSystem.of({
            ...fs,
            rename: (oldPath, newPath) =>
              armed && newPath.endsWith("/dotai-lock.json") && ++saves === 2
                ? Effect.fail(
                    PlatformError.systemError({
                      _tag: "PermissionDenied",
                      module: "FileSystem",
                      method: "rename",
                      pathOrDescriptor: newPath,
                    }),
                  )
                : fs.rename(oldPath, newPath),
          });
          yield* runWithServices(
            makeMainLayer(
              RuntimeDirectories.layerForPaths({
                currentWorkingDirectory: paths.projectRoot,
                homeDirectory: paths.homeRoot,
              }),
            ).pipe(
              Layer.provide(Layer.succeed(FileSystem.FileSystem, failing)),
              Layer.provideMerge(bunCoreLayer),
            ),
            Effect.gen(function* () {
              yield* (yield* Registry).register({
                source: paths.sourceRoot,
                names: ["alpha", "beta", "gamma"],
              });
              yield* (yield* SkillActivations).add({
                names: ["alpha", "beta", "gamma"],
                mode: "copy",
              });
              armed = true;
              const failure = yield* Effect.flip(
                (yield* SkillActivationMaintenance).remove({ names: ["alpha", "beta", "gamma"] }),
              );
              expect(failure._tag).toBe("RegistryError");
              if (failure._tag === "RegistryError") {
                expect(failure.reason).toContain("alpha (removed)");
                expect(failure.reason).toContain("Failed: beta");
              }
              expect(yield* fs.exists(path.join(paths.localSkillsRoot, "alpha"))).toBe(false);
              expect(yield* fs.exists(path.join(paths.localSkillsRoot, "beta"))).toBe(false);
              expect(
                yield* fs.readFileString(path.join(paths.localSkillsRoot, "gamma", "resource.txt")),
              ).toBe("prior");
              const retained = (yield* fs.readDirectory(paths.localSkillsRoot)).filter((name) =>
                name.startsWith(".dotai-retained-"),
              );
              expect(retained).toHaveLength(1);
              const prior = retained[0];
              if (prior !== undefined)
                expect(
                  yield* fs.readFileString(path.join(paths.localSkillsRoot, prior, "resource.txt")),
                ).toBe("prior");
            }),
          );
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "exposes refresh/remove selection and preserves internal activations under --all",
      () =>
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
              yield* fs.writeFileString(
                path.join(paths.sourceRoot, "alpha", "resource.txt"),
                "two",
              );
              yield* runDotaiCli(["skills", "refresh", "--all", "--non-interactive"]);
              expect(
                yield* fs.readFileString(path.join(paths.localSkillsRoot, "alpha", "resource.txt")),
              ).toBe("two");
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
