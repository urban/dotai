import { Console, Effect, Stdio, Stream } from "effect";
import { Argument, Command, Flag } from "effect/unstable/cli";

import { Repos } from "@urban/dotai-core/Repos";
import {
  renderReposDelete,
  renderReposError,
  renderReposInit,
  renderReposLink,
  renderReposList,
  renderReposUnlink,
  renderReposUpdate,
} from "../output/ReposOutput";

const initCommand = Command.make(
  "init",
  {},
  Effect.fnUntraced(function* () {
    const repos = yield* Repos;

    yield* repos.init.pipe(
      Effect.matchEffect({
        onFailure: (error) => error.pipe(renderReposError, Console.error),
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
        onFailure: (error) => error.pipe(renderReposError, Console.error),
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
        onFailure: (error) => error.pipe(renderReposError, Console.error),
        onSuccess: (results) => {
          const output = renderReposUpdate(results);
          return output === undefined ? Effect.void : Console.log(output);
        },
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
    repository: Argument.string("repo").pipe(
      Argument.withDescription("Git repository URL or local path to clone"),
    ),
    directoryName: Argument.string("dir").pipe(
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
          onFailure: (error) =>
            Effect.gen(function* () {
              if (error._tag === "GitCommandFailedError") {
                const stdio = yield* Stdio.Stdio;
                if (error.stdout.length > 0)
                  yield* Stream.make(error.stdout).pipe(Stream.run(stdio.stdout()));
                if (error.stderr.length > 0)
                  yield* Stream.make(error.stderr).pipe(Stream.run(stdio.stderr()));
              }
              yield* error.pipe(renderReposError, Console.error);
            }),
          onSuccess: (result) =>
            Effect.gen(function* () {
              const stdio = yield* Stdio.Stdio;
              if (result.stdout.length > 0)
                yield* Stream.make(result.stdout).pipe(Stream.run(stdio.stdout()));
              if (result.stderr.length > 0)
                yield* Stream.make(result.stderr).pipe(Stream.run(stdio.stderr()));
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
    repoName: Argument.string("repo").pipe(
      Argument.withDescription("Managed repository name to link into the current project"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* repos.link({ repoName: input.repoName }).pipe(
      Effect.matchEffect({
        onFailure: (error) => error.pipe(renderReposError, Console.error),
        onSuccess: (result) => Console.log(renderReposLink(result)),
      }),
    );
  }),
).pipe(Command.withDescription("Create a symlink to a managed repository in the current project"));

const unlinkCommand = Command.make(
  "unlink",
  {
    repoName: Argument.string("repo").pipe(
      Argument.withDescription("Repository link name to remove from the current project"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* repos.unlink({ repoName: input.repoName }).pipe(
      Effect.matchEffect({
        onFailure: (error) => error.pipe(renderReposError, Console.error),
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
    force: Flag.boolean("force").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Skip the Git status check, allowing deletion of uncommitted changes"),
    ),
    repoName: Argument.string("repo").pipe(
      Argument.withDescription("Managed repository name to delete from the global store"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const repos = yield* Repos;

    yield* repos.delete(input).pipe(
      Effect.matchEffect({
        onFailure: (error) => error.pipe(renderReposError, Console.error),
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
