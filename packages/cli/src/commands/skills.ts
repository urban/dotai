import { SkillSelection } from "../prompts/SkillSelection";
import { Console, Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/unstable/cli";
import { Registry } from "@urban/dotai-core/Registry";
import { CliInputError } from "./CliErrors";
import { Skills } from "@urban/dotai-core/Skills";
import { InteractiveInput } from "../prompts/PromptEnvironment";
import { styleText } from "node:util";

type ActivationState = import("@urban/dotai-core/Skills").ActivationListEntry["state"];
const isHealthyActivation = (state: ActivationState) =>
  state === "current" || state === "available";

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
    const result = yield* (yield* Skills).list({
      global,
      ...(Option.isSome(input.target) ? { target: input.target.value } : {}),
    });
    const visible = result.entries.filter((entry) => input.all || !entry.internal);
    yield* Console.log(
      `Root: ${result.target.rootPath}${result.reconciled ? "\nReconciled verified moved target location in the shared registry." : ""}\n${
        visible.length === 0
          ? "No activated skills."
          : visible
              .map((entry) =>
                entry.mode === "unmanaged"
                  ? `- ${entry.name} (${styleText("red", "unmanaged", { validateStream: false })})`
                  : [
                      `- ${entry.name} (${entry.mode}): ${entry.state}`,
                      ...[entry.description, entry.detail]
                        .filter((line) => line.length > 0)
                        .map((line) => `  ${line}`),
                    ].join("\n"),
              )
              .join("\n")
      }`,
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
      const choices = (yield* (yield* Registry).list)
        .filter((entry) => entry.state !== "unmanaged")
        .filter((entry) => entry.state === "unavailable" || !entry.skill.internal);
      if (input.all || choices.length === 0)
        names = choices.flatMap((entry) => (entry.state === "available" ? [entry.skill.name] : []));
      else {
        if (input.nonInteractive || !(yield* InteractiveInput))
          return yield* CliInputError.make({
            reason:
              "Choose registered names or use --all; selection input is unavailable. Example: dotai skills add NAME --non-interactive",
          });
        names = yield* (yield* SkillSelection).choose({
          message: "Select registered skills to add:",
          choices: choices.map((entry) => {
            if (entry.state === "unavailable")
              return {
                title: entry.name,
                description: "",
                issue: {
                  label: "unavailable",
                  detail:
                    "The registered source is unavailable or invalid. Restore or repair its source before adding it.",
                },
                value: entry.name,
                selected: false,
                disabled: true,
              };
            const skill = entry.skill;
            return {
              title: `${skill.name}${skill.name === skill.snapshot.skillName ? "" : ` (source name: ${skill.snapshot.skillName})`} (${input.copy ? "copy" : "link"}; ${skill.backing === "local" ? "live local" : "managed Git"})`,
              description: `${skill.description}\n${skill.snapshot.kind === "local" ? skill.snapshot.path : skill.snapshot.url}`,
              value: skill.name,
              selected: false,
            };
          }),
        });
      }
    }
    const result = yield* (yield* Skills).add({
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
      ...(action === "remove"
        ? {
            allTargets: Flag.boolean("all-targets").pipe(
              Flag.withDefault(false),
              Flag.withDescription(
                "Remove selected names from every recorded project and global target; conflicts with --target and --global",
              ),
            ),
          }
        : {}),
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
      const allTargets = "allTargets" in input && input.allTargets === true;
      if (allTargets && (global || Option.isSome(input.target)))
        return yield* CliInputError.make({
          reason: "--all-targets cannot be combined with --target or --global.",
        });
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
        const skills = yield* Skills;
        const listed = allTargets ? yield* skills.listAllTargets : [yield* skills.list(target)];
        const choices = listed
          .flatMap((result) => result.entries)
          .filter(
            (entry) =>
              !entry.internal &&
              entry.mode !== "unmanaged" &&
              (action === "remove" || entry.mode === "copy"),
          )
          .filter((entry, index, entries) => {
            const problem = entries.findIndex(
              (other) => other.name === entry.name && !isHealthyActivation(other.state),
            );
            return (
              index ===
              (problem === -1 ? entries.findIndex((other) => other.name === entry.name) : problem)
            );
          })
          .sort((a, b) => a.name.localeCompare(b.name));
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
          names = yield* (yield* SkillSelection).choose({
            message: allTargets
              ? "Select skills to remove from all known targets:"
              : `Select target skills to ${action}:`,
            choices: choices.map((entry) => ({
              title: entry.state === "available" ? `${entry.name} (available)` : entry.name,
              ...(isHealthyActivation(entry.state)
                ? {}
                : {
                    issue: { label: entry.state, detail: entry.detail },
                  }),
              description: [
                entry.description,
                entry.state === "available" ? entry.detail : "",
                allTargets
                  ? `Targets: ${listed
                      .filter((result) =>
                        result.entries.some(
                          (skill) => skill.name === entry.name && skill.mode !== "unmanaged",
                        ),
                      )
                      .map((result) => `${result.target.rootPath} (${result.target.kind})`)
                      .join(", ")}`
                  : "",
              ]
                .filter((line) => line.length > 0)
                .join("\n"),
              value: entry.name,
              selected: false,
            })),
          });
        }
      }
      const maintenance = yield* Skills;
      if (allTargets) {
        if (names.length === 0) return yield* Console.log("No skills selected; nothing changed.");
        const results = yield* maintenance.removeAllTargets(names);
        if (results.length === 0)
          return yield* Console.log("No matching skills in known targets; nothing changed.");
        for (const result of results) {
          yield* Console.log(
            `Target: ${result.target.rootPath} (${result.target.kind})\n${result.outcomes.map((entry) => `${entry.name}: ${entry.status}`).join("\n")}`,
          );
          for (const entry of result.retained)
            yield* Console.log(`Retained material: ${entry.path} (${entry.reason})`);
        }
        return;
      }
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
        : "Detach selected owned links/copies in one target, or use --all-targets for every recorded project and global target. Registrations, source bytes, and context are preserved. All affected targets are checked first; edited copies, unexpected paths, and unreadable targets block removal. --all selects visible skills; internal names must be explicit. Clean copies remain removable offline. Detach every visible and internal activation before deleting a worktree.",
    ),
  );

const subcommands = Command.withSubcommands([
  listCommand,
  addCommand,
  maintenanceCommand("refresh"),
  maintenanceCommand("remove"),
]);

export const commandSkills = skillsRootCommand.pipe(subcommands);
