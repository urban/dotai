import {
  Clock,
  Deferred,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  ManagedRuntime,
  Path,
  PlatformError,
  Ref,
} from "effect";
import { describe, expect, layer } from "@effect/vitest";
import { CoreConfig, OperationProgress } from "../src/CoreConfig.js";
import { ReposLayer } from "../src/CoreLayer.js";
import { Repos } from "../src/Repos.js";
import {
  nodeCoreLayer,
  makeDotaiTestLayer,
  makeDotaiFixturePaths,
  initializeGitRepository,
} from "./dotai-test-kit.js";
const repositoryRuntime = (home: string, project: string, fs: FileSystem.FileSystem) =>
  Effect.acquireRelease(
    Effect.sync(() =>
      ManagedRuntime.make(
        ReposLayer.pipe(
          Layer.provide(Layer.succeed(FileSystem.FileSystem, fs)),
          Layer.provide(
            CoreConfig.layerForPaths({
              homeDirectory: home,
              currentWorkingDirectory: project,
              platform: process.platform,
            }),
          ),
          Layer.provide(OperationProgress.layerNoop),
          Layer.provide(nodeCoreLayer),
        ),
      ),
    ),
    (runtime) => runtime.disposeEffect,
  );

describe("repository storage and ownership", () => {
  layer(nodeCoreLayer)("Node platform", (platformIt) => {
    platformIt.effect(
      "links one managed repo into the project and updates .gitignore when needed",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-link-");
          const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
          const gitignorePath = path.join(fixturePaths.projectRoot, ".gitignore");
          const localRepoPath = path.join(fixturePaths.projectRoot, ".dotai", "repos", "effect");
          const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

          yield* fileSystem.makeDirectory(managedRepoPath, { recursive: true });
          yield* fileSystem.writeFileString(gitignorePath, "dist\n");
          const unrelated = path.join(fixturePaths.fixtureRoot, "keep");
          yield* fileSystem.writeFileString(unrelated, "preserve");
          yield* fileSystem.symlink(unrelated, `${registryPath}.tmp`);

          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCoreLayer)),
          );

          yield* Effect.promise(() =>
            runtime.runPromise(Repos.use((repos) => repos.link({ repoName: "effect" }))),
          );
          expect(yield* fileSystem.exists(localRepoPath)).toBe(true);
          expect(yield* fileSystem.readFileString(gitignorePath, "utf8")).toContain(
            "/.dotai/repos/",
          );
          expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
            `{"version":1,"links":{"effect":["${localRepoPath}"]}}\n`,
          );
          expect(yield* fileSystem.readFileString(unrelated)).toBe("preserve");
          expect(yield* fileSystem.readLink(`${registryPath}.tmp`)).toBe(unrelated);
        }),
    );
    for (const fault of ["partial write", "rename"]) {
      platformIt.effect(
        `preserves other registrations on ${fault} failure and repairs on retry`,
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const fixture = yield* makeDotaiFixturePaths("dotai-repos-link-repair-");
            yield* Effect.addFinalizer(() =>
              fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
            );
            const root = path.join(fixture.homeRoot, ".dotai");
            const registry = path.join(root, "repo-links.json");
            const managed = path.join(root, "repos", "effect");
            const local = path.join(fixture.projectRoot, ".dotai", "repos", "effect");
            const previous = '{"version":1,"links":{"other":["/another/project"]}}\n';
            yield* fs.makeDirectory(managed, { recursive: true });
            yield* fs.writeFileString(registry, previous);
            const failing = yield* repositoryRuntime(
              fixture.homeRoot,
              fixture.projectRoot,
              FileSystem.FileSystem.of({
                ...fs,
                writeFileString: (file, contents, options) =>
                  fault === "partial write"
                    ? fs.writeFileString(file, contents.slice(0, 8), options).pipe(
                        Effect.andThen(
                          Effect.fail(
                            PlatformError.systemError({
                              _tag: "Unknown",
                              module: "FileSystem",
                              method: "writeFileString",
                              pathOrDescriptor: file,
                              description: "No space left on device",
                            }),
                          ),
                        ),
                      )
                    : fs.writeFileString(file, contents, options),
                rename: (source, target) =>
                  fault === "rename" && target === registry
                    ? Effect.fail(
                        PlatformError.systemError({
                          _tag: "PermissionDenied",
                          module: "FileSystem",
                          method: "rename",
                          pathOrDescriptor: target,
                        }),
                      )
                    : fs.rename(source, target),
              }),
            );
            const link = Repos.use((repos) => repos.link({ repoName: "effect" }));
            const failure = yield* Effect.promise((signal) =>
              failing.runPromise(Effect.flip(link), { signal }),
            );
            expect(failure._tag).toBe("RepoTrackingError");
            expect(failure.message).toContain(registry);
            expect(yield* fs.readFileString(registry)).toBe(previous);
            expect((yield* fs.readDirectory(root)).sort()).toEqual(["repo-links.json", "repos"]);
            expect(yield* fs.readLink(local)).toBe(managed);

            const retry = yield* repositoryRuntime(fixture.homeRoot, fixture.projectRoot, fs);
            expect(
              (yield* Effect.promise((signal) => retry.runPromise(link, { signal }))).linked,
            ).toBe(false);
            expect(yield* fs.readFileString(registry)).toBe(
              `{"version":1,"links":{"effect":["${local}"],"other":["/another/project"]}}\n`,
            );
          }),
      );
    }
    for (const outcome of ["created by another writer", "saved"]) {
      platformIt.effect(`reports retained staging material when the file is ${outcome}`, () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const fixture = yield* makeDotaiFixturePaths("dotai-repos-cleanup-");
          yield* Effect.addFinalizer(() =>
            fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
          );
          const root = path.join(fixture.homeRoot, ".dotai");
          const registry = path.join(root, "repo-links.json");
          const local = path.join(fixture.projectRoot, ".dotai", "repos", "effect");
          const managed = path.join(root, "repos", "effect");
          yield* fs.makeDirectory(managed, { recursive: true });
          const retained = yield* Deferred.make<string>();
          const preserve = (file: string) =>
            fs
              .writeFileString(file, "preserve")
              .pipe(Effect.tap(() => Deferred.succeed(retained, file)));
          const runtime = yield* repositoryRuntime(
            fixture.homeRoot,
            fixture.projectRoot,
            FileSystem.FileSystem.of({
              ...fs,
              writeFileString: (file, contents, options) =>
                (outcome === "saved" ? Effect.void : preserve(file)).pipe(
                  Effect.andThen(fs.writeFileString(file, contents, options)),
                ),
              rename: (source, target) =>
                fs
                  .rename(source, target)
                  .pipe(Effect.andThen(preserve(path.join(path.dirname(source), "unrelated")))),
            }),
          );
          const link = Repos.use((repos) => repos.link({ repoName: "effect" }));
          const failure = yield* Effect.promise((signal) =>
            runtime.runPromise(Effect.flip(link), { signal }),
          );
          expect(failure._tag).toBe("RepoTrackingError");
          const file = yield* Deferred.await(retained);
          expect(failure.message).toContain(
            outcome === "saved" ? `Saved ${registry}` : `Could not save ${registry}`,
          );
          expect(failure.message).toContain(path.dirname(file));
          expect(failure.message).toContain("Inspect");
          expect(yield* fs.readFileString(file)).toBe("preserve");
          expect(yield* fs.readLink(local)).toBe(managed);
          if (outcome === "saved") {
            expect(yield* fs.readFileString(registry)).toBe(
              `{"version":1,"links":{"effect":["${local}"]}}\n`,
            );
          } else {
            expect(yield* fs.exists(registry)).toBe(false);
          }
          expect(yield* fs.exists(registry + ".lock")).toBe(false);
        }),
      );
    }
    platformIt.effect("retains every registered project path for a managed repository", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-link-projects-");
        const secondProjectRoot = path.join(fixturePaths.fixtureRoot, "second-project");
        const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
        const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");
        const firstLinkPath = path.join(fixturePaths.projectRoot, ".dotai", "repos", "effect");
        const secondLinkPath = path.join(secondProjectRoot, ".dotai", "repos", "effect");

        yield* fileSystem.makeDirectory(managedRepoPath, { recursive: true });
        yield* fileSystem.makeDirectory(secondProjectRoot);

        yield* Effect.addFinalizer(() =>
          fileSystem.remove(fixturePaths.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
        );

        // Pause the first save after its snapshot. The second writer can either
        // encounter the occupied lock or finish and expose a stale overwrite.
        const saving = yield* Deferred.make<void>();
        const competing = yield* Deferred.make<void>();
        const firstRuntime = yield* repositoryRuntime(
          fixturePaths.homeRoot,
          fixturePaths.projectRoot,
          FileSystem.FileSystem.of({
            ...fileSystem,
            writeFileString: (file, contents, options) =>
              Deferred.succeed(saving, undefined).pipe(
                Effect.andThen(Deferred.await(competing)),
                Effect.andThen(fileSystem.writeFileString(file, contents, options)),
              ),
          }),
        );
        const secondRuntime = yield* repositoryRuntime(
          fixturePaths.homeRoot,
          secondProjectRoot,
          FileSystem.FileSystem.of({
            ...fileSystem,
            open: (file, options) =>
              fileSystem
                .open(file, options)
                .pipe(Effect.tapError(() => Deferred.succeed(competing, undefined))),
          }),
        );

        const link = Repos.use((repos) => repos.link({ repoName: "effect" }));
        yield* Effect.all(
          [
            Effect.promise((signal) => firstRuntime.runPromise(link, { signal })),
            Deferred.await(saving).pipe(
              Effect.andThen(
                Effect.promise((signal) => secondRuntime.runPromise(link, { signal })),
              ),
              Effect.ensuring(Deferred.succeed(competing, undefined)),
            ),
          ],
          { concurrency: 2 },
        );

        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{"effect":["${firstLinkPath}","${secondLinkPath}"]}}\n`,
        );

        yield* Effect.promise(() =>
          firstRuntime.runPromise(Repos.use((repos) => repos.unlink({ repoName: "effect" }))),
        );

        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{"effect":["${secondLinkPath}"]}}\n`,
        );
        expect(yield* fileSystem.exists(firstLinkPath)).toBe(false);
        expect(yield* fileSystem.exists(secondLinkPath)).toBe(true);
      }),
    );
    for (const { stage, wake, acquired } of [
      { stage: "waking", wake: 5_020_000_000n, acquired: false },
      { stage: "opening", wake: 4_990_000_000n, acquired: true },
    ]) {
      platformIt.effect(
        `stops before changing links when the deadline expires while ${stage}`,
        () =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const path = yield* Path.Path;
            const fixture = yield* makeDotaiFixturePaths("dotai-repos-deadline-");
            yield* Effect.addFinalizer(() =>
              fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
            );
            const root = path.join(fixture.homeRoot, ".dotai");
            const lock = path.join(root, "repo-links.json.lock");
            yield* fs.makeDirectory(path.join(root, "repos", "effect"), { recursive: true });
            yield* fs.writeFileString(lock, "");
            const now = yield* Ref.make(0n);
            const opened = yield* Ref.make(false);
            const clock = yield* Clock.Clock;
            const delayed: Clock.Clock = {
              currentTimeMillis: clock.currentTimeMillis,
              currentTimeMillisUnsafe: () => clock.currentTimeMillisUnsafe(),
              currentTimeNanos: clock.currentTimeNanos,
              currentTimeNanosUnsafe: () => clock.currentTimeNanosUnsafe(),
              monotonicTimeNanosUnsafe: () => Ref.getUnsafe(now),
              monotonicTimeNanos: Ref.get(now),
              sleep: () => fs.remove(lock).pipe(Effect.orDie, Effect.andThen(Ref.set(now, wake))),
            };
            const runtime = yield* repositoryRuntime(
              fixture.homeRoot,
              fixture.projectRoot,
              FileSystem.FileSystem.of({
                ...fs,
                open: (file, options) =>
                  fs.open(file, options).pipe(
                    Effect.tap(() => Ref.set(opened, true)),
                    Effect.tap(() => Ref.set(now, 5_020_000_000n)),
                  ),
              }),
            );
            const link = Repos.use((repos) => repos.link({ repoName: "effect" })).pipe(
              Effect.provideService(Clock.Clock, delayed),
            );
            const failure = yield* Effect.promise((signal) =>
              runtime.runPromise(Effect.flip(link), { signal }),
            );
            expect(failure._tag).toBe("RepoTrackingError");
            expect(failure.message).toContain("five seconds");
            expect(yield* Ref.get(opened)).toBe(acquired);
            expect(yield* fs.readDirectory(root)).toEqual(["repos"]);
            expect(yield* fs.exists(path.join(fixture.projectRoot, ".dotai"))).toBe(false);
          }),
      );
    }

    platformIt.effect("finishes a started link save before releasing an interrupted writer", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("dotai-repos-interrupt-");
        yield* Effect.addFinalizer(() =>
          fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
        );
        const root = path.join(fixture.homeRoot, ".dotai");
        const registry = path.join(root, "repo-links.json");
        const local = path.join(fixture.projectRoot, ".dotai", "repos", "effect");
        yield* fs.makeDirectory(path.join(root, "repos", "effect"), { recursive: true });
        const created = yield* Deferred.make<void>();
        const resume = yield* Deferred.make<void>();
        const runtime = yield* repositoryRuntime(
          fixture.homeRoot,
          fixture.projectRoot,
          FileSystem.FileSystem.of({
            ...fs,
            symlink: (source, target) =>
              fs
                .symlink(source, target)
                .pipe(
                  Effect.andThen(Deferred.succeed(created, undefined)),
                  Effect.andThen(Deferred.await(resume)),
                ),
          }),
        );
        const link = runtime.runFork(Repos.use((repos) => repos.link({ repoName: "effect" })));
        yield* Deferred.await(created);
        const interrupted = yield* Fiber.interrupt(link).pipe(
          Effect.forkChild({ startImmediately: true }),
        );
        yield* Deferred.succeed(resume, undefined);
        yield* Fiber.join(interrupted);
        expect(yield* fs.readFileString(registry)).toBe(
          `{"version":1,"links":{"effect":["${local}"]}}\n`,
        );
        expect((yield* fs.readDirectory(root)).sort()).toEqual(["repo-links.json", "repos"]);
      }),
    );

    platformIt.effect("refuses to publish or remove a replacement writer lock", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("dotai-repos-owner-");
        yield* Effect.addFinalizer(() =>
          fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
        );
        const root = path.join(fixture.homeRoot, ".dotai");
        const registry = path.join(root, "repo-links.json");
        const lock = registry + ".lock";
        yield* fs.makeDirectory(path.join(root, "repos", "effect"), { recursive: true });
        const runtime = yield* repositoryRuntime(
          fixture.homeRoot,
          fixture.projectRoot,
          FileSystem.FileSystem.of({
            ...fs,
            writeFileString: (file, contents, options) =>
              fs
                .writeFileString(file, contents, options)
                .pipe(
                  Effect.andThen(fs.remove(lock)),
                  Effect.andThen(fs.writeFileString(lock, "", { flag: "wx" })),
                ),
          }),
        );
        const failure = yield* Effect.promise((signal) =>
          runtime.runPromise(
            Effect.flip(Repos.use((repos) => repos.link({ repoName: "effect" }))),
            { signal },
          ),
        );
        expect(failure._tag).toBe("RepoTrackingError");
        expect(failure.message).toContain(lock);
        expect(yield* fs.readFileString(lock)).toBe("");
        expect(yield* fs.exists(registry)).toBe(false);
      }),
    );

    platformIt.effect("links and unlinks prototype-like repository names", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-link-prototype-name-");
        const repoName = "__proto__";
        const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", repoName);
        const localRepoPath = path.join(fixturePaths.projectRoot, ".dotai", "repos", repoName);
        const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

        yield* fileSystem.makeDirectory(managedRepoPath, { recursive: true });

        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCoreLayer)),
        );

        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.link({ repoName }))),
        );

        expect(yield* fileSystem.exists(localRepoPath)).toBe(true);
        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{"__proto__":["${localRepoPath}"]}}\n`,
        );

        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.unlink({ repoName }))),
        );
        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.unlink({ repoName }))),
        );

        expect(yield* fileSystem.exists(localRepoPath)).toBe(false);
        expect(yield* fileSystem.exists(managedRepoPath)).toBe(true);
        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{}}\n`,
        );
      }),
    );
    platformIt.effect("unlinks a repointed symlink regardless of its target", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-unlink-repointed-");
        const alternateTarget = path.join(fixturePaths.fixtureRoot, "alternate-target");
        const localReposPath = path.join(fixturePaths.projectRoot, ".dotai", "repos");
        const localRepoPath = path.join(localReposPath, "effect");
        const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

        yield* fileSystem.makeDirectory(alternateTarget, { recursive: true });
        yield* fileSystem.makeDirectory(localReposPath, { recursive: true });
        yield* fileSystem.makeDirectory(path.join(fixturePaths.homeRoot, ".dotai"), {
          recursive: true,
        });
        yield* fileSystem.symlink(alternateTarget, localRepoPath);
        yield* fileSystem.writeFileString(
          registryPath,
          `{"version":1,"links":{"effect":["${localRepoPath}"]}}\n`,
        );

        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCoreLayer)),
        );

        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.unlink({ repoName: "effect" }))),
        );

        expect(yield* fileSystem.exists(localRepoPath)).toBe(false);
        expect(yield* fileSystem.exists(alternateTarget)).toBe(true);
        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{}}\n`,
        );
      }),
    );
    platformIt.effect(
      "removes a stale current-path registry entry when unlink is already absent",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-unlink-absent-");
          const localRepoPath = path.join(fixturePaths.projectRoot, ".dotai", "repos", "effect");
          const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

          yield* fileSystem.makeDirectory(path.join(fixturePaths.homeRoot, ".dotai"), {
            recursive: true,
          });
          yield* fileSystem.writeFileString(
            registryPath,
            `{"version":1,"links":{"effect":["${localRepoPath}"]}}\n`,
          );

          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCoreLayer)),
          );

          yield* Effect.promise(() =>
            runtime.runPromise(Repos.use((repos) => repos.unlink({ repoName: "effect" }))),
          );
          expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
            `{"version":1,"links":{}}\n`,
          );
          expect(
            yield* fileSystem.exists(path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect")),
          ).toBe(false);
        }),
    );
    platformIt.effect("blocks link and unlink mutations when the registry is malformed", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const linkFixturePaths = yield* makeDotaiFixturePaths("dotai-repos-link-malformed-");
        const linkRegistryPath = path.join(linkFixturePaths.homeRoot, ".dotai", "repo-links.json");
        const gitignorePath = path.join(linkFixturePaths.projectRoot, ".gitignore");

        yield* fileSystem.makeDirectory(
          path.join(linkFixturePaths.homeRoot, ".dotai", "repos", "effect"),
          {
            recursive: true,
          },
        );
        yield* fileSystem.writeFileString(linkRegistryPath, "not json\n");
        yield* fileSystem.writeFileString(gitignorePath, "dist\n");

        const linkRuntime = ManagedRuntime.make(
          makeDotaiTestLayer(linkFixturePaths).pipe(Layer.provideMerge(nodeCoreLayer)),
        );

        const linkError = yield* Effect.promise(() =>
          linkRuntime.runPromise(
            Effect.flip(Repos.use((repos) => repos.link({ repoName: "effect" }))),
          ),
        ).pipe(
          Effect.map((error) => {
            expect(error._tag).toBe("RepoTrackingError");
            return error._tag === "RepoTrackingError" ? error.reason : error.message;
          }),
        );

        expect(linkError).toContain(`${linkRegistryPath} is malformed`);
        expect(
          yield* fileSystem.exists(path.join(linkFixturePaths.projectRoot, ".dotai", "repos")),
        ).toBe(false);
        expect(yield* fileSystem.readFileString(gitignorePath, "utf8")).toBe("dist\n");

        const unlinkFixturePaths = yield* makeDotaiFixturePaths("dotai-repos-unlink-malformed-");
        const unlinkRegistryPath = path.join(
          unlinkFixturePaths.homeRoot,
          ".dotai",
          "repo-links.json",
        );
        const localReposPath = path.join(unlinkFixturePaths.projectRoot, ".dotai", "repos");
        const localRepoPath = path.join(localReposPath, "effect");
        const alternateTarget = path.join(unlinkFixturePaths.fixtureRoot, "alternate-target");

        yield* fileSystem.makeDirectory(alternateTarget);
        yield* fileSystem.makeDirectory(localReposPath, { recursive: true });
        yield* fileSystem.makeDirectory(path.join(unlinkFixturePaths.homeRoot, ".dotai"), {
          recursive: true,
        });
        yield* fileSystem.symlink(alternateTarget, localRepoPath);
        yield* fileSystem.writeFileString(unlinkRegistryPath, "{}\n");

        const unlinkRuntime = ManagedRuntime.make(
          makeDotaiTestLayer(unlinkFixturePaths).pipe(Layer.provideMerge(nodeCoreLayer)),
        );

        const unlinkError = yield* Effect.promise(() =>
          unlinkRuntime.runPromise(
            Effect.flip(Repos.use((repos) => repos.unlink({ repoName: "effect" }))),
          ),
        ).pipe(
          Effect.map((error) => {
            expect(error._tag).toBe("RepoTrackingError");
            return error._tag === "RepoTrackingError" ? error.reason : error.message;
          }),
        );

        expect(unlinkError).toContain(`${unlinkRegistryPath} is malformed`);
        expect(yield* fileSystem.readLink(localRepoPath)).toBe(alternateTarget);
      }),
    );
    platformIt.effect(
      "deletes a clean managed checkout and only its registered matching links",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-delete-clean-");
          const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
          const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");
          const matchingLink = path.join(fixturePaths.fixtureRoot, "matching", "effect");
          const repointedLink = path.join(fixturePaths.fixtureRoot, "repointed", "effect");
          const missingLink = path.join(fixturePaths.fixtureRoot, "missing", "effect");
          const alternateTarget = path.join(fixturePaths.fixtureRoot, "alternate-target");

          yield* fileSystem.makeDirectory(managedRepoPath, { recursive: true });
          yield* fileSystem.writeFileString(path.join(managedRepoPath, "README.md"), "managed\n");
          yield* initializeGitRepository(managedRepoPath);
          yield* fileSystem.makeDirectory(path.join(fixturePaths.fixtureRoot, "matching"));
          yield* fileSystem.makeDirectory(path.join(fixturePaths.fixtureRoot, "repointed"));
          yield* fileSystem.makeDirectory(alternateTarget);
          yield* fileSystem.symlink(managedRepoPath, matchingLink);
          yield* fileSystem.symlink(alternateTarget, repointedLink);
          yield* fileSystem.writeFileString(
            registryPath,
            `{"version":1,"links":{"effect":["${matchingLink}","${missingLink}","${repointedLink}"]}}\n`,
          );

          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCoreLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Repos.use((repos) => repos.delete({ repoName: "effect", force: false })),
            ),
          );
          expect(yield* fileSystem.exists(managedRepoPath)).toBe(false);
          expect(yield* fileSystem.exists(matchingLink)).toBe(false);
          expect(yield* fileSystem.readLink(repointedLink)).toBe(alternateTarget);
          expect(yield* fileSystem.exists(alternateTarget)).toBe(true);
          expect(yield* fileSystem.exists(missingLink)).toBe(false);
          expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
            `{"version":1,"links":{}}\n`,
          );
        }),
    );
    platformIt.effect("blocks deletion before mutation when the link registry is malformed", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-delete-malformed-");
        const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
        const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

        yield* fileSystem.makeDirectory(path.join(managedRepoPath, ".git"), { recursive: true });
        yield* fileSystem.writeFileString(registryPath, "not json\n");

        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCoreLayer)),
        );
        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.flip(Repos.use((repos) => repos.delete({ repoName: "effect", force: true }))),
          ),
        ).pipe(
          Effect.map((error) => {
            expect(error._tag).toBe("RepoTrackingError");
            return error._tag === "RepoTrackingError" ? error.reason : error.message;
          }),
        );
        expect(yield* fileSystem.exists(managedRepoPath)).toBe(true);
        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe("not json\n");
      }),
    );
    platformIt.effect("warns about failed registered-link cleanup without blocking deletion", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-delete-warning-");
        const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
        const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");
        const linkParent = path.join(fixturePaths.fixtureRoot, "read-only-project");
        const linkPath = path.join(linkParent, "effect");

        yield* fileSystem.makeDirectory(path.join(managedRepoPath, ".git"), { recursive: true });
        yield* fileSystem.makeDirectory(linkParent);
        yield* fileSystem.symlink(managedRepoPath, linkPath);
        yield* fileSystem.writeFileString(
          registryPath,
          `{"version":1,"links":{"effect":["${linkPath}"]}}\n`,
        );
        yield* fileSystem.chmod(linkParent, 0o500);

        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCoreLayer)),
        );

        try {
          yield* Effect.promise(() =>
            runtime.runPromise(
              Repos.use((repos) => repos.delete({ repoName: "effect", force: true })),
            ),
          );
          expect(yield* fileSystem.exists(managedRepoPath)).toBe(false);
          expect(yield* fileSystem.readLink(linkPath)).toBe(managedRepoPath);
          expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
            `{"version":1,"links":{}}\n`,
          );
        } finally {
          yield* fileSystem.chmod(linkParent, 0o700);
        }
      }),
    );
    platformIt.effect("blocks link mutation when registry state is unreadable", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-link-unreadable-");
        const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

        yield* fileSystem.makeDirectory(
          path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect"),
          {
            recursive: true,
          },
        );
        yield* fileSystem.makeDirectory(registryPath);

        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCoreLayer)),
        );

        const error = yield* Effect.promise(() =>
          runtime.runPromise(Effect.flip(Repos.use((repos) => repos.link({ repoName: "effect" })))),
        );
        expect(error._tag).toBe("PlatformError");
        expect(
          yield* fileSystem.exists(path.join(fixturePaths.projectRoot, ".dotai", "repos")),
        ).toBe(false);
      }),
    );
  });
});
