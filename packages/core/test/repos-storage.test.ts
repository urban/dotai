import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { describe, expect, layer } from "@effect/vitest";
import { Repos } from "@urban/dotai-core/Repos";
import {
  bunCoreLayer,
  makeDotaiTestLayer,
  makeDotaiFixturePaths,
  initializeGitRepository,
} from "./dotai-test-kit";
describe("repository storage and ownership", () => {
  layer(bunCoreLayer)("Bun platform", (platformIt) => {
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

          const runtime = ManagedRuntime.make(
            makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
          expect(yield* fileSystem.exists(`${registryPath}.tmp`)).toBe(false);
        }),
    );
    platformIt.effect("repairs the registry for an already-correct project link", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-link-repair-");
        const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
        const localReposPath = path.join(fixturePaths.projectRoot, ".dotai", "repos");
        const localRepoPath = path.join(localReposPath, "effect");
        const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

        yield* fileSystem.makeDirectory(managedRepoPath, { recursive: true });
        yield* fileSystem.makeDirectory(localReposPath, { recursive: true });
        yield* fileSystem.symlink(managedRepoPath, localRepoPath);

        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
        );

        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.link({ repoName: "effect" }))),
        );
        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{"effect":["${localRepoPath}"]}}\n`,
        );
      }),
    );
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

        const firstRuntime = ManagedRuntime.make(
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
        );
        const secondRuntime = ManagedRuntime.make(
          makeDotaiTestLayer({
            homeRoot: fixturePaths.homeRoot,
            projectRoot: secondProjectRoot,
          }).pipe(Layer.provideMerge(bunCoreLayer)),
        );

        yield* Effect.promise(() =>
          firstRuntime.runPromise(Repos.use((repos) => repos.link({ repoName: "effect" }))),
        );
        yield* Effect.promise(() =>
          secondRuntime.runPromise(Repos.use((repos) => repos.link({ repoName: "effect" }))),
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
    platformIt.effect("writes registry entries in deterministic repository-name order", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-link-order-");
        const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

        for (const repoName of ["beta", "alpha"]) {
          yield* fileSystem.makeDirectory(
            path.join(fixturePaths.homeRoot, ".dotai", "repos", repoName),
            {
              recursive: true,
            },
          );
        }

        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
        );

        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.link({ repoName: "beta" }))),
        );
        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.link({ repoName: "alpha" }))),
        );

        const localReposPath = path.join(fixturePaths.projectRoot, ".dotai", "repos");

        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{"alpha":["${path.join(localReposPath, "alpha")}"],"beta":["${path.join(localReposPath, "beta")}"]}}\n`,
        );
        expect(yield* fileSystem.exists(`${registryPath}.tmp`)).toBe(false);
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
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
        );

        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.link({ repoName: repoName }))),
        );

        expect(yield* fileSystem.exists(localRepoPath)).toBe(true);
        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{"__proto__":["${localRepoPath}"]}}\n`,
        );

        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.unlink({ repoName: repoName }))),
        );
        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.unlink({ repoName: repoName }))),
        );

        expect(yield* fileSystem.exists(localRepoPath)).toBe(false);
        expect(yield* fileSystem.exists(managedRepoPath)).toBe(true);
        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{}}\n`,
        );
      }),
    );
    platformIt.effect("unlinks the current project without deleting the managed checkout", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-unlink-");
        const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
        const localRepoPath = path.join(fixturePaths.projectRoot, ".dotai", "repos", "effect");
        const registryPath = path.join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

        yield* fileSystem.makeDirectory(managedRepoPath, { recursive: true });

        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
        );

        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.link({ repoName: "effect" }))),
        );
        yield* Effect.promise(() =>
          runtime.runPromise(Repos.use((repos) => repos.unlink({ repoName: "effect" }))),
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
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
            makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
          makeDotaiTestLayer(linkFixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
          makeDotaiTestLayer(unlinkFixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
            makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
          makeDotaiTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCoreLayer)),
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
