import { Console, Effect } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { CliReportedError } from "./CliErrors.js";
import { renderReposUpdate } from "../output/RepositoryUpdateOutput.js";
import { Repos } from "@urban/dotai-core/Repos";
import {
  renderReposAdd,
  renderGitAdvisory,
  renderReposDelete,
  renderReposError,
  renderReposInit,
  renderReposLink,
  renderReposList,
  renderReposUnlink,
} from "../output/ReposOutput.js";

const reportFailure = (error: Parameters<typeof renderReposError>[0]) =>
  error.pipe(
    renderReposError,
    Console.error,
    Effect.andThen(CliReportedError.make({ exitCode: 1 })),
  );

const initCommand = Command.make(
  "init",
  {},
  Effect.fnUntraced(function* () {
    const repos = yield* Repos;

    yield* repos.init.pipe(
      Effect.matchEffect({
        onFailure: reportFailure,
        onSuccess: (result) => Console.log(renderReposInit(result)),
      }),
    );
  }),
).pipe(
  Command.withDescription("Initialize the global repository store and print AGENTS.md guidance"),
);

const listCommand = Command.make(
  "list",
  {},
  Effect.fnUntraced(function* () {
    const repos = yield* Repos;

    yield* repos.list.pipe(
      Effect.matchEffect({
        onFailure: reportFailure,
        onSuccess: (repoNames) => Console.log(renderReposList(repoNames)),
      }),
    );
  }),
).pipe(Command.withDescription("List repository names in the global repository store"));

const updateCommand = Command.make(
  "update",
  {},
  Effect.fnUntraced(function* () {
    const repos = yield* Repos;

    yield* repos.update.pipe(
      Effect.matchEffect({
        onFailure: reportFailure,
        onSuccess: (results) => Console.log(renderReposUpdate({ results })),
      }),
    );
  }),
).pipe(
  Command.withDescription(
    "Pull fast-forward updates for all managed repositories; report repositories that cannot update as skipped",
  ),
);

const addCommand = Command.make(
  "add",
  {
    repository: Argument.String("repo").pipe(
      Argument.withDescription("Git repository URL or local path to clone"),
    ),
    directoryName: Argument.String("dir").pipe(
      Argument.withDescription("Managed repository name; defaults to the source repository name"),
      Argument.optional,
    ),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* repos
      .add({
        directoryName: input.directoryName,
        repository: input.repository,
      })
      .pipe(
        Effect.matchEffect({
          onFailure: reportFailure,
          onSuccess: (result) =>
            Effect.gen(function* () {
              yield* Console.log(renderReposAdd(result));
              // Quiet Git still emits warnings and server-side advice. Preserve both channels.
              if (result.stdout.trim().length > 0) {
                yield* Console.log(result.stdout.trimEnd());
              }
              if (result.stderr.trim().length > 0) {
                yield* Console.error(renderGitAdvisory(result.stderr));
              }
            }),
        }),
      );
  }),
).pipe(
  Command.withDescription(
    "Shallow clone a repository into the global store, or pull a fast-forward update if it already exists",
  ),
);

const linkCommand = Command.make(
  "link",
  {
    repoName: Argument.String("repo").pipe(
      Argument.withDescription("Managed repository name to link into the current project"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* repos.link({ repoName: input.repoName }).pipe(
      Effect.matchEffect({
        onFailure: reportFailure,
        onSuccess: (result) => Console.log(renderReposLink(result)),
      }),
    );
  }),
).pipe(Command.withDescription("Create a symlink to a managed repository in the current project"));

const unlinkCommand = Command.make(
  "unlink",
  {
    repoName: Argument.String("repo").pipe(
      Argument.withDescription("Repository link name to remove from the current project"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* repos.unlink({ repoName: input.repoName }).pipe(
      Effect.matchEffect({
        onFailure: reportFailure,
        onSuccess: (result) => Console.log(renderReposUnlink(result)),
      }),
    );
  }),
).pipe(
  Command.withDescription(
    "Remove a repository symlink from the current project; keep the global repository",
  ),
);

const deleteCommand = Command.make(
  "delete",
  {
    force: Flag.Boolean("force").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Skip the Git status check, allowing deletion of uncommitted changes"),
    ),
    repoName: Argument.String("repo").pipe(
      Argument.withDescription("Managed repository name to delete from the global store"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* repos.delete(input).pipe(
      Effect.matchEffect({
        onFailure: reportFailure,
        onSuccess: (result) => Console.log(renderReposDelete(result)),
      }),
    );
  }),
).pipe(
  Command.withDescription(
    "Delete a managed repository and its registered project links; refuse uncommitted changes unless --force is set",
  ),
);

export const commandRepos = Command.make("repos").pipe(
  Command.withDescription("Manage shared reference repositories and link them into projects"),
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
