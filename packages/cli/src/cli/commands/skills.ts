import { Console, Effect, FileSystem, Option, Path, Terminal } from "effect";
import { Argument, Command, Flag, Prompt } from "effect/unstable/cli";
import { Registry } from "../../registry/Registry";
import { RegistryInputError } from "../../registry/RegistryError";
import { SkillActivations } from "../../skills/SkillActivations";
import { SkillActivationMaintenance } from "../../skills/SkillActivationMaintenance";
import { makeProvidePromptEnvironment } from "../PromptEnvironment";

import { SkillSelection, toRequestedSkillNames } from "../../skills/SkillSelection";
import { SkillWorkflows } from "../../skills/SkillWorkflows";
import { TargetPaths } from "../../skills/TargetPaths";
import {
  renderDiscoverWorkflowFailure,
  renderDiscoverWorkflowResult,
  renderInstallWorkflowFailure,
  renderInstallWorkflowResult,
  renderNoEligibleSelection,
  renderReadFailure,
  renderSelectionCancelled,
  renderUninstallWorkflowFailure,
  renderUninstallWorkflowResult,
  renderUpdateWorkflowFailure,
  renderUpdateWorkflowResult,
} from "../SkillsOutput";

export const skillsRootCommand = Command.make("skills").pipe(
  Command.withSharedFlags({
    global: Flag.boolean("global").pipe(Flag.withDefault(false)),
  }),
);

const targetOptions = {
  target: Flag.string("target").pipe(Flag.optional),
};
const listCommand = Command.make(
  "list",
  { ...targetOptions, all: Flag.boolean("all").pipe(Flag.withDefault(false)) },
  Effect.fnUntraced(function* (input) {
    const { global } = yield* skillsRootCommand;
    const result = yield* (yield* SkillActivations).list({
      global,
      ...(Option.isSome(input.target) ? { target: input.target.value } : {}),
    });
    const visible = result.entries.filter((entry) => input.all || !entry.internal);
    yield* Console.log(
      `Target: ${result.target.kind}\nTarget root: ${result.target.rootPath}${result.reconciled ? "\nReconciled verified moved target location in the shared registry." : ""}\n${visible.length === 0 ? "No activated skills." : visible.map((entry) => `- ${entry.name} (${entry.mode}): ${entry.state}\n  ${entry.description}\n  ${entry.detail}`).join("\n")}`,
    );
  }),
);
const addCommand = Command.make(
  "add",
  {
    ...targetOptions,
    names: Argument.string("name").pipe(Argument.variadic()),
    all: Flag.boolean("all").pipe(Flag.withDefault(false)),
    copy: Flag.boolean("copy").pipe(Flag.withDefault(false)),
    link: Flag.boolean("link").pipe(Flag.withDefault(false)),
    nonInteractive: Flag.boolean("non-interactive").pipe(Flag.withDefault(false)),
  },
  Effect.fnUntraced(function* (input) {
    const { global } = yield* skillsRootCommand;
    if (global && Option.isSome(input.target))
      return yield* RegistryInputError.make({
        reason: "--target and --global are mutually exclusive.",
      });
    if (input.copy && input.link)
      return yield* RegistryInputError.make({
        reason: "--copy and --link are mutually exclusive.",
      });
    if (input.all && input.names.length > 0)
      return yield* RegistryInputError.make({
        reason: "--all and explicit names are mutually exclusive.",
      });
    let names: ReadonlyArray<string> = input.names;
    if (input.all || names.length === 0) {
      const choices = (yield* (yield* Registry).catalog()).filter((skill) => !skill.internal);
      if (choices.length === 0) {
        yield* Console.log("No eligible registered skills to add.");
        return;
      }
      if (input.all) names = choices.map((skill) => skill.name);
      else {
        if (input.nonInteractive || !process.stdin.isTTY)
          return yield* RegistryInputError.make({
            reason:
              "Choose registered names or use --all; selection input is unavailable. Example: dotai skills add NAME --non-interactive",
          });
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const terminal = yield* Terminal.Terminal;
        names = yield* makeProvidePromptEnvironment({ fileSystem, path, terminal })(
          Prompt.multiSelect({
            message: "Select registered skills to add:",
            choices: choices.map((skill) => ({
              title: `${skill.name} (${skill.backing === "local" ? "live local" : "managed Git"})`,
              description: `${skill.description}\n${skill.snapshot.kind === "local" ? skill.snapshot.path : skill.snapshot.url}`,
              value: skill.name,
              selected: false,
            })),
          }).pipe(Prompt.run),
        );
      }
    }
    const result = yield* (yield* SkillActivations).add({
      global,
      ...(Option.isSome(input.target) ? { target: input.target.value } : {}),
      names,
      mode: input.copy ? "copy" : "link",
    });
    yield* Console.log(
      result.outcomes.length === 0
        ? "No skills selected; nothing changed."
        : result.outcomes
            .map((entry) => `${entry.name}: ${entry.status} (${entry.mode})`)
            .join("\n"),
    );
    if (result.reconciled)
      yield* Console.log("Reconciled verified moved target location in the shared registry.");
    if (result.outcomes.some((entry) => entry.mode === "link" && entry.status === "added"))
      yield* Console.log(
        "Linked edits affect shared source content. Links are machine-specific; agents may need to reload instructions.",
      );
    if (result.outcomes.some((entry) => entry.mode === "copy" && entry.status === "added"))
      yield* Console.log("Copies are independent snapshots; refresh explicitly to advance them.");
    for (const entry of result.retained)
      yield* Console.log(`Retained material: ${entry.path} (${entry.reason})`);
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
);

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
            ? Effect.succeedSome(input.requestedSkillName.value)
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
);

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
            ? Effect.succeedSome(input.requestedSkillName.value)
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

const maintenanceCommand = (action: "refresh" | "remove") =>
  Command.make(
    action,
    {
      ...targetOptions,
      names: Argument.string("name").pipe(Argument.variadic()),
      all: Flag.boolean("all").pipe(Flag.withDefault(false)),
      nonInteractive: Flag.boolean("non-interactive").pipe(Flag.withDefault(false)),
    },
    Effect.fnUntraced(function* (input) {
      const { global } = yield* skillsRootCommand;
      if (global && Option.isSome(input.target))
        return yield* RegistryInputError.make({
          reason: "--target and --global are mutually exclusive.",
        });
      if (input.all && input.names.length > 0)
        return yield* RegistryInputError.make({
          reason: "--all and explicit names are mutually exclusive.",
        });
      const target = {
        global,
        ...(Option.isSome(input.target) ? { target: input.target.value } : {}),
      };
      let names: ReadonlyArray<string> = input.names;
      if (input.all || names.length === 0) {
        const listed = yield* (yield* SkillActivations).list(target);
        const choices = listed.entries.filter(
          (entry) =>
            !entry.internal &&
            entry.mode !== "unmanaged" &&
            (action === "remove" || entry.mode === "copy"),
        );
        if (choices.length === 0) {
          yield* Console.log(`No eligible target skills to ${action}.`);
          return;
        }
        if (input.all) names = choices.map((entry) => entry.name);
        else {
          if (input.nonInteractive || !process.stdin.isTTY)
            return yield* RegistryInputError.make({
              reason: `Choose owned target names or use --all; selection input is unavailable. Example: dotai skills ${action} NAME --non-interactive`,
            });
          const fileSystem = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const terminal = yield* Terminal.Terminal;
          names = yield* makeProvidePromptEnvironment({ fileSystem, path, terminal })(
            Prompt.multiSelect({
              message: `Select target skills to ${action}:`,
              choices: choices.map((entry) => ({
                title: `${entry.name} (${entry.mode}: ${entry.state})`,
                description: `${entry.description}\n${entry.detail}`,
                value: entry.name,
                selected: false,
              })),
            }).pipe(Prompt.run),
          );
        }
      }
      const maintenance = yield* SkillActivationMaintenance;
      const result = yield* action === "refresh"
        ? maintenance.refresh({ ...target, names })
        : maintenance.remove({ ...target, names });
      yield* Console.log(
        result.outcomes.length === 0
          ? "No skills selected; nothing changed."
          : result.outcomes.map((entry) => `${entry.name}: ${entry.status}`).join("\n"),
      );
      if (result.reconciled)
        yield* Console.log("Reconciled verified moved target location in the shared registry.");
      for (const entry of result.retained)
        yield* Console.log(`Retained material: ${entry.path} (${entry.reason})`);
    }),
  );

const subcommands = Command.withSubcommands([
  listCommand,
  addCommand,
  maintenanceCommand("refresh"),
  maintenanceCommand("remove"),
  discoverCommand,
  installCommand,
  uninstallCommand,
  updateCommand,
]);

export const commandSkills = skillsRootCommand.pipe(subcommands);
