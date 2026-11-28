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
import { Registry } from "../src/internal/registry/Registry";
import { RegistryMaintenance } from "../src/internal/registry/RegistryMaintenance";
import {
  CentralStateSchema,
  StoredCentralStateSchema,
} from "../src/internal/registry/RegistryState";
import { RegistryStore } from "../src/internal/registry/RegistryStore";
import { SkillActivations } from "../src/internal/skills/SkillActivations";
import { SkillActivationMaintenance } from "../src/internal/skills/SkillActivationMaintenance";
import { ProjectContextSync } from "../src/internal/project-context/ProjectContextSync";
import { ProjectContextStatus } from "../src/internal/project-context/ProjectContextStatus";
import { CoreConfig } from "../src/CoreConfig";
import { makeMainLayer } from "../src/internal/InternalLayer";
import {
  bunCoreLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit";

type Fixture = import("./dotai-test-kit").DotaiFixturePaths;
type Services =
  | Layer.Success<ReturnType<typeof makeDotaiTestLayer>>
  | Layer.Success<typeof bunCoreLayer>;
const withRelocation = <A, E>(run: (fixture: Fixture) => Effect.Effect<A, E, Services>) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const fixture = yield* makeDotaiFixturePaths("registry-relocation-");
      yield* Effect.addFinalizer(() =>
        fs
          .remove(fixture.fixtureRoot, { recursive: true })
          .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
      );
      for (const name of ["alpha", "beta"])
        yield* writeSkillFixture(fixture.sourceRoot, name, {
          name,
          description: name,
          extraFiles: { resource: "one" },
        });
      const runtime = yield* Effect.acquireRelease(
        Effect.sync(() =>
          ManagedRuntime.make(makeDotaiTestLayer(fixture).pipe(Layer.provideMerge(bunCoreLayer))),
        ),
        (runtime) => runtime.disposeEffect,
      );
      return yield* Effect.promise((signal) => runtime.runPromise(run(fixture), { signal }));
    }),
  );

const contextOptions = (fixture: Fixture) =>
  ({
    invocationWorkingDirectory: fixture.projectRoot,
    catalog: { kind: "registry" },
    mode: "sync",
  }) satisfies import("../src/internal/project-context/ProjectContextSync").ProjectContextPreflightOptions;

describe("explicit local registry relocation", () => {
  layer(bunCoreLayer)("real local filesystem", (it) => {
    it.effect(
      "keeps IDs, usage and stable links while refreshing copies and context captured before repeated moves",
      () =>
        withRelocation((fixture) =>
          Effect.scoped(
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const registry = yield* Registry;
              const maintenance = yield* RegistryMaintenance;
              const activations = yield* SkillActivations;
              const copies = yield* SkillActivationMaintenance;
              const context = yield* ProjectContextSync;
              const store = yield* RegistryStore;
              yield* registry.register({ source: fixture.sourceRoot, names: ["alpha", "beta"] });
              yield* activations.add({ names: ["alpha"], mode: "copy" });
              yield* activations.add({ names: ["alpha"], mode: "link", global: true });
              const linkedProject = path.join(fixture.fixtureRoot, "linked-project");
              yield* fs.makeDirectory(linkedProject);
              yield* activations.add({ names: ["alpha"], mode: "link", target: linkedProject });
              yield* (yield* context.preflight({ ...contextOptions(fixture), mode: "add" })).apply([
                "alpha",
                "beta",
              ]);
              const before = yield* store.read;
              if (Option.isNone(before)) return expect.fail("Missing registration state");
              const reference = yield* registry.reference("alpha");
              const originalSnapshot = (yield* registry.inspect("alpha")).snapshot;
              const betaSnapshot = (yield* registry.inspect("beta")).snapshot;
              const ordinaryManifest = yield* fs.readFileString(fixture.lockfilePath);
              const contextManifest = path.join(
                fixture.projectRoot,
                ".agents/context/project-skills.json",
              );
              const provenance = yield* fs.readFileString(contextManifest);
              const routes = yield* fs.readFileString(path.join(fixture.projectRoot, "AGENTS.md"));
              const second = path.join(fixture.fixtureRoot, "second/alpha");
              yield* fs.makeDirectory(path.dirname(second));
              yield* fs.rename(path.join(fixture.sourceRoot, "alpha"), second);
              yield* fs.writeFileString(path.join(second, "resource"), "two");
              expect(
                (yield* maintenance.update({ names: ["alpha"], path: second }))[0]?.knownLinks,
              ).toBe(2);
              const third = path.join(fixture.fixtureRoot, "third/alpha");
              yield* fs.makeDirectory(path.dirname(third));
              yield* fs.rename(second, third);
              yield* maintenance.update({ names: ["alpha"], path: third });
              const after = yield* store.read;
              if (Option.isNone(after)) return expect.fail("Missing relocated state");
              expect(after.value.registryId).toBe(before.value.registryId);
              expect(after.value.entries["alpha"]?.registrationId).toBe(
                before.value.entries["alpha"]?.registrationId,
              );
              expect(after.value.targets).toEqual(before.value.targets);
              expect(after.value.entries["beta"]).toEqual(before.value.entries["beta"]);
              expect(yield* registry.reference("alpha")).toBe(reference);
              expect(yield* registry.matchesSource("alpha", originalSnapshot)).toBe(true);
              expect(
                yield* fs.readFileString(path.join(linkedProject, ".agents/skills/alpha/resource")),
              ).toBe("two");
              expect(
                yield* fs.readFileString(
                  path.join(fixture.homeRoot, ".agents/skills/alpha/resource"),
                ),
              ).toBe("two");
              expect(yield* fs.readFileString(fixture.lockfilePath)).toBe(ordinaryManifest);
              expect(yield* fs.readFileString(contextManifest)).toBe(provenance);
              expect(yield* fs.readFileString(path.join(fixture.projectRoot, "AGENTS.md"))).toBe(
                routes,
              );
              expect(
                yield* fs.readFileString(path.join(fixture.localSkillsRoot, "alpha/resource")),
              ).toBe("one");
              expect(
                (yield* activations.list({})).entries.find((entry) => entry.name === "alpha")
                  ?.state,
              ).toBe("update available");
              expect((yield* copies.refresh({ names: ["alpha"] })).outcomes[0]?.status).toBe(
                "refreshed",
              );
              expect(
                yield* fs.readFileString(path.join(fixture.localSkillsRoot, "alpha/resource")),
              ).toBe("two");
              yield* fs.writeFileString(
                path.join(fixture.sourceRoot, "beta/resource"),
                "unselected change",
              );
              const status = yield* (yield* ProjectContextStatus).inspect({
                invocationWorkingDirectory: fixture.projectRoot,
              });
              expect(status.sources.map((source) => source.state)).toEqual([
                "update-available",
                "update-available",
              ]);
              const prepared = yield* context.preflight(contextOptions(fixture));
              expect((yield* prepared.preview(["alpha"])).plan.steps[0]?._tag).toBe("Replace");
              yield* prepared.apply(["alpha"]);
              expect(
                yield* fs.readFileString(
                  path.join(fixture.projectRoot, ".agents/context/project-skills/alpha/resource"),
                ),
              ).toBe("two");
              expect(
                yield* fs.readFileString(
                  path.join(fixture.projectRoot, ".agents/context/project-skills/beta/resource"),
                ),
              ).toBe("one");
              const current = yield* context.preflight(contextOptions(fixture));
              expect(
                current.registry.skills.find((skill) => skill.name === "beta")?.snapshot,
              ).toEqual(betaSnapshot);
              expect(current.currentSkills.map((skill) => skill.name)).toEqual(["beta"]);
              expect(yield* fs.readFileString(path.join(third, "resource"))).toBe("two");
            }),
          ),
        ),
    );

    it.effect(
      "identical-content relocation and later refresh/sync preserve historical provenance without project churn",
      () =>
        withRelocation((fixture) =>
          Effect.scoped(
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const registry = yield* Registry;
              const maintenance = yield* RegistryMaintenance;
              const activations = yield* SkillActivations;
              const context = yield* ProjectContextSync;
              const store = yield* RegistryStore;
              yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
              yield* activations.add({ names: ["alpha"], mode: "copy" });
              yield* (yield* context.preflight({ ...contextOptions(fixture), mode: "add" })).apply([
                "alpha",
              ]);
              const files = [
                fixture.lockfilePath,
                path.join(fixture.projectRoot, ".agents/context/project-skills.json"),
                path.join(fixture.projectRoot, "AGENTS.md"),
              ];
              const before = yield* Effect.forEach(files, (file) => fs.readFileString(file));
              const destination = path.join(fixture.fixtureRoot, "moved/alpha");
              yield* fs.makeDirectory(path.dirname(destination));
              yield* fs.rename(path.join(fixture.sourceRoot, "alpha"), destination);
              yield* maintenance.update({ names: ["alpha"], path: destination });
              const relocated = yield* store.read;
              expect(
                (yield* maintenance.update({ names: ["alpha"], path: destination }))[0]?.status,
              ).toBe("unchanged");
              expect(yield* store.read).toEqual(relocated);
              expect(
                (yield* (yield* SkillActivationMaintenance).refresh({ names: ["alpha"] }))
                  .outcomes[0]?.status,
              ).toBe("unchanged");
              expect((yield* context.preflight(contextOptions(fixture))).currentSkills).toEqual([]);
              const status = yield* (yield* ProjectContextStatus).inspect({
                invocationWorkingDirectory: fixture.projectRoot,
              });
              expect(status.sources[0]?.state).toBe("current");
              expect(yield* Effect.forEach(files, (file) => fs.readFileString(file))).toEqual(
                before,
              );
              expect(yield* store.read).toEqual(relocated);
            }),
          ),
        ),
    );

    it.effect(
      "preserves local edits in ordinary copies and context snapshots after relocation",
      () =>
        withRelocation((fixture) =>
          Effect.scoped(
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              yield* (yield* Registry).register({ source: fixture.sourceRoot, names: ["alpha"] });
              yield* (yield* SkillActivations).add({ names: ["alpha"], mode: "copy" });
              const context = yield* ProjectContextSync;
              yield* (yield* context.preflight({ ...contextOptions(fixture), mode: "add" })).apply([
                "alpha",
              ]);
              const copy = path.join(fixture.localSkillsRoot, "alpha/resource");
              const snapshot = path.join(
                fixture.projectRoot,
                ".agents/context/project-skills/alpha/resource",
              );
              yield* fs.writeFileString(copy, "ordinary edit");
              yield* fs.writeFileString(snapshot, "context edit");
              const moved = path.join(fixture.fixtureRoot, "moved/alpha");
              yield* writeSkillFixture(path.dirname(moved), "alpha", {
                name: "alpha",
                description: "alpha",
                extraFiles: { resource: "two" },
              });
              yield* (yield* RegistryMaintenance).update({ names: ["alpha"], path: moved });
              expect(
                String(
                  yield* Effect.flip(
                    (yield* SkillActivationMaintenance).refresh({ names: ["alpha"] }),
                  ),
                ),
              ).toContain("local edits");
              const prepared = yield* context.preflight(contextOptions(fixture));
              expect(prepared.currentSkills).toEqual([]);
              expect(
                prepared.diagnostics.some((diagnostic) =>
                  diagnostic.reason.includes("preserve edits"),
                ),
              ).toBe(true);
              expect(yield* fs.readFileString(copy)).toBe("ordinary edit");
              expect(yield* fs.readFileString(snapshot)).toBe("context edit");
            }),
          ),
        ),
    );

    it.effect(
      "rejects invalid destination toolboxes and unowned registry replacements without changing authority",
      () =>
        withRelocation((fixture) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const registry = yield* Registry;
            const maintenance = yield* RegistryMaintenance;
            const store = yield* RegistryStore;
            yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
            const reference = yield* registry.reference("alpha");
            const original = yield* fs.readLink(reference);
            const before = yield* store.read;
            yield* writeSkillFixture(path.join(fixture.fixtureRoot, "bad-name"), "alpha", {
              name: "beta",
              description: "wrong name",
            });
            yield* writeSkillFixture(fixture.fixtureRoot, "wrong-directory", {
              name: "alpha",
              description: "wrong directory",
            });
            yield* writeSkillFixture(path.join(fixture.fixtureRoot, "dependencies"), "alpha", {
              name: "alpha",
              description: "invalid",
              dependencies: ["beta"],
            });
            const escaped = path.join(fixture.fixtureRoot, "escaped/alpha");
            yield* writeSkillFixture(path.dirname(escaped), "alpha", {
              name: "alpha",
              description: "escape",
            });
            yield* fs.symlink(
              path.join(fixture.sourceRoot, "beta/SKILL.md"),
              path.join(escaped, "escape"),
            );
            const invalid = [
              "missing",
              "source",
              "bad-name/alpha",
              "wrong-directory",
              "dependencies/alpha",
              "escaped/alpha",
              "source/alpha/SKILL.md",
            ];
            for (const location of invalid) {
              yield* Effect.flip(
                maintenance.update({
                  names: ["alpha"],
                  path: path.join(fixture.fixtureRoot, location),
                }),
              );
              expect(yield* store.read).toEqual(before);
              expect(yield* fs.readLink(reference)).toBe(original);
            }
            for (const names of [[], ["alpha", "beta"], ["alpha", "alpha"]])
              expect((yield* Effect.flip(maintenance.update({ names, path: original })))._tag).toBe(
                "RegistryInputError",
              );
            expect(
              (yield* Effect.flip(
                maintenance.update({ names: ["alpha"], path: original, discardLocalChanges: true }),
              ))._tag,
            ).toBe("RegistryInputError");
            yield* fs.remove(reference);
            yield* fs.symlink(path.join(fixture.sourceRoot, "beta"), reference);
            expect(
              String(yield* Effect.flip(maintenance.update({ names: ["alpha"], path: original }))),
            ).toContain("differs from recorded source");
            expect(yield* store.read).toEqual(before);
            expect(yield* fs.readLink(reference)).toBe(path.join(fixture.sourceRoot, "beta"));
          }),
        ),
    );

    it.effect(
      "does not reconnect historical snapshots to an unrelated same-name registration or inherit its removed history",
      () =>
        withRelocation((fixture) =>
          Effect.scoped(
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const registry = yield* Registry;
              const maintenance = yield* RegistryMaintenance;
              const context = yield* ProjectContextSync;
              yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
              yield* (yield* SkillActivations).add({ names: ["alpha"], mode: "copy" });
              yield* (yield* context.preflight({ ...contextOptions(fixture), mode: "add" })).apply([
                "alpha",
              ]);
              const original = (yield* registry.inspect("alpha")).snapshot;
              const moved = path.join(fixture.fixtureRoot, "moved/alpha");
              yield* writeSkillFixture(path.dirname(moved), "alpha", {
                name: "alpha",
                description: "alpha",
                extraFiles: { resource: "one" },
              });
              yield* maintenance.update({ names: ["alpha"], path: moved });
              yield* maintenance.unregister(["alpha"]);
              yield* registry.register({ source: moved, names: ["alpha"] });
              expect(yield* registry.matchesSource("alpha", original)).toBe(false);
              expect(
                String(
                  yield* Effect.flip(
                    (yield* SkillActivationMaintenance).refresh({ names: ["alpha"] }),
                  ),
                ),
              ).toContain("different original source");
              const prepared = yield* context.preflight(contextOptions(fixture));
              expect(prepared.currentSkills).toEqual([]);
              expect(prepared.diagnostics[0]?.reason).toContain("explicit reassociation");
              const report = yield* (yield* ProjectContextStatus).inspect({
                invocationWorkingDirectory: fixture.projectRoot,
              });
              expect(report.sources[0]?.state).toBe("identity-conflict");
              expect(
                yield* fs.readFileString(
                  path.join(fixture.projectRoot, ".agents/context/project-skills/alpha/resource"),
                ),
              ).toBe("one");
            }),
          ),
        ),
    );

    it.effect(
      "keeps direct-source context on its recorded source when the same registry name relocates",
      () =>
        withRelocation((fixture) =>
          Effect.scoped(
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const registry = yield* Registry;
              const context = yield* ProjectContextSync;
              yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
              yield* (yield* context.preflight({
                ...contextOptions(fixture),
                mode: "add",
                catalog: { kind: "source", source: fixture.sourceRoot },
              })).apply(["alpha"]);
              const manifestPath = path.join(
                fixture.projectRoot,
                ".agents/context/project-skills.json",
              );
              const before = yield* fs.readFileString(manifestPath);
              const moved = path.join(fixture.fixtureRoot, "moved/alpha");
              yield* writeSkillFixture(path.dirname(moved), "alpha", {
                name: "alpha",
                description: "alpha",
                extraFiles: { resource: "new registry content" },
              });
              yield* (yield* RegistryMaintenance).update({ names: ["alpha"], path: moved });
              expect((yield* context.preflight(contextOptions(fixture))).currentSkills).toEqual([]);
              expect(
                (yield* (yield* ProjectContextStatus).inspect({
                  invocationWorkingDirectory: fixture.projectRoot,
                })).sources[0]?.state,
              ).toBe("current");
              yield* fs.writeFileString(
                path.join(fixture.sourceRoot, "alpha/resource"),
                "direct update",
              );
              const direct = yield* context.preflight({
                ...contextOptions(fixture),
                catalog: { kind: "source", source: fixture.sourceRoot },
              });
              expect(direct.currentSkills.map((skill) => skill.name)).toEqual(["alpha"]);
              expect(yield* fs.readFileString(manifestPath)).toBe(before);
              yield* direct.apply(["alpha"]);
              expect(
                yield* fs.readFileString(
                  path.join(fixture.projectRoot, ".agents/context/project-skills/alpha/resource"),
                ),
              ).toBe("direct update");
            }),
          ),
        ),
    );

    it.effect(
      "preserves portable context without the originating registry and requests explicit reassociation",
      () =>
        withRelocation((fixture) =>
          Effect.scoped(
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              yield* (yield* Registry).register({ source: fixture.sourceRoot, names: ["alpha"] });
              yield* (yield* (yield* ProjectContextSync).preflight({
                ...contextOptions(fixture),
                mode: "add",
              })).apply(["alpha"]);
              const manifestPath = path.join(
                fixture.projectRoot,
                ".agents/context/project-skills.json",
              );
              const before = yield* fs.readFileString(manifestPath);
              const anotherHome = path.join(fixture.fixtureRoot, "another-home");
              yield* fs.makeDirectory(anotherHome);
              const runtime = yield* Effect.acquireRelease(
                Effect.sync(() =>
                  ManagedRuntime.make(
                    makeDotaiTestLayer({ ...fixture, homeRoot: anotherHome }).pipe(
                      Layer.provideMerge(bunCoreLayer),
                    ),
                  ),
                ),
                (runtime) => runtime.disposeEffect,
              );
              yield* Effect.promise((signal) =>
                runtime.runPromise(
                  Effect.scoped(
                    Effect.gen(function* () {
                      const report = yield* (yield* ProjectContextStatus).inspect({
                        invocationWorkingDirectory: fixture.projectRoot,
                      });
                      expect(report.toolboxes[0]?._tag).toBe("Current");
                      expect(report.sources[0]?.state).toBe("retired");
                      const prepared = yield* (yield* ProjectContextSync).preflight(
                        contextOptions(fixture),
                      );
                      expect(prepared.currentSkills).toEqual([]);
                      expect(prepared.diagnostics[0]?.reason).toContain("explicit reassociation");
                      expect(yield* fs.readFileString(manifestPath)).toBe(before);
                      expect(
                        yield* fs.readFileString(
                          path.join(
                            fixture.projectRoot,
                            ".agents/context/project-skills/alpha/resource",
                          ),
                        ),
                      ).toBe("one");
                    }),
                  ),
                  { signal },
                ),
              );
            }),
          ),
        ),
    );

    it.effect(
      "reads valid v1 authority without rewriting it, preserves IDs and usage on upgrade, and rejects malformed history",
      () =>
        withRelocation((fixture) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const registry = yield* Registry;
            const maintenance = yield* RegistryMaintenance;
            const store = yield* RegistryStore;
            yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
            yield* (yield* SkillActivations).add({ names: ["alpha"], mode: "copy" });
            const state = yield* store.read;
            if (Option.isNone(state)) return expect.fail("Missing state");
            const entry = state.value.entries["alpha"];
            if (entry?.kind !== "local") return expect.fail("Expected local registration");
            const paths = yield* store.locations;
            const legacy = yield* Schema.encodeEffect(
              Schema.fromJsonString(StoredCentralStateSchema),
            )({
              ...state.value,
              version: 1,
              entries: {
                alpha: {
                  kind: entry.kind,
                  path: entry.path,
                  skillPath: entry.skillPath,
                  skillName: entry.skillName,
                  registrationId: entry.registrationId,
                  observedDigest: entry.observedDigest,
                },
              },
            });
            yield* fs.writeFileString(paths.state, legacy);
            yield* registry.inspect("alpha");
            expect((yield* maintenance.update({ names: ["alpha"] }))[0]?.status).toBe("unchanged");
            expect(yield* fs.readFileString(paths.state)).toBe(legacy);
            const destination = path.join(fixture.fixtureRoot, "moved/alpha");
            yield* writeSkillFixture(path.dirname(destination), "alpha", {
              name: "alpha",
              description: "alpha",
              extraFiles: { resource: "two" },
            });
            yield* maintenance.update({ names: ["alpha"], path: destination });
            const upgraded = yield* store.read;
            if (Option.isNone(upgraded)) return expect.fail("Missing upgraded state");
            expect(upgraded.value.version).toBe(2);
            expect(upgraded.value.registryId).toBe(state.value.registryId);
            expect(upgraded.value.targets).toEqual(state.value.targets);
            expect(upgraded.value.entries["alpha"]?.registrationId).toBe(entry.registrationId);
            expect(
              (yield* (yield* SkillActivationMaintenance).refresh({ names: ["alpha"] })).outcomes[0]
                ?.status,
            ).toBe("refreshed");
            const relocated = upgraded.value.entries["alpha"];
            if (relocated?.kind !== "local") return expect.fail("Missing relocated registration");
            const invalid = yield* Schema.encodeEffect(Schema.fromJsonString(CentralStateSchema))({
              ...upgraded.value,
              entries: {
                alpha: {
                  ...relocated,
                  previousOrigins: [...relocated.previousOrigins, ...relocated.previousOrigins],
                },
              },
            });
            yield* fs.writeFileString(paths.state, invalid);
            expect(String(yield* Effect.flip(store.read))).toContain("Invalid relocation history");
            expect(yield* fs.readFileString(paths.state)).toBe(invalid);
          }),
        ),
    );

    for (const publication of ["reference", "authority"]) {
      it.effect(
        `reports actionable recovery after failed ${publication} publication without touching sources`,
        () =>
          Effect.scoped(
            Effect.gen(function* () {
              const fs = yield* FileSystem.FileSystem;
              const path = yield* Path.Path;
              const fixture = yield* makeDotaiFixturePaths("relocation-failure-");
              yield* Effect.addFinalizer(() =>
                fs
                  .remove(fixture.fixtureRoot, { recursive: true })
                  .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
              );
              yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
                name: "alpha",
                description: "alpha",
                extraFiles: { resource: "old" },
              });
              const destination = path.join(fixture.fixtureRoot, "moved/alpha");
              yield* writeSkillFixture(path.dirname(destination), "alpha", {
                name: "alpha",
                description: "alpha",
                extraFiles: { resource: "new" },
              });
              let failing = false;
              const injected = FileSystem.FileSystem.of({
                ...fs,
                rename: (oldPath, newPath) =>
                  failing &&
                  newPath.endsWith(
                    publication === "authority" ? "/skills-state.json" : "/skills/alpha",
                  )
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
              const runtime = yield* Effect.acquireRelease(
                Effect.sync(() =>
                  ManagedRuntime.make(
                    makeMainLayer(
                      CoreConfig.layerForPaths({
                        platform: process.platform,
                        currentWorkingDirectory: fixture.projectRoot,
                        homeDirectory: fixture.homeRoot,
                      }),
                    ).pipe(
                      Layer.provideMerge(
                        Layer.mergeAll(
                          bunCoreLayer,
                          Layer.succeed(FileSystem.FileSystem, injected),
                        ),
                      ),
                    ),
                  ),
                ),
                (runtime) => runtime.disposeEffect,
              );
              yield* Effect.promise((signal) =>
                runtime.runPromise(
                  Effect.gen(function* () {
                    const registry = yield* Registry;
                    const store = yield* RegistryStore;
                    yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
                    const reference = yield* registry.reference("alpha");
                    const priorTarget = yield* fs.readLink(reference);
                    const before = yield* store.read;
                    failing = true;
                    const error = yield* Effect.flip(
                      (yield* RegistryMaintenance).update({ names: ["alpha"], path: destination }),
                    );
                    expect(String(error)).toContain("Completed: none");
                    expect(String(error)).toContain("Failed: alpha");
                    expect(String(error)).toContain("Manual inspection");
                    expect(String(error)).toContain(destination);
                    expect(String(error)).toContain(reference);
                    expect(yield* store.read).toEqual(before);
                    expect(yield* fs.readLink(reference)).toBe(
                      publication === "authority" ? yield* fs.realPath(destination) : priorTarget,
                    );
                    if (publication === "authority")
                      expect(String(yield* Effect.flip(registry.inspect("alpha")))).toContain(
                        "differs from recorded source",
                      );
                    expect(yield* fs.readFileString(path.join(priorTarget, "resource"))).toBe(
                      "old",
                    );
                    expect(yield* fs.readFileString(path.join(destination, "resource"))).toBe(
                      "new",
                    );
                    expect(yield* fs.exists((yield* store.locations).lock)).toBe(false);
                  }),
                  { signal },
                ),
              );
            }),
          ),
      );
    }
  });
});
