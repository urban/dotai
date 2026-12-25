import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { describe, expect, layer } from "@effect/vitest";

import { runDotaiCli } from "../src/commands/root.js";
import { Repos } from "@urban/dotai-core/Repos";
import { WorkIndicator } from "../src/runtime/WorkIndicator.js";
import {
  nodeCliTestLayer,
  nodeCommandLayer,
  nodeCoreLayer,
  createBareGitSkillSource,
  initializeGitRepository,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makePromptTerminalLayer,
  runCommand,
  writeSkillFixture,
} from "./dotai-test-kit.js";

const captureConsole = (run: () => Promise<void>, method: "error" | "log") => {
  const output: Array<string> = [];
  const original = console[method];

  return Effect.acquireUseRelease(
    Effect.sync(() => {
      console[method] = (...args: ReadonlyArray<unknown>) => {
        output.push(args.map(String).join(" "));
      };
    }),
    () => Effect.promise(run).pipe(Effect.as(output)),
    () =>
      Effect.sync(() => {
        console[method] = original;
      }),
  ).pipe(Effect.map((lines) => lines.join("\n")));
};

const expectRepoFailure = (args: ReadonlyArray<string>) =>
  runDotaiCli(args).pipe(
    Effect.flip,
    Effect.map((error) => expect(error.exitCode).toBe(1)),
  );

describe("dotai repos", () => {
  layer(nodeCoreLayer)("Node platform", (platformIt) => {
    platformIt.effect("initializes the global repos directory and prints AGENTS.md guidance", () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const fixturePaths = yield* makeDotaiFixturePaths("dotai-repos-init-");
        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
        );

        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "init"])),
          "log",
        );

        expect(yield* fileSystem.exists(path.join(fixturePaths.homeRoot, ".dotai", "repos"))).toBe(
          true,
        );
        expect(rendered).toContain("✓ ~/.dotai/repos    Created");
        expect(rendered).toContain("Add this guidance to AGENTS.md if needed.");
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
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
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
          );

          const rendered = yield* captureConsole(
            () => runtime.runPromise(expectRepoFailure(["repos", "unlink", "effect"])),
            "error",
          );

          expect(rendered).toContain("ERROR\n  .dotai/repos/effect exists and is not a link.");
          expect((yield* fileSystem.stat(localRepoPath)).type === "SymbolicLink").toBe(false);
        }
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
            makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
          );
          const rendered = yield* captureConsole(
            () => runtime.runPromise(expectRepoFailure(["repos", "delete", "effect"])),
            "error",
          );

          expect(rendered).toContain(
            "has uncommitted changes. Save them before deleting this checkout. Use --force only to discard them.",
          );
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
                makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
              );
              const rendered = yield* captureConsole(
                () => runtime.runPromise(expectRepoFailure(["repos", "delete", "effect"])),
                "error",
              );

              expect(rendered).toContain("Could not determine Git status");
              expect(yield* fileSystem.exists(managedRepoPath)).toBe(true);
            }

            const runtime = ManagedRuntime.make(
              makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
        );

        for (const repoName of ["directory", "file", "linked"]) {
          const rendered = yield* captureConsole(
            () => runtime.runPromise(expectRepoFailure(["repos", "delete", repoName, "--force"])),
            "error",
          );

          expect(rendered).toContain("is not a managed Git checkout");
        }

        const invalidNameError = yield* captureConsole(
          () =>
            runtime.runPromise(expectRepoFailure(["repos", "delete", "../external", "--force"])),
          "error",
        );
        const missingError = yield* captureConsole(
          () => runtime.runPromise(expectRepoFailure(["repos", "delete", "missing", "--force"])),
          "error",
        );

        expect(invalidNameError).toContain("Use a single directory name for the repository.");
        expect(missingError).toContain(`Checkout missing at ${path.join(reposPath, "missing")}.`);
        expect(yield* fileSystem.exists(directoryWithoutGit)).toBe(true);
        expect(yield* fileSystem.readFileString(regularFile, "utf8")).toBe("not a checkout\n");
        expect(yield* fileSystem.readLink(linkedRepo)).toBe(externalRepo);
        expect(yield* fileSystem.exists(externalRepo)).toBe(true);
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
        );

        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "update"])),
          "log",
        );

        expect(rendered).toBe(`REPOSITORY UPDATES  1\n✓ ${managedRepoName}    Updated`);
        expect(yield* fileSystem.readFileString(path.join(managedRepoPath, "UPDATE.md"))).toBe(
          "remote update\n",
        );
        const replay = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "update"])),
          "log",
        );
        expect(replay).toBe(`REPOSITORY UPDATES  1\n✓ ${managedRepoName}    Already up to date`);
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
        );

        const rendered = yield* captureConsole(
          () => runtime.runPromise(runDotaiCli(["repos", "update"])),
          "log",
        );

        expect(rendered).toContain("! local-only    Skipped · no remote");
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
          makeDotaiCommandTestLayer(fixturePaths).pipe(Layer.provideMerge(nodeCommandLayer)),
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

        expect(rendered).toContain("! alpha    Skipped · no remote");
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

          const source = fixturePaths.sourceRoot;
          yield* fileSystem.writeFileString(path.join(source, "README.md"), "before");
          yield* initializeGitRepository(source);
          const root = path.join(fixturePaths.homeRoot, ".dotai", "repos");
          yield* fileSystem.makeDirectory(root, { recursive: true });
          for (const name of ["alpha", "beta", "gamma"]) {
            yield* runCommand({
              executable: "git",
              arguments: ["clone", source, path.join(root, name)],
            });
          }
          yield* runCommand({
            executable: "git",
            cwd: source,
            arguments: ["commit", "--allow-empty", "-m", "update"],
          });
          yield* runCommand({
            executable: "git",
            arguments: ["clone", source, path.join(root, "current")],
          });

          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(fixturePaths, {
              workIndicatorLayer: WorkIndicator.layer,
            }).pipe(
              Layer.provideMerge(
                Layer.mergeAll(nodeCliTestLayer, makePromptTerminalLayer([], terminalOutput)),
              ),
            ),
          );

          const rendered = yield* captureConsole(
            () => runtime.runPromise(runDotaiCli(["repos", "update"])),
            "log",
          );

          expect(terminalOutput[0]).toContain(
            "○ alpha\n○ beta\n○ current\n○ gamma\n\nChecking repos…  0/4",
          );
          expect(terminalOutput.some((frame) => frame.includes("3 updates available"))).toBe(true);
          expect(
            terminalOutput.some((frame) =>
              /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] alpha +updating\n[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] beta +updating\n✓ current\n↓ gamma +queued/.test(
                frame,
              ),
            ),
          ).toBe(true);
          expect(terminalOutput.some((frame) => frame.includes("2 of 3 updated"))).toBe(true);
          expect(terminalOutput.at(-1)).toBe("\r\u001B[5A\u001B[J");
          expect(rendered).toMatch(
            /✓ alpha +Updated\n✓ beta +Updated\n✓ current +Already up to date\n✓ gamma +Updated/,
          );
          expect(rendered).toContain("3 updated  ·  1 unchanged");
        }),
    );
  });
});
