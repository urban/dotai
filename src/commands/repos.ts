import { Console, Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/unstable/cli";

import { Repos } from "../Repos";
import { renderPlatformFailureReason } from "../shared/cli";

type PlatformError = import("effect/PlatformError").PlatformError;
type RepoLinkRegistryParseError = import("../RepoLinkRegistry").RepoLinkRegistryParseError;
type RepoLinkRegistryWriteError = import("../RepoLinkRegistry").RepoLinkRegistryWriteError;
type GitCommandFailedError = import("../Repos").GitCommandFailedError;
type InvalidManagedRepoNameError = import("../Repos").InvalidManagedRepoNameError;
type LocalRepoAlreadyExistsError = import("../Repos").LocalRepoAlreadyExistsError;
type LocalRepoAlreadyLinkedElsewhereError = import("../Repos").LocalRepoAlreadyLinkedElsewhereError;
type LocalReposPathNotDirectoryError = import("../Repos").LocalReposPathNotDirectoryError;
type ManagedRepoNotFoundError = import("../Repos").ManagedRepoNotFoundError;
type ManagedRepoInvalidTargetError = import("../Repos").ManagedRepoInvalidTargetError;
type ManagedRepoDirtyError = import("../Repos").ManagedRepoDirtyError;
type ManagedRepoStatusUnavailableError = import("../Repos").ManagedRepoStatusUnavailableError;
type ReposDirectoryMissingError = import("../Repos").ReposDirectoryMissingError;
type MissingHomeDirectoryError = import("../RuntimeDirectories").MissingHomeDirectoryError;

type ReposCommandError =
  | PlatformError
  | MissingHomeDirectoryError
  | ReposDirectoryMissingError
  | InvalidManagedRepoNameError
  | ManagedRepoNotFoundError
  | ManagedRepoInvalidTargetError
  | ManagedRepoDirtyError
  | ManagedRepoStatusUnavailableError
  | LocalReposPathNotDirectoryError
  | LocalRepoAlreadyLinkedElsewhereError
  | LocalRepoAlreadyExistsError
  | GitCommandFailedError
  | RepoLinkRegistryParseError
  | RepoLinkRegistryWriteError;

const renderReposError = (error: ReposCommandError): string => {
  switch (error._tag) {
    case "PlatformError":
      return `error: ${renderPlatformFailureReason(error)}`;
    case "MissingHomeDirectoryError":
      return `error: ${error.message}`;
    case "ReposDirectoryMissingError":
      return `error: ${error.path} does not exist`;
    case "InvalidManagedRepoNameError":
      return "error: repo name must be a single directory name";
    case "ManagedRepoNotFoundError":
      return `error: ${error.path} does not exist`;
    case "ManagedRepoInvalidTargetError":
      return `error: ${error.path} is not a managed Git checkout`;
    case "ManagedRepoDirtyError":
      return `error: ${error.path} has uncommitted changes; use --force to delete it`;
    case "ManagedRepoStatusUnavailableError":
      return `error: could not determine Git status for ${error.path}; use --force to delete it`;
    case "LocalReposPathNotDirectoryError":
      return `error: ${error.path} exists and is not a directory`;
    case "LocalRepoAlreadyLinkedElsewhereError":
      return `error: ${error.path} already links to ${error.target}`;
    case "LocalRepoAlreadyExistsError":
      return `error: ${error.path} already exists and is not a symlink`;
    case "GitCommandFailedError":
      return `error: git ${error.command.toLowerCase()} failed for ${error.path}`;
    case "RepoLinkRegistryParseError":
      return `error: ${error.path} is malformed: ${error.reason}`;
    case "RepoLinkRegistryWriteError":
      return `error: could not update ${error.path}: ${error.reason}`;
    default: {
      const _exhaustive: never = error;

      return _exhaustive;
    }
  }
};

const renderGitignoreMessage = (message: Option.Option<string>): ReadonlyArray<string> =>
  Option.isSome(message) ? [message.value] : [];

const initCommand = Command.make(
  "init",
  {},
  Effect.fnUntraced(function* () {
    const repos = yield* Repos;

    yield* Effect.matchEffect(repos.init, {
      onFailure: (error) => Console.error(renderReposError(error)),
      onSuccess: (result) =>
        Console.log(
          [
            result.message,
            "Add the following to your AGENTS.md file:",
            "",
            result.guidance,
            "",
          ].join("\n"),
        ),
    });
  }),
);

const listCommand = Command.make(
  "list",
  {},
  Effect.fnUntraced(function* () {
    const repos = yield* Repos;

    yield* Effect.matchEffect(repos.list, {
      onFailure: (error) => Console.error(renderReposError(error)),
      onSuccess: (repoNames) =>
        Console.log(repoNames.length === 0 ? "no repos found" : repoNames.join("\n")),
    });
  }),
);

const updateCommand = Command.make(
  "update",
  {},
  Effect.fnUntraced(function* () {
    const repos = yield* Repos;

    yield* Effect.matchEffect(repos.update, {
      onFailure: (error) => Console.error(renderReposError(error)),
      onSuccess: (results) =>
        results.length === 0
          ? Effect.void
          : Console.log(
              results
                .map((result) =>
                  result.status === "Ok"
                    ? `ok ${result.name}`
                    : `SKIP ${result.name} (not ff or no remote)`,
                )
                .join("\n"),
            ),
    });
  }),
);

const addCommand = Command.make(
  "add",
  {
    repository: Argument.string("repo"),
    directoryName: Argument.string("dir").pipe(Argument.optional),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* Effect.matchEffect(
      repos.add({
        directoryName: input.directoryName,
        repository: input.repository,
      }),
      {
        onFailure: (error) => Console.error(renderReposError(error)),
        onSuccess: () => Effect.void,
      },
    );
  }),
);

const linkCommand = Command.make(
  "link",
  {
    repoName: Argument.string("repo"),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* Effect.matchEffect(repos.link({ repoName: input.repoName }), {
      onFailure: (error) => Console.error(renderReposError(error)),
      onSuccess: (result) =>
        Console.log(
          [...renderGitignoreMessage(result.gitignoreMessage), result.message].join("\n"),
        ),
    });
  }),
);

const unlinkCommand = Command.make(
  "unlink",
  {
    repoName: Argument.string("repo"),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* Effect.matchEffect(repos.unlink({ repoName: input.repoName }), {
      onFailure: (error) => Console.error(renderReposError(error)),
      onSuccess: (result) => Console.log(result.message),
    });
  }),
);

const deleteCommand = Command.make(
  "delete",
  {
    force: Flag.boolean("force").pipe(Flag.withDefault(false)),
    repoName: Argument.string("repo"),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* Effect.matchEffect(repos.delete(input), {
      onFailure: (error) => Console.error(renderReposError(error)),
      onSuccess: (result) =>
        Console.log(
          [
            result.message,
            ...result.failedLinkPaths.map(
              (failedPath) =>
                `warning: could not remove registered link ${failedPath}; remove it manually`,
            ),
          ].join("\n"),
        ),
    });
  }),
);

export const commandRepos = Command.make("repos").pipe(
  Command.withSubcommands([
    initCommand,
    listCommand,
    updateCommand,
    addCommand,
    linkCommand,
    unlinkCommand,
    deleteCommand,
  ]),
);
