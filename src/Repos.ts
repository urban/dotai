import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { Context, Effect, Layer, Option, Schema, Stream } from "effect";
import * as ChildProcess from "effect/unstable/process/ChildProcess";
import * as ChildProcessSpawner from "effect/unstable/process/ChildProcessSpawner";

import { RepoLinkRegistry } from "./RepoLinkRegistry";
import { MissingHomeDirectoryError, RuntimeDirectories } from "./RuntimeDirectories";
import { WorkIndicator } from "./WorkIndicator";

type PlatformError = import("effect/PlatformError").PlatformError;
type RepoLinkRegistryParseError = import("./RepoLinkRegistry").RepoLinkRegistryParseError;
type RepoLinkRegistryWriteError = import("./RepoLinkRegistry").RepoLinkRegistryWriteError;

export const reposAgentsGuidance = [
  "## External Libraries",
  "",
  "This project vendors external repositories under `.dotai/repos/`",
  "",
  "- Use vendored repositories as read-only reference material when working with related libraries",
  "- Distrust your built-in knowledge for external libraries, frameworks, and tools.",
  "- Prefer library source and tests over docs.",
  "- Prefer examples and patterns from the vendored source code over generated guesses or web search results",
  "- Before using a third party API, check the source code in `.dotai/repos/<library>` first.",
  "- If `.dotai/repos/<library>` does not exist, shallow clone the library with `git clone --depth 1 <library_url>`.",
  "- Do not edit files under `.dotai/repos/`",
  "- Do not import from `.dotai/repos/` - application code should continue importing from normal package dependencies",
].join("\n");

export class ReposDirectoryMissingError extends Schema.TaggedErrorClass<ReposDirectoryMissingError>()(
  "ReposDirectoryMissingError",
  {
    path: Schema.String,
  },
) {}

export class InvalidManagedRepoNameError extends Schema.TaggedErrorClass<InvalidManagedRepoNameError>()(
  "InvalidManagedRepoNameError",
  {
    repoName: Schema.String,
  },
) {}

export class ManagedRepoNotFoundError extends Schema.TaggedErrorClass<ManagedRepoNotFoundError>()(
  "ManagedRepoNotFoundError",
  {
    path: Schema.String,
  },
) {}

export class LocalReposPathNotDirectoryError extends Schema.TaggedErrorClass<LocalReposPathNotDirectoryError>()(
  "LocalReposPathNotDirectoryError",
  {
    path: Schema.String,
  },
) {}

export class LocalRepoAlreadyLinkedElsewhereError extends Schema.TaggedErrorClass<LocalRepoAlreadyLinkedElsewhereError>()(
  "LocalRepoAlreadyLinkedElsewhereError",
  {
    path: Schema.String,
    target: Schema.String,
  },
) {}

export class LocalRepoAlreadyExistsError extends Schema.TaggedErrorClass<LocalRepoAlreadyExistsError>()(
  "LocalRepoAlreadyExistsError",
  {
    path: Schema.String,
  },
) {}

export class GitCommandFailedError extends Schema.TaggedErrorClass<GitCommandFailedError>()(
  "GitCommandFailedError",
  {
    command: Schema.Literals(["Clone", "Pull"]),
    path: Schema.String,
  },
) {}

export class ManagedRepoInvalidTargetError extends Schema.TaggedErrorClass<ManagedRepoInvalidTargetError>()(
  "ManagedRepoInvalidTargetError",
  {
    path: Schema.String,
  },
) {}

export class ManagedRepoDirtyError extends Schema.TaggedErrorClass<ManagedRepoDirtyError>()(
  "ManagedRepoDirtyError",
  {
    path: Schema.String,
  },
) {}

export class ManagedRepoStatusUnavailableError extends Schema.TaggedErrorClass<ManagedRepoStatusUnavailableError>()(
  "ManagedRepoStatusUnavailableError",
  {
    path: Schema.String,
  },
) {}

export interface ReposAddInput {
  readonly directoryName: Option.Option<string>;
  readonly repository: string;
}

export interface ReposLinkInput {
  readonly repoName: string;
}

export interface ReposUnlinkInput {
  readonly repoName: string;
}

export interface ReposDeleteInput {
  readonly force: boolean;
  readonly repoName: string;
}

export interface ReposInitResult {
  readonly guidance: string;
  readonly message: string;
}

export interface ReposUpdateResult {
  readonly name: string;
  readonly status: "Ok" | "Skip";
}

export interface ReposAddResult {
  readonly action: "Cloned" | "Updated";
  readonly repoName: string;
  readonly repoPath: string;
}

export interface ReposLinkResult {
  readonly gitignoreMessage: Option.Option<string>;
  readonly message: string;
}

export interface ReposUnlinkResult {
  readonly message: string;
}

export interface ReposDeleteResult {
  readonly failedLinkPaths: ReadonlyArray<string>;
  readonly message: string;
}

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
    : Effect.fail(new InvalidManagedRepoNameError({ repoName }));

const toAddRepoName = (input: ReposAddInput): string =>
  Option.isSome(input.directoryName)
    ? input.directoryName.value
    : deriveManagedRepoName(input.repository);

export class Repos extends Context.Service<
  Repos,
  {
    readonly add: (
      input: ReposAddInput,
    ) => Effect.Effect<
      ReposAddResult,
      | PlatformError
      | MissingHomeDirectoryError
      | InvalidManagedRepoNameError
      | GitCommandFailedError
    >;
    readonly init: () => Effect.Effect<ReposInitResult, PlatformError | MissingHomeDirectoryError>;
    readonly delete: (
      input: ReposDeleteInput,
    ) => Effect.Effect<
      ReposDeleteResult,
      | PlatformError
      | MissingHomeDirectoryError
      | InvalidManagedRepoNameError
      | ManagedRepoNotFoundError
      | ManagedRepoInvalidTargetError
      | ManagedRepoDirtyError
      | ManagedRepoStatusUnavailableError
      | RepoLinkRegistryParseError
      | RepoLinkRegistryWriteError
    >;
    readonly link: (
      input: ReposLinkInput,
    ) => Effect.Effect<
      ReposLinkResult,
      | PlatformError
      | MissingHomeDirectoryError
      | InvalidManagedRepoNameError
      | ManagedRepoNotFoundError
      | LocalReposPathNotDirectoryError
      | LocalRepoAlreadyLinkedElsewhereError
      | LocalRepoAlreadyExistsError
      | RepoLinkRegistryParseError
      | RepoLinkRegistryWriteError
    >;
    readonly list: () => Effect.Effect<
      ReadonlyArray<string>,
      PlatformError | MissingHomeDirectoryError | ReposDirectoryMissingError
    >;
    readonly unlink: (
      input: ReposUnlinkInput,
    ) => Effect.Effect<
      ReposUnlinkResult,
      | PlatformError
      | MissingHomeDirectoryError
      | InvalidManagedRepoNameError
      | LocalRepoAlreadyExistsError
      | RepoLinkRegistryParseError
      | RepoLinkRegistryWriteError
    >;
    readonly update: () => Effect.Effect<
      ReadonlyArray<ReposUpdateResult>,
      PlatformError | MissingHomeDirectoryError | ReposDirectoryMissingError
    >;
  }
>()("dotai/Repos") {
  static readonly layer = Layer.effect(
    Repos,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const runtimeDirectories = yield* RuntimeDirectories;
      const repoLinkRegistry = yield* RepoLinkRegistry;
      const childProcessSpawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const workIndicator = yield* WorkIndicator;

      const getReposPath = Effect.fnUntraced(function* (): Effect.fn.Return<
        string,
        MissingHomeDirectoryError
      > {
        const directories = yield* runtimeDirectories.getDirectories();

        return path.join(directories.homeDirectory, ".dotai", "repos");
      });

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
        const reposPath = yield* getReposPath();
        const exists = yield* isDirectory(reposPath);

        if (!exists) {
          return yield* new ReposDirectoryMissingError({ path: reposPath });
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

      const runGit = (
        args: ReadonlyArray<string>,
        cwd: string,
        stdio: "Ignore" | "Inherit",
      ): Effect.Effect<number, PlatformError> =>
        childProcessSpawner.exitCode(
          ChildProcess.make("git", args, {
            cwd,
            stderr: stdio === "Ignore" ? "ignore" : "inherit",
            stdout: stdio === "Ignore" ? "ignore" : "inherit",
          }),
        );

      const init = Effect.fnUntraced(function* (): Effect.fn.Return<
        ReposInitResult,
        PlatformError | MissingHomeDirectoryError
      > {
        const reposPath = yield* getReposPath();
        const exists = yield* isDirectory(reposPath);

        if (!exists) {
          yield* fileSystem.makeDirectory(reposPath, { recursive: true });
        }

        return {
          guidance: reposAgentsGuidance,
          message: exists ? "~/.dotai/repos already exists" : "~/.dotai/repos created",
        };
      });

      const list = Effect.fnUntraced(function* (): Effect.fn.Return<
        ReadonlyArray<string>,
        PlatformError | MissingHomeDirectoryError | ReposDirectoryMissingError
      > {
        const reposPath = yield* requireReposDirectory();

        return yield* managedRepoNames(reposPath);
      });

      const update = Effect.fnUntraced(function* (): Effect.fn.Return<
        ReadonlyArray<ReposUpdateResult>,
        PlatformError | MissingHomeDirectoryError | ReposDirectoryMissingError
      > {
        const reposPath = yield* requireReposDirectory();
        const names = yield* managedRepoNames(reposPath);

        return yield* Effect.forEach(names, (name) =>
          Effect.gen(function* () {
            const repoPath = path.join(reposPath, name);
            const exitCode = yield* workIndicator.applyIndicator(
              runGit(["-C", repoPath, "pull", "--ff-only", "--quiet"], reposPath, "Ignore").pipe(
                Effect.catchTag("PlatformError", () => Effect.succeed(1)),
              ),
              `Updating ${name}...`,
            );

            return {
              name,
              status: exitCode === 0 ? "Ok" : "Skip",
            } satisfies ReposUpdateResult;
          }),
        );
      });

      const add = Effect.fnUntraced(function* (
        input: ReposAddInput,
      ): Effect.fn.Return<
        ReposAddResult,
        | PlatformError
        | MissingHomeDirectoryError
        | InvalidManagedRepoNameError
        | GitCommandFailedError
      > {
        const repoName = yield* validateManagedRepoName(toAddRepoName(input));
        const directories = yield* runtimeDirectories.getDirectories();
        const reposPath = yield* getReposPath();
        const repoPath = path.join(reposPath, repoName);
        const existingRepo = yield* isDirectory(repoPath);
        const args = existingRepo
          ? ["-C", repoPath, "pull", "--ff-only"]
          : ["clone", input.repository, "--depth", "1", repoPath];
        const exitCode = yield* runGit(args, directories.currentWorkingDirectory, "Inherit");

        if (exitCode !== 0) {
          return yield* new GitCommandFailedError({
            command: existingRepo ? "Pull" : "Clone",
            path: repoPath,
          });
        }

        return {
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
          Effect.map(Option.some),
          Effect.catchTag("PlatformError", (error) =>
            error.reason._tag === "NotFound"
              ? Effect.succeed(Option.none())
              : fileSystem
                  .exists(linkPath)
                  .pipe(
                    Effect.flatMap((exists) =>
                      exists ? Effect.succeed(Option.none()) : Effect.fail(error),
                    ),
                  ),
          ),
        );

      const requireManagedRepo = Effect.fnUntraced(function* (
        repoName: string,
      ): Effect.fn.Return<
        string,
        | PlatformError
        | MissingHomeDirectoryError
        | ManagedRepoNotFoundError
        | ManagedRepoInvalidTargetError
      > {
        const reposPath = yield* getReposPath();
        const repoPath = path.join(reposPath, repoName);
        const exists = yield* fileSystem.exists(repoPath);

        if (!exists) {
          return yield* new ManagedRepoNotFoundError({ path: repoPath });
        }

        const repoLinkTarget = yield* readLinkIfPresent(repoPath);
        const repoIsDirectory = yield* isDirectory(repoPath);

        if (Option.isSome(repoLinkTarget) || !repoIsDirectory) {
          return yield* new ManagedRepoInvalidTargetError({ path: repoPath });
        }

        const gitPath = path.join(repoPath, ".git");
        const gitLinkTarget = yield* readLinkIfPresent(gitPath);
        const gitPathIsDirectory = yield* isDirectory(gitPath);

        if (Option.isSome(gitLinkTarget) || !gitPathIsDirectory) {
          return yield* new ManagedRepoInvalidTargetError({ path: repoPath });
        }

        return repoPath;
      });

      const gitStatus = Effect.fnUntraced(function* (
        repoPath: string,
      ): Effect.fn.Return<{ readonly exitCode: number; readonly output: string }, PlatformError> {
        return yield* Effect.scoped(
          Effect.gen(function* () {
            const handle = yield* childProcessSpawner.spawn(
              ChildProcess.make("git", ["status", "--porcelain=v1", "--untracked-files=all"], {
                cwd: repoPath,
                stderr: "ignore",
                stdout: "pipe",
              }),
            );
            const output = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString);
            const exitCode = yield* handle.exitCode;

            return { exitCode, output };
          }),
        );
      });

      const deleteRepo = Effect.fnUntraced(function* (
        input: ReposDeleteInput,
      ): Effect.fn.Return<
        ReposDeleteResult,
        | PlatformError
        | MissingHomeDirectoryError
        | InvalidManagedRepoNameError
        | ManagedRepoNotFoundError
        | ManagedRepoInvalidTargetError
        | ManagedRepoDirtyError
        | ManagedRepoStatusUnavailableError
        | RepoLinkRegistryParseError
        | RepoLinkRegistryWriteError
      > {
        const repoName = yield* validateManagedRepoName(input.repoName);
        const repoPath = yield* requireManagedRepo(repoName);
        const registeredPaths = yield* repoLinkRegistry.lookup(repoName);

        if (!input.force) {
          const status = yield* gitStatus(repoPath).pipe(
            Effect.mapError(() => new ManagedRepoStatusUnavailableError({ path: repoPath })),
          );

          if (status.exitCode !== 0) {
            return yield* new ManagedRepoStatusUnavailableError({ path: repoPath });
          }

          if (status.output.length > 0) {
            return yield* new ManagedRepoDirtyError({ path: repoPath });
          }
        }

        const failedLinkPaths = yield* Effect.forEach(registeredPaths, (registeredPath) =>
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
                    Effect.catchTag("PlatformError", () =>
                      Effect.succeed(Option.some(registeredPath)),
                    ),
                  )
                : Effect.succeed(Option.none<string>());
            }),
            Effect.catchTag("PlatformError", () => Effect.succeed(Option.some(registeredPath))),
          ),
        ).pipe(
          Effect.map((results) =>
            results.filter(Option.isSome).map((failedPath) => failedPath.value),
          ),
        );

        yield* repoLinkRegistry.removeAll(repoName);
        yield* fileSystem.remove(repoPath, { recursive: true });

        return {
          failedLinkPaths,
          message: `deleted ${repoPath}`,
        };
      });

      const ensureGitignoreEntry = Effect.fnUntraced(function* (
        projectRoot: string,
      ): Effect.fn.Return<Option.Option<string>, PlatformError> {
        const gitignorePath = path.join(projectRoot, ".gitignore");
        const gitignoreExists = yield* fileSystem.exists(gitignorePath);

        if (!gitignoreExists) {
          return Option.none();
        }

        const ignoredByGit = yield* isIgnoredByGit(projectRoot);
        const ignoredByGitignore = yield* isIgnoredByGitignore(gitignorePath);

        if (ignoredByGit || ignoredByGitignore) {
          return Option.none();
        }

        const contents = yield* fileSystem.readFileString(gitignorePath);
        const separator = contents.length > 0 && !contents.endsWith("\n") ? "\n" : "";
        const entry = `${separator}\n# Repos for AI reference\n/.dotai/repos/\n`;

        yield* fileSystem.writeFileString(gitignorePath, entry, { flag: "a" });

        return Option.some("added /.dotai/repos/ to .gitignore");
      });

      const link = Effect.fnUntraced(function* (
        input: ReposLinkInput,
      ): Effect.fn.Return<
        ReposLinkResult,
        | PlatformError
        | MissingHomeDirectoryError
        | InvalidManagedRepoNameError
        | ManagedRepoNotFoundError
        | LocalReposPathNotDirectoryError
        | LocalRepoAlreadyLinkedElsewhereError
        | LocalRepoAlreadyExistsError
        | RepoLinkRegistryParseError
        | RepoLinkRegistryWriteError
      > {
        const repoName = yield* validateManagedRepoName(input.repoName);
        const directories = yield* runtimeDirectories.getDirectories();
        yield* repoLinkRegistry.validate();
        const reposPath = yield* getReposPath();
        const sourceRepoPath = path.join(reposPath, repoName);
        const sourceExists = yield* isDirectory(sourceRepoPath);

        if (!sourceExists) {
          return yield* new ManagedRepoNotFoundError({ path: sourceRepoPath });
        }

        const localReposPath = path.join(directories.currentWorkingDirectory, ".dotai", "repos");
        const localRepoPath = path.join(localReposPath, repoName);
        const localReposExists = yield* fileSystem.exists(localReposPath);

        if (!localReposExists) {
          yield* fileSystem.makeDirectory(localReposPath, { recursive: true });
        } else {
          const localReposIsDirectory = yield* isDirectory(localReposPath);

          if (!localReposIsDirectory) {
            return yield* new LocalReposPathNotDirectoryError({ path: ".dotai/repos" });
          }
        }

        const gitignoreMessage = yield* ensureGitignoreEntry(directories.currentWorkingDirectory);
        const linkTarget = yield* readLinkIfPresent(localRepoPath);

        if (Option.isSome(linkTarget)) {
          if (linkTarget.value === sourceRepoPath) {
            yield* repoLinkRegistry.register(repoName, localRepoPath);

            return {
              gitignoreMessage,
              message: `.dotai/repos/${repoName} already linked`,
            };
          }

          return yield* new LocalRepoAlreadyLinkedElsewhereError({
            path: `.dotai/repos/${repoName}`,
            target: linkTarget.value,
          });
        }

        const localRepoExists = yield* fileSystem.exists(localRepoPath);

        if (localRepoExists) {
          return yield* new LocalRepoAlreadyExistsError({ path: `.dotai/repos/${repoName}` });
        }

        yield* fileSystem.symlink(sourceRepoPath, localRepoPath);
        yield* repoLinkRegistry.register(repoName, localRepoPath);

        return {
          gitignoreMessage,
          message: `linked .dotai/repos/${repoName} -> ${sourceRepoPath}`,
        };
      });

      const unlink = Effect.fnUntraced(function* (
        input: ReposUnlinkInput,
      ): Effect.fn.Return<
        ReposUnlinkResult,
        | PlatformError
        | MissingHomeDirectoryError
        | InvalidManagedRepoNameError
        | LocalRepoAlreadyExistsError
        | RepoLinkRegistryParseError
        | RepoLinkRegistryWriteError
      > {
        const repoName = yield* validateManagedRepoName(input.repoName);
        const directories = yield* runtimeDirectories.getDirectories();
        yield* repoLinkRegistry.validate();
        const localRepoPath = path.join(
          directories.currentWorkingDirectory,
          ".dotai",
          "repos",
          repoName,
        );
        const linkTarget = yield* readLinkIfPresent(localRepoPath);

        if (Option.isSome(linkTarget)) {
          yield* fileSystem.remove(localRepoPath);
          yield* repoLinkRegistry.unregister(repoName, localRepoPath);

          return {
            message: `unlinked .dotai/repos/${repoName}`,
          };
        }

        const localRepoExists = yield* fileSystem.exists(localRepoPath);

        if (localRepoExists) {
          return yield* new LocalRepoAlreadyExistsError({
            path: `.dotai/repos/${repoName}`,
          });
        }

        yield* repoLinkRegistry.unregister(repoName, localRepoPath);

        return {
          message: `.dotai/repos/${repoName} already unlinked`,
        };
      });

      return Repos.of({
        add,
        delete: deleteRepo,
        init,
        link,
        list,
        unlink,
        update,
      });
    }),
  );
}
