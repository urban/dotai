import { Console, Effect, FileSystem, Option, Path, Terminal } from "effect";
import { Argument, Command, Flag, Prompt } from "effect/unstable/cli";
import { Registry } from "../../registry/Registry";
import { CliInputError } from "../CliErrors";
import { SkillActivations } from "../../skills/SkillActivations";
import { SkillActivationMaintenance } from "../../skills/SkillActivationMaintenance";
import { InteractiveInput, makeProvidePromptEnvironment } from "../PromptEnvironment";

export const skillsRootCommand = Command.make("skills").pipe(
  Command.withShortDescription("Activate registered skills as target links or copies"),
  Command.withDescription(
    "Activate registered names in independent targets. Links are machine-specific and require their sources; copies advance only with explicit refresh. Agents may need to reload instructions. Keep ordinary activations and dotai-lock.json untracked in worktrees, and detach before deleting a target.",
  ),
  Command.withSharedFlags({
    global: Flag.boolean("global").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Use ~/.agents/skills/ with the same user registry; conflicts with --target",
      ),
    ),
  }),
);

const targetOptions = {
  target: Flag.string("target").pipe(
    Flag.optional,
    Flag.withDescription(
      "Existing target directory; defaults to invocation directory without searching upward. Conflicts with --global",
    ),
  ),
};
const listCommand = Command.make(
  "list",
  {
    ...targetOptions,
    all: Flag.boolean("all").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Include internal activations"),
    ),
  },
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
).pipe(
  Command.withShortDescription("Report target activation, source availability, and drift"),
  Command.withDescription(
    "Report target links/copies, source availability, drift, and unmanaged paths. Read-only except announced, evidence-verified moved-target location reconciliation; duplicate target IDs conflict.",
  ),
);
const addCommand = Command.make(
  "add",
  {
    ...targetOptions,
    names: Argument.string("name").pipe(
      Argument.variadic(),
      Argument.withDescription(
        "Exact registered names, including internal names; never source locators. Omit for an unchecked picker",
      ),
    ),
    all: Flag.boolean("all").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Select eligible visible registrations; excludes internal skills and conflicts with names",
      ),
    ),
    copy: Flag.boolean("copy").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Take independent complete snapshots; conflicts with --link"),
    ),
    link: Flag.boolean("link").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Use stable registry links (default); shared edits reach linked projects. Conflicts with --copy",
      ),
    ),
    nonInteractive: Flag.boolean("non-interactive").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Disable pickers; provide names or --all when choices exist"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const { global } = yield* skillsRootCommand;
    if (global && Option.isSome(input.target))
      return yield* CliInputError.make({
        reason: "--target and --global are mutually exclusive.",
      });
    if (input.copy && input.link)
      return yield* CliInputError.make({
        reason: "--copy and --link are mutually exclusive.",
      });
    if (input.all && input.names.length > 0)
      return yield* CliInputError.make({
        reason: "--all and explicit names are mutually exclusive.",
      });
    let names: ReadonlyArray<string> = input.names;
    if (input.all || names.length === 0) {
      const choices = (yield* (yield* Registry).catalog()).filter((skill) => !skill.internal);
      if (input.all || choices.length === 0) names = choices.map((skill) => skill.name);
      else {
        if (input.nonInteractive || !(yield* InteractiveInput))
          return yield* CliInputError.make({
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
              title: `${skill.name}${skill.name === skill.snapshot.skillName ? "" : ` (source name: ${skill.snapshot.skillName})`} (${input.copy ? "copy" : "link"}; ${skill.backing === "local" ? "live local" : "managed Git"})`,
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
).pipe(
  Command.withShortDescription("Activate selected registered names without fetching"),
  Command.withDescription(
    "Incrementally activate selected registered skills without fetching. Existing activations remain selected independently; changing link/copy mode requires removal and re-addition. Unmanaged or replaced paths are protected.",
  ),
  Command.withExamples([
    {
      command: "dotai skills add alpha --target ../project",
      description: "Link a registered name in an existing project",
    },
    {
      command: "dotai skills add beta --copy --non-interactive",
      description: "Take an independent registered snapshot",
    },
  ]),
);

const maintenanceCommand = (action: "refresh" | "remove") =>
  Command.make(
    action,
    {
      ...targetOptions,
      names: Argument.string("name").pipe(
        Argument.variadic(),
        Argument.withDescription(
          "Exact owned target names, including internal names; omit for an unchecked picker",
        ),
      ),
      all: Flag.boolean("all").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Select eligible visible target entries; excludes internal skills and conflicts with names",
        ),
      ),
      nonInteractive: Flag.boolean("non-interactive").pipe(
        Flag.withDefault(false),
        Flag.withDescription("Disable pickers; provide names or --all when choices exist"),
      ),
    },
    Effect.fnUntraced(function* (input) {
      const { global } = yield* skillsRootCommand;
      if (global && Option.isSome(input.target))
        return yield* CliInputError.make({
          reason: "--target and --global are mutually exclusive.",
        });
      if (input.all && input.names.length > 0)
        return yield* CliInputError.make({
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
          if (input.nonInteractive || !(yield* InteractiveInput))
            return yield* CliInputError.make({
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
                description: `${entry.description}\n${entry.sourceLabel}\n${entry.detail}`,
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
  ).pipe(
    Command.withShortDescription(
      action === "refresh"
        ? "Refresh selected owned copies without fetching"
        : "Detach selected owned activations without deleting sources",
    ),
    Command.withDescription(
      action === "refresh"
        ? "Advance selected owned copies from matching registered content without fetching. Refuses links, edited copies, and identity changes; a missing owned copy may be recreated after checks. Registry updates never refresh copies automatically."
        : "Detach only selected owned links/copies, preserving registrations, other targets, and context. Links are unlinked without deleting source bytes; edited copies and unexpected paths are protected. Clean copies remain removable offline. Detach every visible and internal activation before deleting a worktree.",
    ),
  );

const subcommands = Command.withSubcommands([
  listCommand,
  addCommand,
  maintenanceCommand("refresh"),
  maintenanceCommand("remove"),
]);

export const commandSkills = skillsRootCommand.pipe(subcommands);
