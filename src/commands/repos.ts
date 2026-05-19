import type { PlatformError } from "effect/PlatformError";
import { Console, Effect, Option } from "effect";
import { Argument, Command } from "effect/unstable/cli";

import { Repos } from "../Repos";
import { renderPlatformFailureReason } from "../shared/cli";

import type {
  GitCommandFailedError,
  InvalidManagedRepoNameError,
  LocalRepoAlreadyExistsError,
  LocalRepoAlreadyLinkedElsewhereError,
  LocalReposPathNotDirectoryError,
  ManagedRepoNotFoundError,
  ReposDirectoryMissingError,
} from "../Repos";
import type { MissingHomeDirectoryError } from "../RuntimeDirectories";

type ReposCommandError =
  | PlatformError
  | MissingHomeDirectoryError
  | ReposDirectoryMissingError
  | InvalidManagedRepoNameError
  | ManagedRepoNotFoundError
  | LocalReposPathNotDirectoryError
  | LocalRepoAlreadyLinkedElsewhereError
  | LocalRepoAlreadyExistsError
  | GitCommandFailedError;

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
    case "LocalReposPathNotDirectoryError":
      return `error: ${error.path} exists and is not a directory`;
    case "LocalRepoAlreadyLinkedElsewhereError":
      return `error: ${error.path} already links to ${error.target}`;
    case "LocalRepoAlreadyExistsError":
      return `error: ${error.path} already exists and is not a symlink`;
    case "GitCommandFailedError":
      return `error: git ${error.command.toLowerCase()} failed for ${error.path}`;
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

    yield* Effect.matchEffect(repos.init(), {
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

    yield* Effect.matchEffect(repos.list(), {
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

    yield* Effect.matchEffect(repos.update(), {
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

export const commandRepos = Command.make("repos").pipe(
  Command.withSubcommands([initCommand, listCommand, updateCommand, addCommand, linkCommand]),
);
