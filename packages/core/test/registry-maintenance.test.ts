import { SecureRandom } from "effect/crypto";
import { describe, expect, layer } from "@effect/vitest";
import {
  Effect,
  FileSystem,
  Layer,
  ManagedRuntime,
  Option,
  Path,
  PlatformError,
  Schema,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { Registry } from "../src/internal/registry/Registry.js";
import { RegistryMaintenance } from "../src/internal/registry/RegistryMaintenance.js";
import { RegistryStore } from "../src/internal/registry/RegistryStore.js";
import {
  CanonicalPathSchema,
  SkillNameSchema,
  TargetIdSchema,
} from "../src/internal/registry/RegistryState.js";
import { TargetManifestSchema } from "../src/internal/activation-ownership/TargetOwnership.js";
import { makeMainLayer } from "./internal-layer.js";
import { CoreConfig as RuntimeDirectories } from "../src/CoreConfig.js";
import {
  nodeCoreLayer,
  createBareGitSkillSource,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit.js";

type PlatformFailure = import("effect/PlatformError").PlatformError;
type RegistryTestServices =
  | Layer.Success<ReturnType<typeof makeDotaiTestLayer>>
  | Layer.Success<typeof nodeCoreLayer>;

interface GitRegistryFixture {
  readonly locator: string;
  readonly workingTree: string;
  readonly commitAndPush: (message: string) => Effect.Effect<void, PlatformFailure>;
}

const withGitRegistry = <A, E>(
  run: (fixture: GitRegistryFixture) => Effect.Effect<A, E, RegistryTestServices>,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
      const paths = yield* makeDotaiFixturePaths("registry-git-update-");
      yield* Effect.addFinalizer(() =>
        fs
          .remove(paths.fixtureRoot, { recursive: true })
          .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
      );
      const locator = yield* createBareGitSkillSource({
        fixtureRoot: paths.fixtureRoot,
        repositoryName: "source",
        writeSkills: (root) =>
          Effect.gen(function* () {
            for (const name of ["alpha", "beta"]) {
              yield* writeSkillFixture(root, name, {
                name,
                description: name,
                extraFiles: { resource: "one" },
              });
            }
          }),
      });
      const workingTree = path.join(paths.fixtureRoot, "source-worktree");
      const commitAndPush = Effect.fnUntraced(function* (message: string) {
        for (const args of [
          ["add", "."],
          ["commit", "-m", message],
          ["push", "origin", "HEAD"],
        ]) {
          yield* processes.string(ChildProcess.make("git", args, { cwd: workingTree }));
        }
      });
      const runtime = yield* Effect.acquireRelease(
        Effect.sync(() =>
          ManagedRuntime.make(makeDotaiTestLayer(paths).pipe(Layer.provideMerge(nodeCoreLayer))),
        ),
        (runtime) => runtime.disposeEffect,
      );
      return yield* Effect.promise((signal) =>
        runtime.runPromise(run({ locator, workingTree, commitAndPush }), { signal }),
      );
    }),
  );

const alphaName = SkillNameSchema.make("alpha");
const betaName = SkillNameSchema.make("beta");
const gammaName = SkillNameSchema.make("gamma");
const otherAlphaName = SkillNameSchema.make("other-alpha");
const pinnedAlphaName = SkillNameSchema.make("pinned-alpha");

describe("registry maintenance", () => {
  layer(nodeCoreLayer)("Node platform", (platformIt) => {
    platformIt.effect(
      "retains the failed Git publication's prior bytes and stops later skills after a central-save failure",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("registry-update-failure-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
          const locator = yield* createBareGitSkillSource({
            fixtureRoot: paths.fixtureRoot,
            repositoryName: "source",
            writeSkills: (root) =>
              Effect.gen(function* () {
                for (const name of ["alpha", "beta", "gamma"]) {
                  yield* writeSkillFixture(root, name, {
                    name,
                    description: "one",
                  });
                }
              }),
          });
          let injectFailure = false;
          let saves = 0;
          const failing = FileSystem.FileSystem.of({
            ...fs,
            rename: (oldPath, newPath) =>
              injectFailure && newPath.endsWith("/skills-state.json") && ++saves === 2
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
          const runtime = makeMainLayer(
            RuntimeDirectories.layerForPaths({
              platform: process.platform,
              currentWorkingDirectory: paths.projectRoot,
              homeDirectory: paths.homeRoot,
            }),
          ).pipe(
            Layer.provideMerge(
              Layer.mergeAll(nodeCoreLayer, Layer.succeed(FileSystem.FileSystem, failing)),
            ),
            ManagedRuntime.make,
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                const maintenance = yield* RegistryMaintenance;
                const store = yield* RegistryStore;
                yield* registry.register({ source: locator, names: ["alpha", "beta", "gamma"] });
                const locations = yield* store.locations;
                const stagingRoot = path.join(locations.root, ".skills-staging");
                const priorStaging = (yield* fs.readDirectory(stagingRoot)).sort();
                const betaReference = yield* registry.reference(betaName);
                const priorBeta = yield* fs.readLink(betaReference);
                const priorBetaBytes = yield* fs.readFileString(path.join(priorBeta, "SKILL.md"));
                const workingTree = path.join(paths.fixtureRoot, "source-worktree");
                for (const name of ["alpha", "beta", "gamma"]) {
                  yield* writeSkillFixture(workingTree, name, { name, description: "two" });
                }
                for (const args of [
                  ["add", "."],
                  ["commit", "-m", "advance"],
                  ["push", "origin", "HEAD"],
                ]) {
                  yield* processes.string(ChildProcess.make("git", args, { cwd: workingTree }));
                }
                injectFailure = true;
                const failure = yield* Effect.flip(
                  maintenance.update({ names: ["alpha", "beta", "gamma"] }),
                );
                expect(String(failure)).toContain("alpha (updated)");
                expect(String(failure)).toContain("Failed: beta");
                expect(String(failure)).toContain("Verified unchanged: gamma");
                expect(String(failure)).toContain("Verified prior bytes retained: beta");
                expect(String(failure)).toContain("Manual inspection");
                expect(String(failure)).toContain(priorBeta);
                expect(
                  yield* fs.readFileString(
                    path.join(yield* registry.reference(alphaName), "SKILL.md"),
                  ),
                ).toContain("description: two");
                expect(yield* fs.readFileString(path.join(priorBeta, "SKILL.md"))).toBe(
                  priorBetaBytes,
                );
                expect(yield* fs.readFileString(path.join(betaReference, "SKILL.md"))).toContain(
                  "description: two",
                );
                expect(
                  yield* fs.readFileString(
                    path.join(yield* registry.reference(gammaName), "SKILL.md"),
                  ),
                ).toContain("description: one");
                expect((yield* fs.readDirectory(stagingRoot)).sort()).toEqual(priorStaging);
                expect(yield* fs.exists(locations.lock)).toBe(false);
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
    platformIt.effect(
      "observes only selected live sources, preserves no-op generations and lists invalid siblings independently",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("registry-observe-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          for (const name of ["alpha", "beta"]) {
            yield* writeSkillFixture(paths.sourceRoot, name, {
              name,
              description: name,
              extraFiles: { resource: "one" },
            });
          }
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(nodeCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                const maintenance = yield* RegistryMaintenance;
                const store = yield* RegistryStore;
                yield* registry.register({ source: paths.sourceRoot, names: ["alpha", "beta"] });
                const initial = yield* store.read;
                expect(
                  (yield* maintenance.update({ names: ["alpha"] })).map((entry) => entry.status),
                ).toEqual(["unchanged"]);
                expect(yield* store.read).toEqual(initial);
                yield* fs.writeFileString(path.join(paths.sourceRoot, "alpha", "resource"), "two");
                yield* fs.writeFileString(path.join(paths.sourceRoot, "beta", "resource"), "two");
                expect(
                  (yield* maintenance.list()).filter(
                    (entry) => entry.state === "available" && entry.changed,
                  ).length,
                ).toBe(2);
                expect((yield* maintenance.update({ names: ["alpha"] }))[0]?.status).toBe(
                  "observed",
                );
                expect(
                  (yield* maintenance.list())
                    .filter((entry) => entry.state === "available" && entry.changed)
                    .map((entry) => (entry.state === "available" ? entry.skill.name : "")),
                ).toEqual(["beta"]);
                const after = yield* store.read;
                expect(
                  (yield* Effect.flip(
                    maintenance.update({ names: ["alpha"], discardLocalChanges: true }),
                  ))._tag,
                ).toBe("RegistryInputError");
                expect(yield* store.read).toEqual(after);
                yield* fs.remove(path.join(paths.sourceRoot, "beta"), { recursive: true });
                expect(
                  (yield* maintenance.list()).find(
                    (entry) => entry.state === "unavailable" && entry.name === "beta",
                  )?.state,
                ).toBe("unavailable");
                expect((yield* registry.catalog()).map((entry) => entry.name)).toEqual(["alpha"]);
                expect((yield* maintenance.unregister(["beta"]))[0]?.status).toBe("unregistered");
                expect((yield* maintenance.unregister(["beta"]))[0]?.status).toBe("absent");
                expect(
                  yield* fs.readFileString(path.join(paths.sourceRoot, "alpha", "resource")),
                ).toBe("two");
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    platformIt.effect("publishes only a selected Git skill and reapplies its registered name", () =>
      withGitRegistry(({ locator, workingTree, commitAndPush }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const registry = yield* Registry;
          const maintenance = yield* RegistryMaintenance;
          yield* registry.register({
            source: locator,
            names: ["alpha", "beta"],
            renames: { alpha: "other-alpha" },
          });
          expect(
            (yield* Effect.flip(maintenance.update({ names: ["other-alpha"], path: workingTree })))
              ._tag,
          ).toBe("RegistryInputError");
          const beta = yield* registry.inspect(betaName);
          for (const name of ["alpha", "beta"]) {
            yield* fs.writeFileString(path.join(workingTree, name, "resource"), "two");
          }
          yield* commitAndPush("changed resources");
          expect((yield* maintenance.update({ names: ["other-alpha"] }))[0]?.status).toBe(
            "updated",
          );
          const reference = yield* registry.reference(otherAlphaName);
          expect(yield* fs.readFileString(path.join(reference, "resource"))).toBe("two");
          expect(yield* fs.readFileString(path.join(reference, "SKILL.md"))).toContain(
            "name: other-alpha",
          );
          expect(yield* registry.inspect(betaName)).toEqual(beta);
          expect(yield* fs.readFileString(path.join(workingTree, "alpha", "resource"))).toBe("two");
        }),
      ),
    );

    platformIt.effect("keeps a verified Git commit pin unchanged when its source advances", () =>
      withGitRegistry(({ locator, workingTree, commitAndPush }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const registry = yield* Registry;
          const maintenance = yield* RegistryMaintenance;
          yield* registry.register({ source: locator, names: ["alpha"] });
          const alpha = yield* registry.inspect(alphaName);
          if (alpha.snapshot.kind !== "git") {
            return expect.fail("Expected Git snapshot");
          }
          yield* registry.register({
            source: `${locator}#${alpha.snapshot.commit}`,
            names: ["alpha"],
            renames: { alpha: "pinned-alpha" },
          });
          yield* fs.writeFileString(path.join(workingTree, "alpha", "resource"), "two");
          yield* commitAndPush("advance beyond pinned commit");
          expect((yield* maintenance.update({ names: ["pinned-alpha"] }))[0]?.status).toBe(
            "unchanged",
          );
          const pinned = yield* registry.reference(pinnedAlphaName);
          expect(yield* fs.readFileString(path.join(pinned, "resource"))).toBe("one");
        }),
      ),
    );

    platformIt.effect(
      "preserves delivered content when only an unselected Git sibling changes",
      () =>
        withGitRegistry(({ locator, workingTree, commitAndPush }) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const registry = yield* Registry;
            const maintenance = yield* RegistryMaintenance;
            yield* registry.register({
              source: locator,
              names: ["alpha", "beta"],
              renames: { alpha: "other-alpha" },
            });
            const beta = yield* registry.inspect(betaName);
            const deliveredBefore = (yield* registry.inspect(otherAlphaName)).snapshot.digest;
            yield* fs.writeFileString(
              path.join(workingTree, "beta", "SKILL.md"),
              "invalid unselected sibling",
            );
            yield* commitAndPush("change unselected sibling only");
            yield* maintenance.update({ names: ["other-alpha"] });
            expect((yield* registry.inspect(otherAlphaName)).snapshot.digest).toEqual(
              deliveredBefore,
            );
            expect(yield* registry.inspect(betaName)).toEqual(beta);
          }),
        ),
    );

    platformIt.effect(
      "protects managed Git edits until an explicitly selected update discards them",
      () =>
        withGitRegistry(({ locator, workingTree, commitAndPush }) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const registry = yield* Registry;
            const maintenance = yield* RegistryMaintenance;
            const store = yield* RegistryStore;
            yield* registry.register({
              source: locator,
              names: ["alpha"],
              renames: { alpha: "other-alpha" },
            });
            const reference = yield* registry.reference(otherAlphaName);
            yield* fs.writeFileString(path.join(workingTree, "alpha", "resource"), "two");
            yield* commitAndPush("advance original source");
            yield* fs.writeFileString(path.join(reference, "resource"), "managed edit");
            const before = yield* store.read;
            expect((yield* Effect.flip(maintenance.update({ names: ["other-alpha"] })))._tag).toBe(
              "RegistryError",
            );
            expect((yield* Effect.flip(maintenance.unregister(["other-alpha"])))._tag).toBe(
              "RegistryError",
            );
            expect(yield* store.read).toEqual(before);
            expect(
              (yield* maintenance.update({ names: ["other-alpha"], discardLocalChanges: true }))[0]
                ?.status,
            ).toBe("updated");
            expect(yield* fs.readFileString(path.join(reference, "resource"))).toBe("two");
            expect(yield* fs.readFileString(path.join(workingTree, "alpha", "resource"))).toBe(
              "two",
            );
            expect((yield* maintenance.unregister(["other-alpha"]))[0]?.status).toBe(
              "unregistered",
            );
          }),
        ),
    );

    platformIt.effect("retains private Git content when unregistering a missing publication", () =>
      withGitRegistry(({ locator }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const registry = yield* Registry;
          const maintenance = yield* RegistryMaintenance;
          yield* registry.register({ source: locator, names: ["alpha", "beta"] });
          const beta = yield* registry.inspect(betaName);
          const reference = yield* registry.reference(alphaName);
          const privateContent = yield* fs.readLink(reference);
          yield* fs.remove(reference);
          const removedMissing = yield* maintenance.unregister(["alpha"]);
          expect(
            removedMissing[0]?.retained.some(
              (material) => material.path === path.dirname(privateContent),
            ),
          ).toBe(true);
          expect(yield* fs.exists(privateContent)).toBe(true);
          expect((yield* registry.inspect(betaName)).snapshot).toEqual(beta.snapshot);
        }),
      ),
    );

    platformIt.effect("validates every selected source before recording observations", () =>
      Effect.gen(function* () {
        const paths = yield* makeDotaiFixturePaths("registry-preflight-");
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        for (const name of ["alpha", "beta"]) {
          yield* writeSkillFixture(paths.sourceRoot, name, { name, description: name });
        }
        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(paths).pipe(Layer.provideMerge(nodeCoreLayer)),
        );
        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              const registry = yield* Registry;
              const maintenance = yield* RegistryMaintenance;
              const store = yield* RegistryStore;
              yield* registry.register({ source: paths.sourceRoot, names: ["alpha", "beta"] });
              const before = yield* store.read;
              yield* fs.writeFileString(path.join(paths.sourceRoot, "alpha", "new"), "changed");
              yield* writeSkillFixture(paths.sourceRoot, "beta", {
                name: "beta",
                description: "beta",
                dependencies: ["other"],
              });
              expect(
                (yield* Effect.flip(maintenance.update({ names: ["alpha", "beta"] })))._tag,
              ).toBe("RegistryError");
              expect(yield* store.read).toEqual(before);
            }),
          ),
        ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
        yield* fs.remove(paths.fixtureRoot, { recursive: true });
      }),
    );

    platformIt.effect(
      "blocks active and uncertain links, reconciles proven removed usage and retains copies",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("registry-links-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const secureRandom = yield* SecureRandom.SecureRandom;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "alpha",
            extraFiles: { resource: "original" },
          });
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(nodeCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                const maintenance = yield* RegistryMaintenance;
                const store = yield* RegistryStore;
                yield* registry.register({ source: paths.sourceRoot, names: ["alpha"] });
                const initial = yield* store.read;
                if (Option.isNone(initial)) {
                  return expect.fail("Missing state");
                }
                const registration = initial.value.entries[alphaName];
                if (registration === undefined) {
                  return expect.fail("Missing registration");
                }
                const targetId = TargetIdSchema.make(yield* secureRandom.uuidV4());
                const canonicalTarget = CanonicalPathSchema.make(
                  yield* fs.realPath(paths.projectRoot),
                );
                const reference = yield* registry.reference(alphaName);
                const manifest = TargetManifestSchema.make({
                  version: 2,
                  targetId,
                  skills: {
                    [alphaName]: {
                      kind: "link",
                      registryId: initial.value.registryId,
                      registrationId: registration.registrationId,
                    },
                  },
                });
                const manifestPath = path.join(paths.projectRoot, "dotai-lock.json");
                const destination = path.join(paths.localSkillsRoot, "alpha");
                yield* fs.writeFileString(
                  manifestPath,
                  yield* Schema.encodeEffect(Schema.fromJsonString(TargetManifestSchema))(manifest),
                );
                yield* fs.symlink(reference, destination);
                yield* store.withWriter(Option.some(initial.value.generation), (current, publish) =>
                  publish((save) =>
                    save({
                      ...current,
                      targets: {
                        [targetId]: {
                          path: canonicalTarget,
                          skills: {
                            [alphaName]: {
                              mode: "link",
                              registrationId: registration.registrationId,
                            },
                          },
                        },
                      },
                    }),
                  ),
                );
                expect(String(yield* Effect.flip(maintenance.unregister(["alpha"])))).toContain(
                  "active managed link",
                );
                yield* fs.remove(destination);
                expect(String(yield* Effect.flip(maintenance.unregister(["alpha"])))).toContain(
                  "uncertain",
                );
                yield* fs.writeFileString(
                  manifestPath,
                  yield* Schema.encodeEffect(Schema.fromJsonString(TargetManifestSchema))({
                    ...manifest,
                    skills: {},
                  }),
                );
                expect((yield* maintenance.unregister(["alpha"]))[0]?.status).toBe("unregistered");
                const after = yield* store.read;
                expect(
                  Option.isSome(after) ? after.value.targets[targetId]?.skills : undefined,
                ).toEqual({});
                expect(
                  yield* fs.readFileString(path.join(paths.sourceRoot, "alpha", "resource")),
                ).toBe("original");
                yield* registry.register({ source: paths.sourceRoot, names: ["alpha"] });
                const state = yield* store.read;
                const view = yield* registry.inspect(alphaName);
                if (Option.isNone(state)) {
                  return expect.fail("Missing state");
                }
                const copyTargetId = TargetIdSchema.make(yield* secureRandom.uuidV4());
                yield* store.withWriter(Option.some(state.value.generation), (current, publish) =>
                  publish((save) =>
                    save({
                      ...current,
                      targets: {
                        ...current.targets,
                        [copyTargetId]: {
                          path: CanonicalPathSchema.make(
                            path.join(paths.fixtureRoot, "offline-copy"),
                          ),
                          skills: {
                            [alphaName]: { mode: "copy", registrationId: view.registrationId },
                          },
                        },
                      },
                    }),
                  ),
                );
                expect((yield* maintenance.unregister(["alpha"]))[0]?.status).toBe("unregistered");
                const copiesRetained = yield* store.read;
                expect(
                  Option.isSome(copiesRetained)
                    ? copiesRetained.value.targets[copyTargetId]?.skills[alphaName]?.mode
                    : undefined,
                ).toBe("copy");
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
  });
});
