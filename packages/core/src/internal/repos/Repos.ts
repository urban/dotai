import { FileSystem, Path, Effect, Layer, Option, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { gitOutput } from "./Git.js";
import { updateRepositories } from "./RepositoryUpdates.js";
import { RepoLinkRegistry } from "./RepoLinkRegistry.js";
import { CoreConfig, OperationProgress } from "../../CoreConfig.js";

type PlatformError = import("effect/PlatformError").PlatformError;

import {
  ReposDirectoryMissingError,
  InvalidManagedRepoNameError,
  ManagedRepoNotFoundError,
  LocalReposPathNotDirectoryError,
  LocalRepoAlreadyLinkedElsewhereError,
  LocalRepoAlreadyExistsError,
  GitCommandFailedError,
  ManagedRepoInvalidTargetError,
  ManagedRepoDirtyError,
  ManagedRepoStatusUnavailableError,
  Repos,
} from "../../Repos.js";

type MissingHomeDirectoryError = import("../../CoreConfig.js").MissingHomeDirectoryError;
type RepoTrackingError = import("../../Repos.js").RepoTrackingError;
type CoreDirectories = import("../../CoreConfig.js").CoreDirectories;
type ReadRepoLinks = import("./RepoLinkRegistry.js").ReadRepoLinks;
type ReposAddInput = import("../../Repos.js").ReposAddInput;
type ReposLinkInput = import("../../Repos.js").ReposLinkInput;
type ReposUnlinkInput = import("../../Repos.js").ReposUnlinkInput;
type ReposDeleteInput = import("../../Repos.js").ReposDeleteInput;
type ReposInitResult = import("../../Repos.js").ReposInitResult;
type ReposUpdateResult = import("../../Repos.js").ReposUpdateResult;
type ReposAddResult = import("../../Repos.js").ReposAddResult;
type ReposLinkResult = import("../../Repos.js").ReposLinkResult;
type ReposUnlinkResult = import("../../Repos.js").ReposUnlinkResult;
type ReposDeleteResult = import("../../Repos.js").ReposDeleteResult;
export const deriveManagedRepoName = (repository: string): string => {
  const withoutTrailingSlash = repository.replace(/\/+$/u, "");
  const slashIndex = withoutTrailingSlash.lastIndexOf("/");
  const afterSlash =
    slashIndex === -1 ? withoutTrailingSlash : withoutTrailingSlash.slice(slashIndex + 1);
  const colonIndex = afterSlash.lastIndexOf(":");
  const afterColon = colonIndex === -1 ? afterSlash : afterSlash.slice(colonIndex + 1);

  return afterColon.endsWith(".git") ? afterColon.slice(0, -4) : afterColon;
};

const isValidManagedRepoName = (repoName: string): boolean =>
  repoName.length > 0 &&
  repoName !== "." &&
  repoName !== ".." &&
  !repoName.includes("/") &&
  !repoName.includes("\\");

const validateManagedRepoName = (
  repoName: string,
): Effect.Effect<string, InvalidManagedRepoNameError> =>
  isValidManagedRepoName(repoName)
    ? Effect.succeed(repoName)
    : Effect.fail(InvalidManagedRepoNameError.make({ repoName }));

const toAddRepoName = (input: ReposAddInput): string =>
  Option.isSome(input.directoryName)
    ? input.directoryName.value
    : deriveManagedRepoName(input.repository);

export const reposLayer = Layer.effect(
  Repos,
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const runtimeDirectories = yield* CoreConfig;
    const repoLinkRegistry = yield* RepoLinkRegistry;
    const childProcessSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const workIndicator = yield* OperationProgress;

    const reposDirectory = (directories: CoreDirectories) =>
      path.join(directories.homeDirectory, ".dotai", "repos");

    const isDirectory = Effect.fnUntraced(function* (
      targetPath: string,
    ): Effect.fn.Return<boolean, PlatformError> {
      const exists = yield* fileSystem.exists(targetPath);

      if (!exists) {
        return false;
      }

      const info = yield* fileSystem.stat(targetPath);

      return info.type === "Directory";
    });

    const requireReposDirectory = Effect.fnUntraced(function* (): Effect.fn.Return<
      string,
      PlatformError | MissingHomeDirectoryError | ReposDirectoryMissingError
    > {
      const reposPath = reposDirectory(yield* runtimeDirectories.getDirectories);
      const exists = yield* isDirectory(reposPath);

      if (!exists) {
        return yield* ReposDirectoryMissingError.make({ path: reposPath });
      }

      return reposPath;
    });

    const managedRepoNames = Effect.fnUntraced(function* (
      reposPath: string,
    ): Effect.fn.Return<ReadonlyArray<string>, PlatformError> {
      const entries = yield* fileSystem.readDirectory(reposPath);
      const sortedEntries = [...entries].sort().filter((entry) => entry !== ".DS_Store");
      const repoNames = yield* Effect.forEach(sortedEntries, (entry) =>
        Effect.gen(function* () {
          const entryPath = path.join(reposPath, entry);
          const entryIsDirectory = yield* isDirectory(entryPath);
          const gitPathIsDirectory = yield* isDirectory(path.join(entryPath, ".git"));

          return entryIsDirectory && gitPathIsDirectory
            ? Option.some(entry)
            : Option.none<string>();
        }),
      );

      return repoNames.filter(Option.isSome).map((repoName) => repoName.value);
    });

    const commandSucceeds = (
      command: string,
      args: ReadonlyArray<string>,
      cwd: string,
    ): Effect.Effect<boolean> =>
      childProcessSpawner
        .exitCode(
          ChildProcess.make(command, args, {
            cwd,
            stderr: "ignore",
            stdout: "ignore",
          }),
        )
        .pipe(
          Effect.map((exitCode) => exitCode === 0),
          Effect.catchTag("PlatformError", () => Effect.succeed(false)),
        );

    const init: Effect.Effect<ReposInitResult, PlatformError | MissingHomeDirectoryError> =
      Effect.gen(function* () {
        const reposPath = reposDirectory(yield* runtimeDirectories.getDirectories);
        const exists = yield* isDirectory(reposPath);

        if (!exists) {
          yield* fileSystem
            .makeDirectory(reposPath, { recursive: true })
            .pipe(Effect.withSpan("ReposDirectory.create"));
        }

        return {
          created: !exists,
        };
      }).pipe(Effect.withSpan("Repos.init"));

    const list: Effect.Effect<
      ReadonlyArray<string>,
      PlatformError | MissingHomeDirectoryError | ReposDirectoryMissingError
    > = Effect.gen(function* () {
      const reposPath = yield* requireReposDirectory();

      return yield* managedRepoNames(reposPath);
    });

    const update: Effect.Effect<
      ReadonlyArray<ReposUpdateResult>,
      PlatformError | MissingHomeDirectoryError | ReposDirectoryMissingError
    > = Effect.gen(function* () {
      const reposPath = yield* requireReposDirectory();
      const names = yield* managedRepoNames(reposPath);

      return yield* updateRepositories(childProcessSpawner, workIndicator, names, (name) =>
        path.join(reposPath, name),
      );
    }).pipe(Effect.withSpan("Repos.update"));

    const add = Effect.fn("Repos.add")(function* (
      input: ReposAddInput,
    ): Effect.fn.Return<
      ReposAddResult,
      | PlatformError
      | MissingHomeDirectoryError
      | InvalidManagedRepoNameError
      | GitCommandFailedError
    > {
      const repoName = yield* validateManagedRepoName(toAddRepoName(input));
      const directories = yield* runtimeDirectories.getDirectories;
      const reposPath = reposDirectory(directories);
      const repoPath = path.join(reposPath, repoName);
      const existingRepo = yield* isDirectory(repoPath);
      const readHead = gitOutput(childProcessSpawner, repoPath, [
        "rev-parse",
        "--verify",
        "HEAD",
      ]).pipe(
        Effect.map(({ exitCode, output }) => (exitCode === 0 ? output.trim() : undefined)),
        Effect.orElseSucceed(() => undefined),
      );
      const before = existingRepo ? yield* readHead : undefined;
      const args = existingRepo
        ? ["-C", repoPath, "pull", "--ff-only", "--quiet"]
        : ["clone", "--quiet", input.repository, "--depth", "1", repoPath];
      const execution = yield* Effect.scoped(
        Effect.gen(function* () {
          if (workIndicator.repositoryTransfer !== undefined) {
            yield* workIndicator.repositoryTransfer(repoName, existingRepo ? "Pull" : "Clone");
          }
          const child = yield* childProcessSpawner.spawn(
            ChildProcess.make("git", args, {
              cwd: directories.currentWorkingDirectory,
              stdin: "ignore",
              stdout: "pipe",
              stderr: "pipe",
            }),
          );
          return yield* Effect.all(
            {
              exitCode: child.exitCode,
              stdout: child.stdout.pipe(Stream.decodeText(), Stream.mkString),
              stderr: child.stderr.pipe(Stream.decodeText(), Stream.mkString),
            },
            { concurrency: "unbounded" },
          );
        }),
      ).pipe(
        Effect.filterOrFail(
          (result) => result.exitCode === 0,
          (result) =>
            GitCommandFailedError.make({
              command: existingRepo ? "Pull" : "Clone",
              path: repoPath,
              stdout: result.stdout,
              stderr: result.stderr,
            }),
        ),
        Effect.withSpan(existingRepo ? "Git.pull" : "Git.clone"),
      );

      const after = before === undefined ? undefined : yield* readHead;
      return {
        ...(after === undefined ? undefined : { changed: before !== after }),
        stdout: execution.stdout,
        stderr: execution.stderr,
        action: existingRepo ? "Updated" : "Cloned",
        repoName,
        repoPath,
      };
    });

    const isIgnoredByGit = Effect.fnUntraced(function* (
      projectRoot: string,
    ): Effect.fn.Return<boolean, never> {
      const isInsideWorkTree = yield* commandSucceeds(
        "git",
        ["rev-parse", "--is-inside-work-tree"],
        projectRoot,
      );

      if (!isInsideWorkTree) {
        return false;
      }

      return yield* commandSucceeds(
        "git",
        ["check-ignore", "-q", ".dotai/repos", ".dotai/repos/", ".dotai/repos/.gitkeep"],
        projectRoot,
      );
    });

    const isIgnoredByGitignore = Effect.fnUntraced(function* (
      gitignorePath: string,
    ): Effect.fn.Return<boolean, PlatformError> {
      const contents = yield* fileSystem.readFileString(gitignorePath);

      return /^[\s]*\/?\.dotai\/repos\/?[\s]*$/mu.test(contents);
    });

    const readLinkIfPresent = (
      linkPath: string,
    ): Effect.Effect<Option.Option<string>, PlatformError> =>
      fileSystem.readLink(linkPath).pipe(
        Effect.asSome,
        Effect.catchTag("PlatformError", (error) =>
          error.reason._tag === "NotFound"
            ? Effect.succeedNone
            : fileSystem
                .exists(linkPath)
                .pipe(
                  Effect.flatMap((exists) => (exists ? Effect.succeedNone : Effect.fail(error))),
                ),
        ),
      );

    const requireManagedRepo = Effect.fnUntraced(function* (
      repoPath: string,
    ): Effect.fn.Return<
      void,
      PlatformError | ManagedRepoNotFoundError | ManagedRepoInvalidTargetError
    > {
      const exists = yield* fileSystem.exists(repoPath);

      if (!exists) {
        return yield* ManagedRepoNotFoundError.make({ path: repoPath });
      }

      const repoLinkTarget = yield* readLinkIfPresent(repoPath);
      const repoIsDirectory = yield* isDirectory(repoPath);

      if (Option.isSome(repoLinkTarget) || !repoIsDirectory) {
        return yield* ManagedRepoInvalidTargetError.make({ path: repoPath });
      }

      const gitPath = path.join(repoPath, ".git");
      const gitLinkTarget = yield* readLinkIfPresent(gitPath);
      const gitPathIsDirectory = yield* isDirectory(gitPath);

      if (Option.isSome(gitLinkTarget) || !gitPathIsDirectory) {
        return yield* ManagedRepoInvalidTargetError.make({ path: repoPath });
      }
    });

    const deleteRepo = Effect.fnUntraced(function* (
      input: ReposDeleteInput,
      directories: CoreDirectories,
      readLinks: ReadRepoLinks,
    ): Effect.fn.Return<
      ReposDeleteResult,
      | PlatformError
      | ManagedRepoNotFoundError
      | ManagedRepoInvalidTargetError
      | ManagedRepoDirtyError
      | ManagedRepoStatusUnavailableError
      | RepoTrackingError
    > {
      const { repoName } = input;
      const repoPath = path.join(reposDirectory(directories), repoName);
      yield* requireManagedRepo(repoPath);
      const links = yield* readLinks;

      if (!input.force) {
        const status = yield* gitOutput(childProcessSpawner, repoPath, [
          "status",
          "--porcelain=v1",
          "--untracked-files=all",
        ]).pipe(Effect.mapError(() => ManagedRepoStatusUnavailableError.make({ path: repoPath })));

        if (status.exitCode !== 0) {
          return yield* ManagedRepoStatusUnavailableError.make({ path: repoPath });
        }

        if (status.output.length > 0) {
          return yield* ManagedRepoDirtyError.make({ path: repoPath });
        }
      }

      return yield* links.commit(({ removeAll }) =>
        Effect.gen(function* () {
          const failedLinkPaths = yield* Effect.forEach(links.paths, (registeredPath) =>
            (path.isAbsolute(registeredPath)
              ? readLinkIfPresent(registeredPath)
              : Effect.succeed(Option.none<string>())
            ).pipe(
              Effect.flatMap((linkTarget) => {
                if (Option.isNone(linkTarget)) {
                  return Effect.succeed(Option.none<string>());
                }

                const absoluteTarget = path.resolve(path.dirname(registeredPath), linkTarget.value);

                return absoluteTarget === repoPath
                  ? fileSystem.remove(registeredPath).pipe(
                      Effect.as(Option.none<string>()),
                      Effect.catchTag("PlatformError", () => Effect.succeedSome(registeredPath)),
                    )
                  : Effect.succeed(Option.none<string>());
              }),
              Effect.catchTag("PlatformError", () => Effect.succeedSome(registeredPath)),
            ),
          ).pipe(
            Effect.map((results) =>
              results.filter(Option.isSome).map((failedPath) => failedPath.value),
            ),
          );

          yield* removeAll;
          yield* fileSystem.remove(repoPath, { recursive: true });

          return {
            failedLinkPaths,
            repoPath,
          };
        }),
      );
    });

    const ensureGitignoreEntry = Effect.fnUntraced(function* (
      projectRoot: string,
    ): Effect.fn.Return<boolean, PlatformError> {
      const gitignorePath = path.join(projectRoot, ".gitignore");
      const gitignoreExists = yield* fileSystem.exists(gitignorePath);

      if (!gitignoreExists) {
        return false;
      }

      const ignoredByGit = yield* isIgnoredByGit(projectRoot);
      const ignoredByGitignore = yield* isIgnoredByGitignore(gitignorePath);

      if (ignoredByGit || ignoredByGitignore) {
        return false;
      }

      const contents = yield* fileSystem.readFileString(gitignorePath);
      const separator = contents.length > 0 && !contents.endsWith("\n") ? "\n" : "";
      const entry = `${separator}\n# Repos for AI reference\n/.dotai/repos/\n`;

      yield* Effect.uninterruptible(
        fileSystem.writeFileString(gitignorePath, entry, { flag: "a" }),
      );

      return true;
    });

    const link = Effect.fnUntraced(function* (
      input: ReposLinkInput,
      directories: CoreDirectories,
      readLinks: ReadRepoLinks,
    ): Effect.fn.Return<
      ReposLinkResult,
      | PlatformError
      | ManagedRepoNotFoundError
      | LocalReposPathNotDirectoryError
      | LocalRepoAlreadyLinkedElsewhereError
      | LocalRepoAlreadyExistsError
      | RepoTrackingError
    > {
      const { repoName } = input;
      const links = yield* readLinks;
      const reposPath = reposDirectory(directories);
      const sourceRepoPath = path.join(reposPath, repoName);
      const sourceExists = yield* isDirectory(sourceRepoPath);

      if (!sourceExists) {
        return yield* ManagedRepoNotFoundError.make({ path: sourceRepoPath });
      }

      const localReposPath = path.join(directories.currentWorkingDirectory, ".dotai", "repos");
      const localRepoPath = path.join(localReposPath, repoName);
      const localReposExists = yield* fileSystem.exists(localReposPath);

      if (!localReposExists) {
        yield* links.commit(() => fileSystem.makeDirectory(localReposPath, { recursive: true }));
      } else {
        const localReposIsDirectory = yield* isDirectory(localReposPath);

        if (!localReposIsDirectory) {
          return yield* LocalReposPathNotDirectoryError.make({ path: ".dotai/repos" });
        }
      }

      const gitignoreUpdated = yield* ensureGitignoreEntry(directories.currentWorkingDirectory);
      const linkTarget = yield* readLinkIfPresent(localRepoPath);

      if (Option.isSome(linkTarget)) {
        if (linkTarget.value === sourceRepoPath) {
          yield* links.commit(({ register }) => register(localRepoPath));

          return {
            gitignoreUpdated,
            repoName,
            repoPath: sourceRepoPath,
            linked: false,
          };
        }

        return yield* LocalRepoAlreadyLinkedElsewhereError.make({
          path: `.dotai/repos/${repoName}`,
          target: linkTarget.value,
        });
      }

      const localRepoExists = yield* fileSystem.exists(localRepoPath);

      if (localRepoExists) {
        return yield* LocalRepoAlreadyExistsError.make({ path: `.dotai/repos/${repoName}` });
      }

      yield* links.commit(({ register }) =>
        fileSystem
          .symlink(sourceRepoPath, localRepoPath)
          .pipe(Effect.andThen(register(localRepoPath))),
      );

      return {
        gitignoreUpdated,
        repoName,
        repoPath: sourceRepoPath,
        linked: true,
      };
    });

    const unlink = Effect.fnUntraced(function* (
      input: ReposUnlinkInput,
      directories: CoreDirectories,
      readLinks: ReadRepoLinks,
    ): Effect.fn.Return<
      ReposUnlinkResult,
      PlatformError | LocalRepoAlreadyExistsError | RepoTrackingError
    > {
      const { repoName } = input;
      const links = yield* readLinks;
      const localRepoPath = path.join(
        directories.currentWorkingDirectory,
        ".dotai",
        "repos",
        repoName,
      );
      const linkTarget = yield* readLinkIfPresent(localRepoPath);

      if (Option.isSome(linkTarget)) {
        yield* links.commit(({ unregister }) =>
          fileSystem.remove(localRepoPath).pipe(Effect.andThen(unregister(localRepoPath))),
        );

        return {
          repoName,
          removed: true,
        };
      }

      const localRepoExists = yield* fileSystem.exists(localRepoPath);

      if (localRepoExists) {
        return yield* LocalRepoAlreadyExistsError.make({
          path: `.dotai/repos/${repoName}`,
        });
      }

      yield* links.commit(({ unregister }) => unregister(localRepoPath));

      return {
        repoName,
        removed: false,
      };
    });

    const tracked = <I extends { readonly repoName: string }, A, E>(
      operation: RepoTrackingError["operation"],
      run: (input: I, directories: CoreDirectories, read: ReadRepoLinks) => Effect.Effect<A, E>,
    ) =>
      Effect.fn(`Repos.${operation}`)(function* (input: I) {
        const repoName = yield* validateManagedRepoName(input.repoName);
        const directories = yield* runtimeDirectories.getDirectories;
        return yield* repoLinkRegistry.withWriter(
          operation,
          directories.homeDirectory,
          repoName,
          (read) => run(input, directories, read),
        );
      });

    return Repos.of({
      add,
      delete: tracked("delete", deleteRepo),
      init,
      link: tracked("link", link),
      list,
      unlink: tracked("unlink", unlink),
      update,
    });
  }),
);
