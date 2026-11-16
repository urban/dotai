import { describe, expect, layer } from "@effect/vitest";
import {
  Effect,
  FileSystem,
  Layer,
  ManagedRuntime,
  Option,
  Path,
  PlatformError,
  Terminal,
} from "effect";
import { TestConsole } from "effect/testing";
import { makeMainLayer } from "../src/MainLayer";
import { RuntimeDirectories } from "../src/runtime/RuntimeDirectories";
import { Registry } from "../src/registry/Registry";
import { RegistryStore } from "../src/registry/RegistryStore";
import { runDotaiCli } from "../src/cli/commands/root";
import {
  bunCoreLayer,
  bunCommandLayer,
  createBareGitSkillSource,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit";

describe("shared registry registration", () => {
  layer(bunCoreLayer)("Bun platform", (platformIt) => {
    platformIt.effect(
      "registers root-level Git toolboxes without clone administration and verifies a full commit pin",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-registry-root-git-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const locator = yield* createBareGitSkillSource({
            fixtureRoot: paths.fixtureRoot,
            repositoryName: "alpha",
            writeSkills: (root) =>
              writeSkillFixture(path.dirname(root), path.basename(root), {
                name: "alpha",
                description: "Root toolbox",
                extraFiles: { ".resource": "hidden" },
              }),
          });
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                yield* registry.register({ source: locator, names: ["alpha"] });
                const view = yield* registry.inspect("alpha");
                const reference = yield* registry.reference("alpha");
                expect(yield* fs.exists(path.join(reference, ".git"))).toBe(false);
                expect(yield* fs.readFileString(path.join(reference, ".resource"))).toBe("hidden");
                if (view.snapshot.kind === "git") {
                  expect(view.snapshot.skillPath).toBe(".");
                  yield* registry.register({
                    source: `${locator}#${view.snapshot.commit}`,
                    names: ["alpha"],
                    renames: { alpha: "pinned-alpha" },
                  });
                  const pinned = yield* registry.inspect("pinned-alpha");
                  if (pinned.snapshot.kind === "git")
                    expect(pinned.snapshot.requestedRef).toEqual({
                      kind: "commit",
                      value: view.snapshot.commit,
                    });
                } else expect.fail("Expected Git provenance.");
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
    platformIt.effect(
      "stops after metadata publication failure and preserves earlier independently completed skills",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-registry-partial-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          for (const name of ["alpha", "beta", "gamma"])
            yield* writeSkillFixture(paths.sourceRoot, name, { name, description: name });
          let saves = 0;
          const failing = FileSystem.FileSystem.of({
            ...fs,
            rename: (oldPath, newPath) =>
              newPath.endsWith("/skills-state.json") && ++saves === 2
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
          const runtime = ManagedRuntime.make(
            makeMainLayer(
              RuntimeDirectories.layerForPaths({
                currentWorkingDirectory: paths.projectRoot,
                homeDirectory: paths.homeRoot,
              }),
            ).pipe(
              Layer.provideMerge(
                Layer.mergeAll(bunCoreLayer, Layer.succeed(FileSystem.FileSystem, failing)),
              ),
            ),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                const store = yield* RegistryStore;
                const failure = yield* Effect.flip(
                  registry.register({
                    source: paths.sourceRoot,
                    names: ["alpha", "beta", "gamma"],
                  }),
                );
                expect(failure._tag).toBe("RegistryError");
                if (failure._tag === "RegistryError") {
                  expect(failure.reason).toContain("alpha (registered)");
                  expect(failure.reason).toContain("Manual inspection");
                  expect(failure.reason).toContain(".dotai-write-");
                }
                const state = yield* store.read;
                expect(Option.isSome(state) ? Object.keys(state.value.entries) : []).toEqual([
                  "alpha",
                ]);
                const locations = yield* store.locations;
                expect(yield* fs.exists(path.join(locations.entries, "beta"))).toBe(true);
                expect(yield* fs.exists(path.join(locations.entries, "gamma"))).toBe(false);
                expect(yield* fs.exists(locations.lock)).toBe(false);
                expect(
                  yield* fs.readFileString(path.join(paths.sourceRoot, "beta", "SKILL.md")),
                ).toContain("name: beta");
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
    platformIt.effect(
      "discovers independently, registers live references and preserves a repeat observation",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-registry-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Alpha full description",
            extraFiles: { "resource.txt": "one" },
          });
          yield* writeSkillFixture(paths.sourceRoot, "hidden", {
            name: "hidden",
            description: "Internal helper",
            internal: true,
          });
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                const store = yield* RegistryStore;
                expect(
                  (yield* registry.discover(paths.sourceRoot)).map((entry) => entry.name),
                ).toEqual(["alpha", "hidden"]);
                expect(Option.isNone(yield* store.read)).toBe(true);
                expect(
                  yield* registry.register({ source: paths.sourceRoot, names: ["alpha"] }),
                ).toEqual([{ name: "alpha", status: "registered" }]);
                const before = yield* store.read;
                const reference = yield* registry.reference("alpha");
                expect(yield* fs.readFileString(path.join(reference, "resource.txt"))).toBe("one");
                yield* fs.writeFileString(
                  path.join(paths.sourceRoot, "alpha", "resource.txt"),
                  "two",
                );
                expect(yield* fs.readFileString(path.join(reference, "resource.txt"))).toBe("two");
                expect(
                  yield* registry.register({ source: paths.sourceRoot, names: ["alpha"] }),
                ).toEqual([{ name: "alpha", status: "unchanged" }]);
                expect(yield* store.read).toEqual(before);
                expect(yield* fs.readDirectory(paths.localSkillsRoot)).toEqual([]);
                expect(yield* fs.readDirectory(paths.globalSkillsRoot)).toEqual([]);
                expect(yield* fs.exists(path.join(paths.projectRoot, "dotai-lock.json"))).toBe(
                  false,
                );
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    platformIt.effect(
      "rejects duplicate names, local renames, dependency declarations and unmanaged collisions",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-registry-conflicts-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Alpha",
          });
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                const store = yield* RegistryStore;
                const rename = yield* Effect.flip(
                  registry.register({
                    source: paths.sourceRoot,
                    names: ["alpha"],
                    renames: { alpha: "other-alpha" },
                  }),
                );
                expect(rename._tag).toBe("RegistryInputError");
                yield* writeSkillFixture(path.join(paths.sourceRoot, "skills"), "alpha", {
                  name: "alpha",
                  description: "Duplicate",
                });
                expect((yield* Effect.flip(registry.discover(paths.sourceRoot)))._tag).toBe(
                  "RegistryError",
                );
                yield* fs.remove(path.join(paths.sourceRoot, "skills"), { recursive: true });
                yield* writeSkillFixture(paths.sourceRoot, "alpha", {
                  name: "alpha",
                  description: "Alpha",
                  dependencies: ["other"],
                });
                expect(
                  (yield* Effect.flip(
                    registry.register({ source: paths.sourceRoot, names: ["alpha"] }),
                  ))._tag,
                ).toBe("RegistryError");
                yield* writeSkillFixture(paths.sourceRoot, "alpha", {
                  name: "alpha",
                  description: "Alpha",
                });
                const locations = yield* store.locations;
                yield* fs.makeDirectory(locations.entries, { recursive: true });
                yield* fs.writeFileString(path.join(locations.entries, "alpha"), "user data");
                expect(
                  (yield* Effect.flip(
                    registry.register({ source: paths.sourceRoot, names: ["alpha"] }),
                  ))._tag,
                ).toBe("RegistryError");
                expect(yield* fs.readFileString(path.join(locations.entries, "alpha"))).toBe(
                  "user data",
                );
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    platformIt.effect(
      "materializes a Git rename without modifying upstream, retains commit provenance and rejects aliases",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-registry-git-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const locator = yield* createBareGitSkillSource({
            fixtureRoot: paths.fixtureRoot,
            repositoryName: "source",
            writeSkills: (root) =>
              writeSkillFixture(root, "alpha", {
                name: "alpha",
                description: "Full alpha description",
                extraFiles: { "resource.txt": "alpha literal prose" },
              }),
          });
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                expect(
                  yield* registry.register({
                    source: locator,
                    names: ["alpha"],
                    renames: { alpha: "other-alpha" },
                  }),
                ).toEqual([{ name: "other-alpha", status: "registered" }]);
                const view = yield* registry.inspect("other-alpha");
                expect(view.snapshot.kind).toBe("git");
                if (view.snapshot.kind === "git") {
                  expect(view.snapshot.commit).toMatch(/^[0-9a-f]{40}$/u);
                  expect(view.snapshot.skillName).toBe("alpha");
                  expect(view.snapshot.skillPath).toBe("alpha");
                  expect(view.snapshot.sourceDigest).not.toEqual(view.snapshot.digest);
                }
                expect(yield* registry.register({ source: locator, names: ["alpha"] })).toEqual([
                  { name: "other-alpha", status: "unchanged" },
                ]);
                const reference = yield* registry.reference("other-alpha");
                expect(yield* fs.readFileString(path.join(reference, "SKILL.md"))).toContain(
                  "name: other-alpha",
                );
                expect(yield* fs.readFileString(path.join(reference, "resource.txt"))).toBe(
                  "alpha literal prose",
                );
                expect(
                  yield* fs.readFileString(
                    path.join(paths.fixtureRoot, "source-worktree", "alpha", "SKILL.md"),
                  ),
                ).toContain("name: alpha");
                expect(
                  (yield* Effect.flip(
                    registry.register({
                      source: locator,
                      names: ["alpha"],
                      renames: { alpha: "third-alpha" },
                    }),
                  ))._tag,
                ).toBe("RegistryError");
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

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
                expect((yield* (yield* Registry).inspect("alpha")).name).toBe("alpha");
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

    platformIt.effect(
      "rejects unsupported or excess central fields without rewriting authority",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-registry-state-");
          const fs = yield* FileSystem.FileSystem;
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const store = yield* RegistryStore;
                const locations = yield* store.locations;
                yield* fs.makeDirectory(locations.root, { recursive: true });
                const corrupt = '{"version":1,"entries":{},"targets":{},"extra":true}';
                yield* fs.writeFileString(locations.state, corrupt);
                expect((yield* Effect.flip(store.read))._tag).toBe("RegistryError");
                expect(yield* fs.readFileString(locations.state)).toBe(corrupt);
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
  });
});
