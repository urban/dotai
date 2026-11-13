import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime, Option, Path, PlatformError } from "effect";
import { TargetOwnership } from "../src/activation-ownership/TargetOwnership";
import { runDotaiCli } from "../src/cli/commands/root";
import { makeMainLayer } from "../src/MainLayer";
import { Registry } from "../src/registry/Registry";
import { RegistryMaintenance } from "../src/registry/RegistryMaintenance";
import { RegistryStore } from "../src/registry/RegistryStore";
import { RuntimeDirectories } from "../src/runtime/RuntimeDirectories";
import { SkillActivations } from "../src/skills/SkillActivations";
import {
  bunCommandLayer,
  bunCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit";

describe("registered target activation", () => {
  layer(bunCoreLayer)("Bun platform", (it) => {
    it.effect(
      "links live resources and adds independent copies incrementally without refreshing existing copies",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-activation-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          for (const name of ["alpha", "beta"])
            yield* writeSkillFixture(paths.sourceRoot, name, {
              name,
              description: `${name} full description`,
              extraFiles: { "resource.txt": "one" },
            });
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                const skills = yield* SkillActivations;
                const store = yield* RegistryStore;
                yield* registry.register({ source: paths.sourceRoot, names: ["alpha", "beta"] });
                expect((yield* skills.add({ names: ["alpha"], mode: "link" })).outcomes).toEqual([
                  { name: "alpha", mode: "link", status: "added" },
                ]);
                yield* skills.add({ names: ["beta"], mode: "copy" });
                const before = yield* store.read;
                expect(
                  (yield* skills.add({ names: ["alpha", "alpha"], mode: "link" })).outcomes,
                ).toEqual([{ name: "alpha", mode: "link", status: "unchanged" }]);
                expect(yield* store.read).toEqual(before);
                yield* fs.writeFileString(
                  path.join(paths.sourceRoot, "alpha", "resource.txt"),
                  "two",
                );
                yield* fs.writeFileString(
                  path.join(paths.sourceRoot, "beta", "resource.txt"),
                  "two",
                );
                expect(
                  yield* fs.readFileString(
                    path.join(paths.localSkillsRoot, "alpha", "resource.txt"),
                  ),
                ).toBe("two");
                expect(
                  yield* fs.readFileString(
                    path.join(paths.localSkillsRoot, "beta", "resource.txt"),
                  ),
                ).toBe("one");
                expect(
                  (yield* skills.list({})).entries.map(({ name, mode, state }) => ({
                    name,
                    mode,
                    state,
                  })),
                ).toEqual([
                  { name: "alpha", mode: "link", state: "current" },
                  { name: "beta", mode: "copy", state: "update available" },
                ]);
                yield* skills.add({ names: ["beta"], mode: "copy" });
                expect(
                  yield* fs.readFileString(
                    path.join(paths.localSkillsRoot, "beta", "resource.txt"),
                  ),
                ).toBe("one");
                expect(
                  (yield* Effect.flip(skills.add({ names: ["alpha"], mode: "copy" })))._tag,
                ).toBe("RegistryError");
                expect(
                  (yield* Effect.flip((yield* RegistryMaintenance).unregister(["alpha"])))._tag,
                ).toBe("RegistryError");
                expect(yield* fs.exists(path.join(paths.projectRoot, ".agents", "context"))).toBe(
                  false,
                );
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "preflights every selected destination, preserves unmanaged content and rejects legacy ownership",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-activation-conflict-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          for (const name of ["alpha", "beta"])
            yield* writeSkillFixture(paths.sourceRoot, name, { name, description: name });
          yield* fs.makeDirectory(path.join(paths.localSkillsRoot, "beta"));
          yield* fs.writeFileString(
            path.join(paths.localSkillsRoot, "beta", "user.txt"),
            "preserve",
          );
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                const skills = yield* SkillActivations;
                const store = yield* RegistryStore;
                yield* registry.register({ source: paths.sourceRoot, names: ["alpha", "beta"] });
                const before = yield* store.read;
                yield* Effect.flip(skills.add({ names: ["alpha", "beta"], mode: "copy" }));
                expect(yield* fs.exists(path.join(paths.localSkillsRoot, "alpha"))).toBe(false);
                expect(
                  yield* fs.readFileString(path.join(paths.localSkillsRoot, "beta", "user.txt")),
                ).toBe("preserve");
                expect(yield* store.read).toEqual(before);
                expect((yield* skills.list({})).entries[0]?.state).toBe("unmanaged");
                yield* fs.writeFileString(paths.lockfilePath, '{"version":1,"skills":{}}');
                const old = yield* fs.readFileString(paths.lockfilePath);
                expect((yield* Effect.flip(skills.list({})))._tag).toBe("TargetOwnershipError");
                yield* Effect.flip(skills.add({ names: ["alpha"], mode: "link" }));
                expect(yield* fs.readFileString(paths.lockfilePath)).toBe(old);
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "uses explicit targets and global activation, leaves empty adds unchanged, and preserves internal visibility",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-activation-target-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(paths.sourceRoot, "hidden", {
            name: "hidden",
            description: "Internal full description",
            internal: true,
          });
          const another = path.join(paths.projectRoot, "nested");
          yield* fs.makeDirectory(another);
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const skills = yield* SkillActivations;
                const registry = yield* Registry;
                const store = yield* RegistryStore;
                yield* skills.add({ names: [], mode: "link" });
                expect(Option.isNone(yield* store.read)).toBe(true);
                expect(yield* fs.exists(paths.lockfilePath)).toBe(false);
                yield* registry.register({ source: paths.sourceRoot, names: ["hidden"] });
                yield* skills.add({ target: "nested", names: ["hidden"], mode: "copy" });
                yield* fs.writeFileString(
                  path.join(another, ".agents", "skills", "hidden", "extra.txt"),
                  "edited",
                );
                const listed = yield* skills.list({ target: "nested" });
                expect(listed.entries[0]?.internal).toBe(true);
                expect(listed.entries[0]?.state).toBe("locally modified");
                yield* skills.add({ global: true, names: ["hidden"], mode: "link" });
                expect((yield* skills.list({ global: true })).entries[0]?.mode).toBe("link");
                expect((yield* skills.list({})).entries).toEqual([]);
                expect(
                  (yield* Effect.flip(
                    skills.add({ global: true, target: another, names: ["hidden"], mode: "link" }),
                  ))._tag,
                ).toBe("RegistryInputError");
                yield* Effect.flip(
                  skills.add({ target: "missing", names: ["hidden"], mode: "copy" }),
                );
                expect(yield* fs.exists(path.join(paths.projectRoot, "missing"))).toBe(false);
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "reconciles only a proven moved target and rejects duplicate live target identities",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-activation-move-");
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
                const skills = yield* SkillActivations;
                const store = yield* RegistryStore;
                yield* registry.register({ source: paths.sourceRoot, names: ["alpha"] });
                yield* skills.add({ names: ["alpha"], mode: "link" });
                const moved = path.join(paths.fixtureRoot, "moved");
                yield* fs.rename(paths.projectRoot, moved);
                expect((yield* skills.list({ target: moved })).reconciled).toBe(true);
                const before = yield* store.read;
                expect((yield* skills.list({ target: moved })).reconciled).toBe(false);
                expect(yield* store.read).toEqual(before);
                const duplicate = path.join(paths.fixtureRoot, "duplicate");
                yield* fs.copy(moved, duplicate);
                const conflict = yield* Effect.flip(skills.list({ target: duplicate }));
                expect(conflict._tag).toBe("TargetOwnershipError");
                if (conflict._tag === "TargetOwnershipError")
                  expect(conflict.reason).toContain("two extant locations");
                expect(yield* store.read).toEqual(before);
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "lists retired clean copies with their own metadata and keeps them readable without a registry",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-activation-offline-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Portable alpha",
            extraFiles: { "resource.txt": "snapshot" },
          });
          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(paths).pipe(Layer.provideMerge(bunCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const registry = yield* Registry;
                const skills = yield* SkillActivations;
                yield* registry.register({ source: paths.sourceRoot, names: ["alpha"] });
                yield* skills.add({ names: ["alpha"], mode: "copy" });
                yield* (yield* RegistryMaintenance).unregister(["alpha"]);
                const entry = (yield* skills.list({})).entries[0];
                expect(entry?.description).toBe("Portable alpha");
                expect(entry?.state).toBe("source unavailable");
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          const otherHome = path.join(paths.fixtureRoot, "other-home");
          yield* fs.makeDirectory(otherHome);
          const offline = ManagedRuntime.make(
            makeDotaiTestLayer({ projectRoot: paths.projectRoot, homeRoot: otherHome }).pipe(
              Layer.provideMerge(bunCoreLayer),
            ),
          );
          yield* Effect.promise(() =>
            offline.runPromise(
              Effect.gen(function* () {
                const listed = yield* (yield* SkillActivations).list({});
                expect(listed.entries[0]?.state).toBe("source unavailable");
                expect(listed.entries[0]?.description).toBe("Portable alpha");
                expect(
                  yield* fs.readFileString(
                    path.join(paths.localSkillsRoot, "alpha", "resource.txt"),
                  ),
                ).toBe("snapshot");
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => offline.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "stops on metadata failure with accurate partial outcomes and preserves unrecorded live content",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-activation-partial-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          for (const name of ["alpha", "beta", "gamma"])
            yield* writeSkillFixture(paths.sourceRoot, name, { name, description: name });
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
                yield* (yield* Registry).register({
                  source: paths.sourceRoot,
                  names: ["alpha", "beta", "gamma"],
                });
                armed = true;
                const failure = yield* Effect.flip(
                  (yield* SkillActivations).add({
                    names: ["alpha", "beta", "gamma"],
                    mode: "copy",
                  }),
                );
                expect(failure._tag).toBe("RegistryError");
                if (failure._tag === "RegistryError") {
                  expect(failure.reason).toContain("alpha (added)");
                  expect(failure.reason).toContain("Failed: beta");
                  expect(failure.reason).toContain("Manual inspection");
                }
                expect(
                  yield* fs.exists(path.join(paths.localSkillsRoot, "alpha", "SKILL.md")),
                ).toBe(true);
                expect(yield* fs.exists(path.join(paths.localSkillsRoot, "beta", "SKILL.md"))).toBe(
                  true,
                );
                expect(yield* fs.exists(path.join(paths.localSkillsRoot, "gamma"))).toBe(false);
                const state = yield* (yield* RegistryStore).read;
                expect(
                  Option.isSome(state)
                    ? Object.values(state.value.targets).flatMap((target) =>
                        Object.keys(target.skills),
                      )
                    : [],
                ).toEqual(["alpha"]);
                const ownership = yield* TargetOwnership;
                const manifest = yield* ownership.read(
                  ownership.locations(yield* fs.realPath(paths.projectRoot), "local"),
                );
                expect(Option.isSome(manifest) ? Object.keys(manifest.value.skills) : []).toEqual([
                  "alpha",
                  "beta",
                ]);
                expect(yield* fs.exists((yield* (yield* RegistryStore).locations).lock)).toBe(
                  false,
                );
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );

    it.effect(
      "routes registered names through add/list CLI and rejects source grammar and ambiguous flags",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("dotai-activation-cli-");
          const fs = yield* FileSystem.FileSystem;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "Alpha full description",
          });
          yield* writeSkillFixture(paths.sourceRoot, "hidden", {
            name: "hidden",
            description: "Hidden full description",
            internal: true,
          });
          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(bunCommandLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                yield* (yield* Registry).register({
                  source: paths.sourceRoot,
                  names: ["alpha", "hidden"],
                });
                const output: Array<string> = [];
                const original = console.log;
                console.log = (...values: ReadonlyArray<unknown>) => {
                  output.push(values.map(String).join(" "));
                };
                try {
                  yield* runDotaiCli(["skills", "add", "--all", "--non-interactive"]);
                  yield* runDotaiCli(["skills", "list"]);
                  expect(output.join("\n")).toContain("alpha: added (link)");
                  expect(output.join("\n")).not.toContain("hidden");
                  yield* runDotaiCli(["skills", "add", "hidden", "--copy", "--non-interactive"]);
                  output.length = 0;
                  yield* runDotaiCli(["skills", "list"]);
                  expect(output.join("\n")).not.toContain("hidden");
                  yield* runDotaiCli(["skills", "list", "--all"]);
                  expect(output.join("\n")).toContain("hidden (copy): current");
                  expect(
                    (yield* Effect.flip(
                      runDotaiCli(["skills", "add", paths.sourceRoot, "--non-interactive"]),
                    ))._tag,
                  ).toBe("RegistryInputError");
                  expect(
                    (yield* Effect.flip(
                      runDotaiCli(["skills", "add", "alpha", "--copy", "--link"]),
                    ))._tag,
                  ).toBe("RegistryInputError");
                  expect(
                    (yield* Effect.flip(runDotaiCli(["skills", "add", "alpha", "--all"])))._tag,
                  ).toBe("RegistryInputError");
                } finally {
                  console.log = original;
                }
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
  });
});
