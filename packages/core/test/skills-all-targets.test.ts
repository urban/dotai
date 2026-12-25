import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime, Path, PlatformError } from "effect";
import { CoreConfig } from "../src/CoreConfig.js";
import { makeCoreLayer } from "../src/CoreLayer.js";
import { Registry } from "../src/Registry.js";
import { Skills } from "../src/Skills.js";
import { nodeCoreLayer, makeDotaiFixturePaths, writeSkillFixture } from "./dotai-test-kit.js";

type Fixture = import("./dotai-test-kit.js").DotaiFixturePaths;
type CoreServices = import("../src/CoreLayer.js").CoreServices;

const withFixture = <A, E>(
  run: (fixture: Fixture) => Effect.Effect<A, E, CoreServices | FileSystem.FileSystem | Path.Path>,
  fileSystem?: (fs: FileSystem.FileSystem, fixture: Fixture) => FileSystem.FileSystem,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fixture = yield* makeDotaiFixturePaths("skills-all-targets-");
      const fs = yield* FileSystem.FileSystem;
      yield* Effect.addFinalizer(() =>
        fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
      );
      const runtime = yield* Effect.acquireRelease(
        Effect.sync(() =>
          ManagedRuntime.make(
            makeCoreLayer().pipe(
              Layer.provide(Layer.succeed(FileSystem.FileSystem, fileSystem?.(fs, fixture) ?? fs)),
              Layer.provide(
                CoreConfig.layerForPaths({
                  currentWorkingDirectory: fixture.projectRoot,
                  homeDirectory: fixture.homeRoot,
                  platform: process.platform,
                }),
              ),
              Layer.provideMerge(nodeCoreLayer),
            ),
          ),
        ),
        (runtime) => Effect.promise(() => runtime.dispose()),
      );
      return yield* Effect.promise(() => runtime.runPromise(run(fixture)));
    }),
  );

layer(nodeCoreLayer)("removal across known targets", (it) => {
  it.effect("reports completed targets and stops later targets after a publication failure", () => {
    let armed = false;
    return withFixture(
      (fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const registry = yield* Registry;
          const skills = yield* Skills;
          const second = path.join(fixture.fixtureRoot, "z-project");
          const third = path.join(fixture.fixtureRoot, "zz-project");
          yield* fs.makeDirectory(second);
          yield* fs.makeDirectory(third);
          yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
            name: "alpha",
            description: "alpha",
          });
          yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
          for (const target of [fixture.projectRoot, second, third]) {
            yield* skills.add({ names: ["alpha"], mode: "copy", target });
          }
          armed = true;
          const failure = yield* Effect.flip(skills.removeAllTargets(["alpha"]));
          expect(failure.message).toContain(
            `Completed targets: ${yield* fs.realPath(fixture.projectRoot)}.`,
          );
          expect(failure.message).toContain(yield* fs.realPath(second));
          expect(failure.message).toContain("Later targets were not processed");
          expect(failure.message).toContain("registrations were preserved");
          expect((yield* skills.list({})).entries).toEqual([]);
          expect(
            (yield* skills.list({ target: third })).entries.map((entry) => entry.name),
          ).toEqual(["alpha"]);
          expect((yield* registry.catalog).map((entry) => entry.name)).toEqual(["alpha"]);
          expect(
            yield* fs.readFileString(path.join(fixture.sourceRoot, "alpha", "SKILL.md")),
          ).toContain("name: alpha");
        }),
      (fs) =>
        FileSystem.FileSystem.of({
          ...fs,
          rename: (oldPath, newPath) =>
            armed && newPath.endsWith("/z-project/dotai-lock.json")
              ? Effect.fail(
                  PlatformError.systemError({
                    _tag: "PermissionDenied",
                    module: "FileSystem",
                    method: "rename",
                    pathOrDescriptor: newPath,
                  }),
                )
              : fs.rename(oldPath, newPath),
        }),
    );
  });
  it.effect(
    "removes selected links and copies across projects and global, preserving registrations and other skills",
    () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const registry = yield* Registry;
          const skills = yield* Skills;
          const other = path.join(fixture.fixtureRoot, "z-project");
          yield* fs.makeDirectory(other);
          for (const name of ["alpha", "gamma"]) {
            yield* writeSkillFixture(fixture.sourceRoot, name, {
              name,
              description: name,
              extraFiles: { "resource.txt": "source" },
            });
          }
          yield* registry.register({
            source: fixture.sourceRoot,
            names: ["alpha", "gamma"],
          });
          yield* skills.add({ names: ["alpha", "gamma"], mode: "link" });
          yield* skills.add({ names: ["alpha"], mode: "copy", target: other });
          yield* skills.add({ names: ["alpha"], mode: "link", global: true });
          expect((yield* Effect.flip(registry.unregister(["alpha"]))).message).toContain(
            "active managed link",
          );
          expect((yield* skills.listAllTargets).length).toBe(3);
          const results = yield* skills.removeAllTargets(["alpha", "alpha"]);
          expect(
            results.map((result) => ({ target: result.target, outcomes: result.outcomes })),
          ).toEqual(
            expect.arrayContaining([
              {
                target: { kind: "global", rootPath: yield* fs.realPath(fixture.homeRoot) },
                outcomes: [{ name: "alpha", status: "removed" }],
              },
              {
                target: { kind: "local", rootPath: yield* fs.realPath(fixture.projectRoot) },
                outcomes: [{ name: "alpha", status: "removed" }],
              },
              {
                target: { kind: "local", rootPath: yield* fs.realPath(other) },
                outcomes: [{ name: "alpha", status: "removed" }],
              },
            ]),
          );
          expect(results).toHaveLength(3);
          expect((yield* skills.list({})).entries.map((entry) => entry.name)).toEqual(["gamma"]);
          expect((yield* skills.list({ target: other })).entries).toEqual([]);
          expect((yield* skills.list({ global: true })).entries).toEqual([]);
          expect(
            (yield* registry.list).map((entry) =>
              entry.state === "available" ? entry.skill.name : entry.name,
            ),
          ).toEqual(["alpha", "gamma"]);
          expect(
            yield* fs.readFileString(path.join(fixture.sourceRoot, "gamma", "resource.txt")),
          ).toBe("source");
          expect(yield* skills.removeAllTargets(["alpha"])).toEqual([]);
          yield* registry.unregister(["alpha"]);
          expect((yield* Effect.flip(registry.unregister(["gamma"]))).message).toContain(
            "active managed link",
          );
        }),
      ),
  );

  it.effect(
    "clears a missing link only from the requested target and retains its registered source",
    () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const registry = yield* Registry;
          const skills = yield* Skills;
          for (const name of ["alpha", "beta"]) {
            yield* writeSkillFixture(fixture.sourceRoot, name, { name, description: name });
          }
          yield* registry.register({ source: fixture.sourceRoot, names: ["alpha", "beta"] });
          yield* skills.add({ names: ["alpha", "beta"], mode: "link" });
          yield* skills.add({ names: ["alpha"], mode: "link", global: true });
          yield* fs.remove(path.join(fixture.localSkillsRoot, "alpha"));
          expect((yield* skills.remove({ names: ["alpha"] })).outcomes).toEqual([
            { name: "alpha", status: "removed" },
          ]);
          expect((yield* skills.list({})).entries.map((entry) => entry.name)).toEqual(["beta"]);
          expect((yield* skills.list({ global: true })).entries.map((entry) => entry.name)).toEqual(
            ["alpha"],
          );
          const registered = (yield* registry.list).find(
            (entry) => entry.state === "available" && entry.skill.name === "alpha",
          );
          expect(registered?.state === "available" ? registered.knownLinks : undefined).toBe(1);
          expect(
            yield* fs.readFileString(path.join(fixture.sourceRoot, "alpha", "SKILL.md")),
          ).toContain("name: alpha");
          expect((yield* skills.remove({ names: ["alpha"] })).outcomes).toEqual([
            { name: "alpha", status: "absent" },
          ]);
        }),
      ),
  );

  for (const conflict of ["edited copy", "missing target", "replaced link", "duplicate identity"]) {
    it.effect(
      `preflights every target and preserves all activations when a later target has a ${conflict}`,
      () =>
        withFixture((fixture) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const registry = yield* Registry;
            const skills = yield* Skills;
            const other = path.join(fixture.fixtureRoot, "z-project");
            yield* fs.makeDirectory(other);
            yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
              name: "alpha",
              description: "alpha",
              extraFiles: { "resource.txt": "source" },
            });
            yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
            yield* skills.add({ names: ["alpha"], mode: "link" });
            yield* skills.add({
              names: ["alpha"],
              mode: conflict === "edited copy" ? "copy" : "link",
              target: other,
            });
            const destination = path.join(other, ".agents", "skills", "alpha");
            if (conflict === "edited copy") {
              yield* fs.writeFileString(path.join(destination, "resource.txt"), "keep my edit");
            } else if (conflict === "missing target") {
              yield* fs.remove(other, { recursive: true });
            } else if (conflict === "replaced link") {
              yield* fs.remove(destination);
              yield* fs.makeDirectory(destination);
              yield* fs.writeFileString(path.join(destination, "personal.txt"), "keep my file");
            } else {
              yield* fs.copyFile(fixture.lockfilePath, path.join(other, "dotai-lock.json"));
            }
            const failure = yield* Effect.flip(skills.removeAllTargets(["alpha"]));
            expect(failure._tag).toBe("RegistryError");
            expect(failure.message).not.toMatch(
              /TargetOwnershipError|PlatformError|FileSystem\.|dotai-lock\.json|skills-state\.json/,
            );
            expect(failure.message).toContain("No skills were removed");
            if (conflict === "edited copy") {
              expect(failure.message).toContain("local edits");
            }
            if (conflict === "replaced link") {
              expect(failure.message).toContain("replaced");
            }
            expect((yield* skills.list({})).entries.map((entry) => entry.name)).toEqual(["alpha"]);
            expect((yield* Effect.flip(registry.unregister(["alpha"])))._tag).toBe("RegistryError");
            if (conflict === "edited copy") {
              expect(yield* fs.readFileString(path.join(destination, "resource.txt"))).toBe(
                "keep my edit",
              );
            }
            if (conflict === "replaced link") {
              expect(yield* fs.readFileString(path.join(destination, "personal.txt"))).toBe(
                "keep my file",
              );
            }
          }),
        ),
    );
  }

  it.effect("preserves a replacement that appears while a missing link is being checked", () => {
    let armed = false;
    let appeared = false;
    let watchedPath: string | undefined;
    return withFixture(
      (fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const registry = yield* Registry;
          const skills = yield* Skills;
          yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
            name: "alpha",
            description: "alpha",
          });
          yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
          yield* skills.add({ names: ["alpha"], mode: "link" });
          watchedPath = yield* fs.realPath(fixture.localSkillsRoot);
          yield* fs.remove(path.join(fixture.localSkillsRoot, "alpha"));
          armed = true;
          const failure = yield* Effect.flip(skills.remove({ names: ["alpha"] }));
          expect(appeared).toBe(true);
          expect(failure.message).toContain("replaced");
          expect(failure.message).not.toMatch(
            /TargetOwnershipError|PlatformError|dotai-lock\.json/,
          );
          expect(
            yield* fs.readFileString(path.join(fixture.localSkillsRoot, "alpha", "personal.txt")),
          ).toBe("keep this");
          expect((yield* skills.list({})).entries.map((entry) => entry.name)).toEqual(["alpha"]);
          expect(
            yield* fs.readFileString(path.join(fixture.sourceRoot, "alpha", "SKILL.md")),
          ).toContain("name: alpha");
        }),
      (fs) =>
        FileSystem.FileSystem.of({
          ...fs,
          readDirectory: (directory) =>
            fs.readDirectory(directory).pipe(
              Effect.tap((entries) => {
                if (!armed || appeared || directory !== watchedPath || entries.includes("alpha")) {
                  return Effect.void;
                }
                appeared = true;
                return fs
                  .makeDirectory(`${directory}/alpha`)
                  .pipe(
                    Effect.andThen(
                      fs.writeFileString(`${directory}/alpha/personal.txt`, "keep this"),
                    ),
                  );
              }),
            ),
        }),
    );
  });

  it.effect(
    "ignores unrelated unreachable targets and removes retired copies without their registration",
    () =>
      withFixture((fixture) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const registry = yield* Registry;
          const skills = yield* Skills;
          const other = path.join(fixture.fixtureRoot, "z-project");
          yield* fs.makeDirectory(other);
          for (const name of ["alpha", "beta"]) {
            yield* writeSkillFixture(fixture.sourceRoot, name, { name, description: name });
          }
          yield* registry.register({ source: fixture.sourceRoot, names: ["alpha", "beta"] });
          yield* skills.add({ names: ["alpha"], mode: "copy" });
          yield* skills.add({ names: ["beta"], mode: "link", target: other });
          yield* registry.unregister(["alpha"]);
          yield* fs.remove(other, { recursive: true });
          const results = yield* skills.removeAllTargets(["alpha"]);
          expect(results.flatMap((result) => result.outcomes)).toEqual([
            { name: "alpha", status: "removed" },
          ]);
          expect((yield* skills.list({})).entries).toEqual([]);
          expect((yield* Effect.flip(registry.unregister(["beta"])))._tag).toBe("RegistryError");
        }),
      ),
  );
});
