import { Console, Effect } from "effect";
import { Argument, Command, Flag } from "effect/unstable/cli";

import { Repos } from "../../repos/Repos";
import {
  renderReposDelete,
  renderReposError,
  renderReposInit,
  renderReposLink,
  renderReposList,
  renderReposUnlink,
  renderReposUpdate,
} from "../ReposOutput";

const initCommand = Command.make(
  "init",
  {},
  Effect.fnUntraced(function* () {
    const repos = yield* Repos;

    yield* Effect.matchEffect(repos.init, {
      onFailure: (error) => Console.error(renderReposError(error)),
      onSuccess: (result) => Console.log(renderReposInit(result)),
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
      onSuccess: (repoNames) => Console.log(renderReposList(repoNames)),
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
      onSuccess: (results) => {
        const output = renderReposUpdate(results);
        return output === undefined ? Effect.void : Console.log(output);
      },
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
      onSuccess: (result) => Console.log(renderReposLink(result)),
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
      onSuccess: (result) => Console.log(renderReposUnlink(result)),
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
      onSuccess: (result) => Console.log(renderReposDelete(result)),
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
