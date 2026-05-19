import { Console, Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/unstable/cli";

import { SkillSelection, toRequestedSkillNames } from "../SkillSelection";
import { SkillWorkflows } from "../SkillWorkflows";
import { TargetPaths } from "../TargetPaths";
import {
  renderDiscoverWorkflowFailure,
  renderDiscoverWorkflowResult,
  renderInstallWorkflowFailure,
  renderInstallWorkflowResult,
  renderListWorkflowFailure,
  renderListWorkflowResult,
  renderUninstallWorkflowFailure,
  renderUninstallWorkflowResult,
  renderUpdateWorkflowFailure,
  renderUpdateWorkflowResult,
} from "../OutputFormatter";
import {
  renderNoEligibleSelection,
  renderReadFailure,
  renderSelectionCancelled,
} from "../shared/cli";

export const skillsRootCommand = Command.make("skills").pipe(
  Command.withSharedFlags({
    global: Flag.boolean("global").pipe(Flag.withDefault(false)),
  }),
);

const listCommand = Command.make(
  "list",
  {},
  Effect.fnUntraced(function* () {
    const { global } = yield* skillsRootCommand;
    const targetPaths = yield* TargetPaths;
    const workflows = yield* SkillWorkflows;
    const input = { global };

    yield* Effect.matchEffect(targetPaths.resolve(input), {
      onFailure: (error) => Console.error(renderListWorkflowFailure(error)),
      onSuccess: (target) =>
        Effect.matchEffect(workflows.list(input), {
          onFailure: (error) =>
            Console.error(
              error._tag === "PlatformError"
                ? renderReadFailure("Error: failed to read installed skills", { target }, error)
                : renderListWorkflowFailure(error, target),
            ),
          onSuccess: (result) => Console.log(renderListWorkflowResult(result)),
        }),
    });
  }),
);

const discoverCommand = Command.make(
  "discover",
  {
    source: Argument.string("source"),
  },
  Effect.fnUntraced(function* (input) {
    const { global } = yield* skillsRootCommand;
    const targetPaths = yield* TargetPaths;
    const workflows = yield* SkillWorkflows;
    const workflowInput = {
      global,
      source: input.source,
    };

    yield* Effect.matchEffect(targetPaths.resolve(workflowInput), {
      onFailure: (error) => Console.error(renderDiscoverWorkflowFailure(error, workflowInput)),
      onSuccess: (target) =>
        Effect.matchEffect(workflows.discover(workflowInput), {
          onFailure: (error) =>
            Console.error(
              error._tag === "PlatformError"
                ? renderReadFailure(
                    "Error: failed to discover skills",
                    { source: workflowInput.source, target },
                    error,
                  )
                : renderDiscoverWorkflowFailure(error, workflowInput, target),
            ),
          onSuccess: (result) => Console.log(renderDiscoverWorkflowResult(result)),
        }),
    });
  }),
);

const installCommand = Command.make(
  "install",
  {
    source: Argument.string("source"),
    requestedSkillNames: Argument.string("skill-name").pipe(Argument.variadic()),
  },
  Effect.fnUntraced(function* (input) {
    const { global } = yield* skillsRootCommand;
    const targetPaths = yield* TargetPaths;
    const workflows = yield* SkillWorkflows;
    const targetInput = {
      global,
      source: input.source,
    };

    yield* Effect.matchEffect(targetPaths.resolve(targetInput), {
      onFailure: (error) =>
        Console.error(
          renderInstallWorkflowFailure(error, {
            ...targetInput,
            requestedSkillNames: ["unknown"],
          }),
        ),
      onSuccess: (target) =>
        Effect.gen(function* () {
          const requestedSkillNamesFromArgs = toRequestedSkillNames(input.requestedSkillNames);
          const maybeRequestedSkillNames = Option.isSome(requestedSkillNamesFromArgs)
            ? Effect.succeed(requestedSkillNamesFromArgs)
            : Effect.gen(function* () {
                const skillSelection = yield* SkillSelection;

                return yield* skillSelection.chooseInstallSkills({ source: input.source });
              });

          yield* Effect.matchEffect(maybeRequestedSkillNames, {
            onFailure: (error) =>
              Console.error(
                error._tag === "PlatformError"
                  ? renderReadFailure(
                      "Error: failed to install skill",
                      { source: input.source, target },
                      error,
                    )
                  : error._tag === "QuitError"
                    ? renderSelectionCancelled("install", target, input.source)
                    : renderInstallWorkflowFailure(
                        error,
                        {
                          ...targetInput,
                          requestedSkillNames: ["unknown"],
                        },
                        target,
                      ),
              ),
            onSuccess: (requestedSkillNamesOption) =>
              Option.isNone(requestedSkillNamesOption)
                ? Console.log(renderNoEligibleSelection("install", target, input.source))
                : Effect.matchEffect(
                    workflows.install({
                      ...targetInput,
                      requestedSkillNames: requestedSkillNamesOption.value,
                    }),
                    {
                      onFailure: (error) =>
                        Console.error(
                          error._tag === "PlatformError"
                            ? renderReadFailure(
                                "Error: failed to install skill",
                                { source: input.source, target },
                                error,
                              )
                            : renderInstallWorkflowFailure(
                                error,
                                {
                                  ...targetInput,
                                  requestedSkillNames: requestedSkillNamesOption.value,
                                },
                                target,
                              ),
                        ),
                      onSuccess: (result) => Console.log(renderInstallWorkflowResult(result)),
                    },
                  ),
          });
        }),
    });
  }),
).pipe(Command.withAlias("add"));

const uninstallCommand = Command.make(
  "uninstall",
  {
    requestedSkillName: Argument.string("skill-name").pipe(Argument.optional),
  },
  Effect.fnUntraced(function* (input) {
    const { global } = yield* skillsRootCommand;
    const targetPaths = yield* TargetPaths;
    const workflows = yield* SkillWorkflows;
    const workflowInput = { global };

    yield* Effect.matchEffect(targetPaths.resolve(workflowInput), {
      onFailure: (error) => Console.error(renderUninstallWorkflowFailure(error)),
      onSuccess: (target) =>
        Effect.gen(function* () {
          const maybeRequestedSkillName = Option.isSome(input.requestedSkillName)
            ? Effect.succeed(Option.some(input.requestedSkillName.value))
            : Effect.gen(function* () {
                const skillSelection = yield* SkillSelection;

                return yield* skillSelection.chooseInstalledSkill({
                  action: "uninstall",
                  global,
                });
              });

          yield* Effect.matchEffect(maybeRequestedSkillName, {
            onFailure: (error) =>
              Console.error(
                error._tag === "PlatformError"
                  ? renderReadFailure("Error: failed to plan uninstall", { target }, error)
                  : error._tag === "QuitError"
                    ? renderSelectionCancelled("uninstall", target)
                    : renderUninstallWorkflowFailure(error, target),
              ),
            onSuccess: (requestedSkillNameOption) =>
              Option.isNone(requestedSkillNameOption)
                ? Console.log(renderNoEligibleSelection("uninstall", target))
                : Effect.matchEffect(
                    workflows.uninstall({
                      global,
                      requestedSkillName: requestedSkillNameOption.value,
                    }),
                    {
                      onFailure: (error) =>
                        Console.error(
                          error._tag === "PlatformError"
                            ? renderReadFailure(
                                "Error: failed to plan uninstall",
                                { target },
                                error,
                              )
                            : renderUninstallWorkflowFailure(error, target),
                        ),
                      onSuccess: (result) => Console.log(renderUninstallWorkflowResult(result)),
                    },
                  ),
          });
        }),
    });
  }),
).pipe(Command.withAlias("remove"));

const updateCommand = Command.make(
  "update",
  {
    requestedSkillName: Argument.string("skill-name").pipe(Argument.optional),
  },
  Effect.fnUntraced(function* (input) {
    const { global } = yield* skillsRootCommand;
    const targetPaths = yield* TargetPaths;
    const workflows = yield* SkillWorkflows;
    const workflowInput = {
      global,
      requestedSkillName: Option.isSome(input.requestedSkillName)
        ? input.requestedSkillName.value
        : undefined,
    };

    yield* Effect.matchEffect(targetPaths.resolve(workflowInput), {
      onFailure: (error) => Console.error(renderUpdateWorkflowFailure(error, workflowInput)),
      onSuccess: (target) =>
        Effect.gen(function* () {
          const maybeRequestedSkillName = Option.isSome(input.requestedSkillName)
            ? Effect.succeed(Option.some(input.requestedSkillName.value))
            : Effect.gen(function* () {
                const skillSelection = yield* SkillSelection;

                return yield* skillSelection.chooseInstalledSkill({
                  action: "update",
                  global,
                });
              });

          yield* Effect.matchEffect(maybeRequestedSkillName, {
            onFailure: (error) =>
              Console.error(
                error._tag === "PlatformError"
                  ? renderReadFailure(
                      "Error: failed to refresh installed skills",
                      { target },
                      error,
                    )
                  : error._tag === "QuitError"
                    ? renderSelectionCancelled("update", target)
                    : renderUpdateWorkflowFailure(error, workflowInput, target),
              ),
            onSuccess: (requestedSkillNameOption) =>
              Option.isNone(requestedSkillNameOption)
                ? Console.log(renderNoEligibleSelection("update", target))
                : Effect.matchEffect(
                    workflows.update({
                      global,
                      requestedSkillName: requestedSkillNameOption.value,
                    }),
                    {
                      onFailure: (error) =>
                        Console.error(
                          error._tag === "PlatformError"
                            ? renderReadFailure(
                                "Error: failed to refresh installed skills",
                                { target },
                                error,
                              )
                            : renderUpdateWorkflowFailure(
                                error,
                                {
                                  global,
                                  requestedSkillName: requestedSkillNameOption.value,
                                },
                                target,
                              ),
                        ),
                      onSuccess: (result) => Console.log(renderUpdateWorkflowResult(result)),
                    },
                  ),
          });
        }),
    });
  }),
);

const subcommands = Command.withSubcommands([
  listCommand,
  discoverCommand,
  installCommand,
  uninstallCommand,
  updateCommand,
]);

export const commandSkills = skillsRootCommand.pipe(subcommands);
