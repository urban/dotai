import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { describe, expect, it, layer } from "@effect/vitest";

import { runDotaiCli } from "../src/cli/commands/root";
import { RepoLinkRegistry } from "../src/repos/RepoLinkRegistry";
import { deriveManagedRepoName, Repos } from "../src/repos/Repos";
import { WorkIndicator } from "../src/runtime/WorkIndicator";
import {
  bunCliTestLayer,
  bunCommandLayer,
  bunCoreLayer,
  createBareGitSkillSource,
  initializeGitRepository,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makePromptTerminalLayer,
  runCommand,
  writeSkillFixture,
} from "./dotai-test-kit";

const captureConsole = (run: () => Promise<void>, method: "error" | "log") => {
  const output: Array<string> = [];
  const original = console[method];

  return Effect.acquireUseRelease(
    Effect.sync(() => {
      console[method] = (...args: ReadonlyArray<unknown>) => {
        output.push(args.map((value) => String(value)).join(" "));
      };
    }),
    () => Effect.promise(run).pipe(Effect.as(output)),
    () =>
      Effect.sync(() => {
        console[method] = original;
      }),
  ).pipe(Effect.map((lines) => lines.join("\n")));
};

describe("dotai repos", () => {
  it("derives managed repository names like the shell helper", () => {
    expect(deriveManagedRepoName("https://github.com/effect-ts/effect.git")).toBe("effect");
    expect(deriveManagedRepoName("git@github.com:effect-ts/effect.git")).toBe("effect");
    expect(deriveManagedRepoName("git@github.com:effect-ts/effect/")).toBe("effect");
  });

  layer(bunCoreLayer)("Bun platform", (platformIt) => {
    platformIt.effect("initializes the global repos directory and prints AGENTS.md guidance", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-init-");
        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "init"])),
          "log",
        );

        expect(yield* fileSystem.exists(path.join(fixturePaths.homeRoot, ".dotai", "repos"))).toBe(
          true,
        );
        expect(rendered).toContain("~/.dotai/repos created");
        expect(rendered).toContain("Add the following to your AGENTS.md file:");
        expect(rendered).toContain(
          "This project vendors external repositories under `.dotai/repos/`",
        );
      }),
    );

    platformIt.effect("lists only managed git repos under the global repos directory", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-list-");
        const reposRoot = path.join(fixturePaths.homeRoot, ".dotai", "repos");

        yield* fileSystem.makeDirectory(path.join(reposRoot, "alpha", ".git"), { recursive: true });
        yield* fileSystem.makeDirectory(path.join(reposRoot, "beta", ".git"), { recursive: true });
        yield* fileSystem.makeDirectory(path.join(reposRoot, "not-git"), { recursive: true });
        yield* fileSystem.writeFileString(path.join(reposRoot, ".DS_Store"), "metadata\n");

        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              const repos = yield* Repos;
              const result = yield* repos.list;

              expect(result).toEqual(["alpha", "beta"]);
            }),
          ),
        );
      }),
    );

    platformIt.effect("clones a managed repo with repos add and lists it by derived name", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-add-");
        const reposRoot = path.join(fixturePaths.homeRoot, ".dotai", "repos");
        const sourceUrl = yield* createBareGitSkillSource({
          fixtureRoot: fixturePaths.fixtureRoot,
          repositoryName: "library-source",
          writeSkills: (workingTreePath) =>
            writeSkillFixture(workingTreePath, ".", {
              description: "Library source fixture",
              name: "library-source",
            }),
        });

        yield* fileSystem.makeDirectory(reposRoot, { recursive: true });

        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              yield* runDotaiCli(["repos", "add", sourceUrl]);
              const repos = yield* Repos;
              const result = yield* repos.list;

              expect(result).toEqual([path.basename(new URL(sourceUrl).pathname, ".git")]);
            }),
          ),
        );
      }),
    );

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
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );

          const rendered = yield* captureConsole(
            () => runtime.runPromise(runDotaiCli(["repos", "link", "effect"])),
            "log",
          );

          expect(rendered).toContain("added /.dotai/repos/ to .gitignore");
          expect(rendered).toContain(`linked .dotai/repos/effect -> ${managedRepoPath}`);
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "link", "effect"])),
          "log",
        );

        expect(rendered).toContain(".dotai/repos/effect already linked");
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );
        const secondRuntime = ManagedRuntime.make(
          makeDotaiCommandTestLayer({
            homeRoot: fixturePaths.homeRoot,
            projectRoot: secondProjectRoot,
          }).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        yield* Effect.promise(() =>
          firstRuntime.runPromise(runDotaiCli(["repos", "link", "effect"])),
        );
        yield* Effect.promise(() =>
          secondRuntime.runPromise(runDotaiCli(["repos", "link", "effect"])),
        );

        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{"effect":["${firstLinkPath}","${secondLinkPath}"]}}\n`,
        );

        yield* Effect.promise(() =>
          firstRuntime.runPromise(runDotaiCli(["repos", "unlink", "effect"])),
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        yield* Effect.promise(() => runtime.runPromise(runDotaiCli(["repos", "link", "beta"])));
        yield* Effect.promise(() => runtime.runPromise(runDotaiCli(["repos", "link", "alpha"])));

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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        yield* Effect.promise(() => runtime.runPromise(runDotaiCli(["repos", "link", repoName])));

        const registeredPaths = yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              const registry = yield* RepoLinkRegistry;

              return yield* registry.lookup(repoName);
            }),
          ),
        );

        expect(registeredPaths).toEqual([localRepoPath]);
        expect(yield* fileSystem.exists(localRepoPath)).toBe(true);
        expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
          `{"version":1,"links":{"__proto__":["${localRepoPath}"]}}\n`,
        );

        yield* Effect.promise(() => runtime.runPromise(runDotaiCli(["repos", "unlink", repoName])));
        yield* Effect.promise(() => runtime.runPromise(runDotaiCli(["repos", "unlink", repoName])));

        const remainingRegisteredPaths = yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              const registry = yield* RepoLinkRegistry;

              return yield* registry.lookup(repoName);
            }),
          ),
        );

        expect(remainingRegisteredPaths).toEqual([]);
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        yield* Effect.promise(() => runtime.runPromise(runDotaiCli(["repos", "link", "effect"])));
        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "unlink", "effect"])),
          "log",
        );

        expect(rendered).toContain("unlinked .dotai/repos/effect");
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        yield* Effect.promise(() => runtime.runPromise(runDotaiCli(["repos", "unlink", "effect"])));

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
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );

          const rendered = yield* captureConsole(
            () => runtime.runPromise(runDotaiCli(["repos", "unlink", "effect"])),
            "log",
          );

          expect(rendered).toContain(".dotai/repos/effect already unlinked");
          expect(yield* fileSystem.readFileString(registryPath, "utf8")).toBe(
            `{"version":1,"links":{}}\n`,
          );
          expect(
            yield* fileSystem.exists(path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect")),
          ).toBe(false);
        }),
    );

    platformIt.effect("refuses to unlink regular files and directories", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        for (const occupiedType of ["File", "Directory"]) {
          const fixturePaths = yield* makeDotaiFixturePaths(
            `dotai-repos-unlink-${occupiedType.toLowerCase()}-`,
          );
          const localReposPath = path.join(fixturePaths.projectRoot, ".dotai", "repos");
          const localRepoPath = path.join(localReposPath, "effect");

          yield* fileSystem.makeDirectory(localReposPath, { recursive: true });

          if (occupiedType === "File") {
            yield* fileSystem.writeFileString(localRepoPath, "do not remove\n");
          } else {
            yield* fileSystem.makeDirectory(localRepoPath);
          }

          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );

          const rendered = yield* captureConsole(
            () => runtime.runPromise(runDotaiCli(["repos", "unlink", "effect"])),
            "error",
          );

          expect(rendered).toContain(
            "error: .dotai/repos/effect already exists and is not a symlink",
          );
          expect((yield* fileSystem.stat(localRepoPath)).type === "SymbolicLink").toBe(false);
        }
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
          makeDotaiCommandTestLayer(linkFixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        const linkError = yield* captureConsole(
          () => linkRuntime.runPromise(runDotaiCli(["repos", "link", "effect"])),
          "error",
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
          makeDotaiCommandTestLayer(unlinkFixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        const unlinkError = yield* captureConsole(
          () => unlinkRuntime.runPromise(runDotaiCli(["repos", "unlink", "effect"])),
          "error",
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
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );
          const rendered = yield* captureConsole(
            () => runtime.runPromise(runDotaiCli(["repos", "delete", "effect"])),
            "log",
          );

          expect(rendered).toContain(`deleted ${managedRepoPath}`);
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

    platformIt.effect("refuses dirty managed checkouts, including untracked files", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        for (const dirtyKind of ["Tracked", "Untracked"]) {
          const fixturePaths = yield* makeDotaiFixturePaths(
            `dotai-repos-delete-dirty-${dirtyKind.toLowerCase()}-`,
          );
          const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect");

          yield* fileSystem.makeDirectory(managedRepoPath, { recursive: true });
          yield* fileSystem.writeFileString(path.join(managedRepoPath, "README.md"), "managed\n");
          yield* initializeGitRepository(managedRepoPath);
          yield* fileSystem.writeFileString(
            path.join(managedRepoPath, dirtyKind === "Tracked" ? "README.md" : "untracked.txt"),
            "dirty\n",
          );

          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
          );
          const rendered = yield* captureConsole(
            () => runtime.runPromise(runDotaiCli(["repos", "delete", "effect"])),
            "error",
          );

          expect(rendered).toContain("has uncommitted changes; use --force to delete it");
          expect(yield* fileSystem.exists(managedRepoPath)).toBe(true);
        }
      }),
    );

    platformIt.effect(
      "requires force when Git status is unavailable and force deletes either case",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          for (const checkoutKind of ["Dirty", "Unavailable"]) {
            const fixturePaths = yield* makeDotaiFixturePaths(
              `dotai-repos-delete-force-${checkoutKind.toLowerCase()}-`,
            );
            const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", "effect");

            yield* fileSystem.makeDirectory(path.join(managedRepoPath, ".git"), {
              recursive: true,
            });

            if (checkoutKind === "Dirty") {
              yield* fileSystem.writeFileString(
                path.join(managedRepoPath, "README.md"),
                "managed\n",
              );
              yield* initializeGitRepository(managedRepoPath);
              yield* fileSystem.writeFileString(
                path.join(managedRepoPath, "untracked.txt"),
                "dirty\n",
              );
            } else {
              const runtime = ManagedRuntime.make(
                makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
              );
              const rendered = yield* captureConsole(
                () => runtime.runPromise(runDotaiCli(["repos", "delete", "effect"])),
                "error",
              );

              expect(rendered).toContain("could not determine Git status");
              expect(yield* fileSystem.exists(managedRepoPath)).toBe(true);
            }

            const runtime = ManagedRuntime.make(
              makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
            );

            yield* Effect.promise(() =>
              runtime.runPromise(runDotaiCli(["repos", "delete", "effect", "--force"])),
            );

            expect(yield* fileSystem.exists(managedRepoPath)).toBe(false);
          }
        }),
    );

    platformIt.effect("refuses invalid names and non-managed targets even with force", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-delete-invalid-");
        const reposPath = path.join(fixturePaths.homeRoot, ".dotai", "repos");
        const directoryWithoutGit = path.join(reposPath, "directory");
        const regularFile = path.join(reposPath, "file");
        const externalRepo = path.join(fixturePaths.fixtureRoot, "external");
        const linkedRepo = path.join(reposPath, "linked");

        yield* fileSystem.makeDirectory(directoryWithoutGit, { recursive: true });
        yield* fileSystem.writeFileString(regularFile, "not a checkout\n");
        yield* fileSystem.makeDirectory(externalRepo);
        yield* fileSystem.writeFileString(path.join(externalRepo, "README.md"), "external\n");
        yield* initializeGitRepository(externalRepo);
        yield* fileSystem.symlink(externalRepo, linkedRepo);

        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        for (const repoName of ["directory", "file", "linked"]) {
          const rendered = yield* captureConsole(
            () => runtime.runPromise(runDotaiCli(["repos", "delete", repoName, "--force"])),
            "error",
          );

          expect(rendered).toContain("is not a managed Git checkout");
        }

        const invalidNameError = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "delete", "../external", "--force"])),
          "error",
        );
        const missingError = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "delete", "missing", "--force"])),
          "error",
        );

        expect(invalidNameError).toContain("repo name must be a single directory name");
        expect(missingError).toContain(`${path.join(reposPath, "missing")} does not exist`);
        expect(yield* fileSystem.exists(directoryWithoutGit)).toBe(true);
        expect(yield* fileSystem.readFileString(regularFile, "utf8")).toBe("not a checkout\n");
        expect(yield* fileSystem.readLink(linkedRepo)).toBe(externalRepo);
        expect(yield* fileSystem.exists(externalRepo)).toBe(true);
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );
        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "delete", "effect", "--force"])),
          "error",
        );

        expect(rendered).toContain(`${registryPath} is malformed`);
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        try {
          const rendered = yield* captureConsole(
            () => runtime.runPromise(runDotaiCli(["repos", "delete", "effect", "--force"])),
            "log",
          );

          expect(rendered).toContain(`deleted ${managedRepoPath}`);
          expect(rendered).toContain(
            `warning: could not remove registered link ${linkPath}; remove it manually`,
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "link", "effect"])),
          "error",
        );

        expect(rendered).toContain("error:");
        expect(
          yield* fileSystem.exists(path.join(fixturePaths.projectRoot, ".dotai", "repos")),
        ).toBe(false);
      }),
    );

    platformIt.effect("reports successful repo updates in the final summary", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-update-");
        const reposRoot = path.join(fixturePaths.homeRoot, ".dotai", "repos");
        const sourceUrl = yield* createBareGitSkillSource({
          fixtureRoot: fixturePaths.fixtureRoot,
          repositoryName: "updatable-source",
          writeSkills: (workingTreePath) =>
            writeSkillFixture(workingTreePath, ".", {
              description: "Updatable source fixture",
              name: "updatable-source",
            }),
        });
        const managedRepoName = path.basename(new URL(sourceUrl).pathname, ".git");
        const managedRepoPath = path.join(reposRoot, managedRepoName);
        const updateWorktreePath = path.join(fixturePaths.fixtureRoot, "remote-update-worktree");

        yield* fileSystem.makeDirectory(reposRoot, { recursive: true });
        yield* runCommand({
          arguments: ["clone", sourceUrl, managedRepoPath],
          executable: "git",
        });
        yield* runCommand({
          arguments: ["clone", sourceUrl, updateWorktreePath],
          executable: "git",
        });
        yield* runCommand({
          arguments: ["config", "user.email", "dotai@example.com"],
          cwd: updateWorktreePath,
          executable: "git",
        });
        yield* runCommand({
          arguments: ["config", "user.name", "dotai"],
          cwd: updateWorktreePath,
          executable: "git",
        });
        yield* fileSystem.writeFileString(
          path.join(updateWorktreePath, "UPDATE.md"),
          "remote update\n",
        );
        yield* runCommand({
          arguments: ["add", "."],
          cwd: updateWorktreePath,
          executable: "git",
        });
        yield* runCommand({
          arguments: ["commit", "-m", "remote update"],
          cwd: updateWorktreePath,
          executable: "git",
        });
        yield* runCommand({
          arguments: ["push", "origin", "HEAD"],
          cwd: updateWorktreePath,
          executable: "git",
        });

        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "update"])),
          "log",
        );

        expect(rendered).toContain(`ok ${managedRepoName}`);
      }),
    );

    platformIt.effect("reports update skips for repos that cannot fast-forward from a remote", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-update-");
        const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", "local-only");

        yield* fileSystem.makeDirectory(managedRepoPath, { recursive: true });
        yield* fileSystem.writeFileString(
          path.join(managedRepoPath, "README.md"),
          "# local only\n",
        );
        yield* initializeGitRepository(managedRepoPath);

        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "update"])),
          "log",
        );

        expect(rendered).toContain("SKIP local-only (not ff or no remote)");
      }),
    );

    platformIt.effect("ignores macOS .DS_Store directories when updating repos", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-update-");
        const reposRoot = path.join(fixturePaths.homeRoot, ".dotai", "repos");
        const managedRepoPath = path.join(reposRoot, "alpha");

        yield* fileSystem.makeDirectory(managedRepoPath, { recursive: true });
        yield* fileSystem.writeFileString(path.join(managedRepoPath, "README.md"), "# alpha\n");
        yield* initializeGitRepository(managedRepoPath);
        yield* fileSystem.makeDirectory(path.join(reposRoot, ".DS_Store", ".git"), {
          recursive: true,
        });

        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(bunCommandLayer)),
        );

        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              const repos = yield* Repos;
              const result = yield* repos.list;

              expect(result).toEqual(["alpha"]);
            }),
          ),
        );

        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "update"])),
          "log",
        );

        expect(rendered).toContain("SKIP alpha (not ff or no remote)");
        expect(rendered).not.toContain(".DS_Store");
      }),
    );

    platformIt.effect(
      "shows per-repository update progress before rendering the final summary",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;

          const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-update-");
          const terminalOutput: Array<string> = [];

          for (const repoName of ["alpha", "beta"]) {
            const managedRepoPath = path.join(fixturePaths.homeRoot, ".dotai", "repos", repoName);

            yield* fileSystem.makeDirectory(managedRepoPath, { recursive: true });
            yield* fileSystem.writeFileString(
              path.join(managedRepoPath, "README.md"),
              `# ${repoName}\n`,
            );
            yield* initializeGitRepository(managedRepoPath);
          }

          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths, {
              workIndicatorLayer: WorkIndicator.layer,
            }).pipe(
              Layer.provideMerge(
                Layer.mergeAll(bunCliTestLayer, makePromptTerminalLayer([], terminalOutput)),
              ),
            ),
          );

          const rendered = yield* captureConsole(
            () => runtime.runPromise(runDotaiCli(["repos", "update"])),
            "log",
          );

          expect(terminalOutput).toContain("\r⠋ Updating alpha...");
          expect(terminalOutput).toContain("\r⠋ Updating beta...");
          expect(terminalOutput.filter((text) => text === "\r\u001B[2K\r")).toHaveLength(2);
          expect(rendered).toContain("SKIP alpha (not ff or no remote)");
          expect(rendered).toContain("SKIP beta (not ff or no remote)");
        }),
    );
  });
});
