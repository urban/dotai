import { chooseSkills } from "../prompts/SkillSelection.js";
import { Console, Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { Registry } from "@urban/dotai-core/Registry";
import { CliInputError } from "./CliErrors.js";
import { Skills } from "@urban/dotai-core/Skills";
import { InteractiveInput } from "../prompts/PromptEnvironment.js";
import { withActivity } from "../runtime/Activity.js";
import { success, noChange, nameText } from "../output/Output.js";
import {
  renderSkillsList,
  renderActivationReceipt,
  renderAllTargets,
} from "../output/SkillsOutput.js";

type ActivationState = import("@urban/dotai-core/Skills").ActivationListEntry["state"];
const isHealthyActivation = (state: ActivationState) =>
  state === "current" || state === "available";

export const skillsRootCommand = Command.make("skills").pipe(
  Command.withShortDescription("Activate registered skills as target links or copies"),
  Command.withDescription(
    "Activate registered names in independent targets. Links are machine-specific and require their sources; copies advance only with explicit refresh. Agents may need to reload instructions. Keep ordinary activations and dotai-lock.json untracked in worktrees, and detach before deleting a target.",
  ),
  Command.withSharedFlags({
    global: Flag.Boolean("global").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Use ~/.agents/skills/ with the same user registry; conflicts with --target",
      ),
    ),
  }),
);

const targetOptions = {
  target: Flag.String("target").pipe(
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
    verbose: Flag.Boolean("verbose").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Show target paths and registered sources"),
    ),
    all: Flag.Boolean("all").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Include internal activations"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const { global } = yield* skillsRootCommand;
    const result = yield* (yield* Skills).list({
      global,
      ...(Option.isSome(input.target) ? { target: input.target.value } : undefined),
    });
    yield* Console.log(
      renderSkillsList({
        result,
        all: input.all,
        verbose: input.verbose,
        explicitTarget: Option.isSome(input.target),
      }),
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
    names: Argument.String("name").pipe(
      Argument.variadic(),
      Argument.withDescription(
        "Exact registered names, including internal names; never source locators. Omit for an unchecked picker",
      ),
    ),
    all: Flag.Boolean("all").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Select eligible visible registrations; excludes internal skills and conflicts with names",
      ),
    ),
    copy: Flag.Boolean("copy").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Take independent complete snapshots; conflicts with --link"),
    ),
    link: Flag.Boolean("link").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Use stable registry links (default); shared edits reach linked projects. Conflicts with --copy",
      ),
    ),
    nonInteractive: Flag.Boolean("non-interactive").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Disable pickers; provide names or --all when choices exist"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const { global } = yield* skillsRootCommand;
    if (global && Option.isSome(input.target)) {
      return yield* CliInputError.make({
        reason: "--target and --global cannot be used together.",
      });
    }
    if (input.copy && input.link) {
      return yield* CliInputError.make({
        reason: "--copy and --link cannot be used together.",
      });
    }
    if (input.all && input.names.length > 0) {
      return yield* CliInputError.make({
        reason: "--all and explicit names cannot be used together.",
      });
    }
    let empty = false;
    let names: ReadonlyArray<string> = input.names;
    if (input.all || names.length === 0) {
      const choices = (yield* (yield* Registry).list.pipe(withActivity("Checking registrations…")))
        .filter((entry) => entry.state !== "unmanaged")
        .filter((entry) => entry.state === "unavailable" || !entry.skill.internal);
      empty = choices.length === 0;
      if (input.all || choices.length === 0) {
        names = choices.flatMap((entry) => (entry.state === "available" ? [entry.skill.name] : []));
      } else {
        if (input.nonInteractive || !(yield* InteractiveInput)) {
          return yield* CliInputError.make({
            reason: "Choose registered names or use --all. Selection input is unavailable.",
            retry: "dotai skills add NAME --non-interactive",
          });
        }
        names = yield* chooseSkills({
          submitLabel: input.copy ? "Copy" : "Link",
          message:
            (input.copy ? "Copy" : "Link") +
            " skills " +
            (global
              ? "globally"
              : Option.isSome(input.target)
                ? "to " + input.target.value
                : "to this project"),
          guidance: input.copy
            ? "Copies stay independent. Refresh them to pick up new changes."
            : "Linked skills share edits with the source. Use " +
              success("--copy") +
              " for independent files.",
          choices: choices.map((entry) => {
            if (entry.state === "unavailable") {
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
            }
            const skill = entry.skill;
            return {
              title: skill.name,
              description:
                skill.description +
                "\n" +
                (skill.snapshot.kind === "local"
                  ? "Local folder: " + skill.snapshot.path
                  : "Managed Git: " + skill.snapshot.url),
              value: skill.name,
              selected: false,
            };
          }),
        });
      }
    }
    const result = yield* (yield* Skills)
      .add({
        global,
        ...(Option.isSome(input.target) ? { target: input.target.value } : undefined),
        names,
        mode: input.copy ? "copy" : "link",
      })
      .pipe(withActivity({ label: "Checking skills…", action: input.copy ? "copy" : "link" }));
    yield* Console.log(
      empty && result.outcomes.length === 0
        ? noChange(
            "No skills available. Run " +
              nameText("dotai registry list") +
              " to check your sources.",
          )
        : renderActivationReceipt({ result, action: "add" }),
    );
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
            allTargets: Flag.Boolean("all-targets").pipe(
              Flag.withDefault(false),
              Flag.withDescription(
                "Remove selected names from every recorded project and global target; conflicts with --target and --global",
              ),
            ),
          }
        : undefined),
      names: Argument.String("name").pipe(
        Argument.variadic(),
        Argument.withDescription(
          "Exact owned target names, including internal names; omit for an unchecked picker",
        ),
      ),
      all: Flag.Boolean("all").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Select eligible visible target entries; excludes internal skills and conflicts with names",
        ),
      ),
      nonInteractive: Flag.Boolean("non-interactive").pipe(
        Flag.withDefault(false),
        Flag.withDescription("Disable pickers; provide names or --all when choices exist"),
      ),
    },
    Effect.fnUntraced(function* (input) {
      const { global } = yield* skillsRootCommand;
      const allTargets = "allTargets" in input && input.allTargets === true;
      if (allTargets && (global || Option.isSome(input.target))) {
        return yield* CliInputError.make({
          reason: "--all-targets cannot be combined with --target or --global.",
        });
      }
      if (global && Option.isSome(input.target)) {
        return yield* CliInputError.make({
          reason: "--target and --global cannot be used together.",
        });
      }
      if (input.all && input.names.length > 0) {
        return yield* CliInputError.make({
          reason: "--all and explicit names cannot be used together.",
        });
      }
      const target = {
        global,
        ...(Option.isSome(input.target) ? { target: input.target.value } : undefined),
      };
      let names: ReadonlyArray<string> = input.names;
      if (input.all || names.length === 0) {
        const skills = yield* Skills;
        const listed = allTargets
          ? yield* skills.listAllTargets.pipe(withActivity("Checking targets…"))
          : [
              yield* skills
                .list({ ...target, locationPolicy: "read-only" })
                .pipe(withActivity("Checking skills…")),
            ];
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
          yield* Console.log(
            noChange(
              action === "refresh"
                ? "No eligible copies to refresh."
                : "No active skills to remove.",
            ),
          );
          return;
        }
        if (input.all) {
          names = choices.map((entry) => entry.name);
        } else {
          if (input.nonInteractive || !(yield* InteractiveInput)) {
            return yield* CliInputError.make({
              reason: `Choose owned target names or use --all. Selection input is unavailable.`,
              retry: `dotai skills ${action} NAME --non-interactive`,
            });
          }
          names = yield* chooseSkills({
            guidance:
              action === "refresh"
                ? "Update independent copies. Back up local edits first."
                : "Only activations are removed. The registry is unchanged.",
            submitLabel: action === "refresh" ? "Refresh" : "Remove",
            message:
              (action === "refresh" ? "Refresh copies " : "Remove skills ") +
              (allTargets
                ? "across all known targets"
                : global
                  ? "globally"
                  : Option.isSome(input.target)
                    ? "in " + input.target.value
                    : "in this project"),
            choices: choices.map((entry) => ({
              title: entry.state === "available" ? `${entry.name} (update available)` : entry.name,
              ...(isHealthyActivation(entry.state)
                ? undefined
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
      if (names.length === 0) {
        return yield* Console.log(noChange("No skills selected."));
      }
      const maintenance = yield* Skills;
      if (allTargets) {
        const results = yield* maintenance
          .removeAllTargets(names)
          .pipe(withActivity({ label: "Checking targets…", action: "removeTargets" }));
        return yield* Console.log(renderAllTargets(results));
      }
      const result = yield* (
        action === "refresh"
          ? maintenance.refresh({ ...target, names })
          : maintenance.remove({ ...target, names })
      ).pipe(withActivity({ label: "Checking skills…", action }));
      yield* Console.log(renderActivationReceipt({ result, action }));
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
